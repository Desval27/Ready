'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { analyze, requireValid, toPetcat } = require('./basic');

function execute(executable, args, { cwd, log = () => {}, timeout = 30000 } = {}) {
  log([executable, ...args].map(a => JSON.stringify(a)).join(' '));
  return new Promise((resolve, reject) => {
    execFile(executable, args, { cwd, timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (stdout.trim()) log(stdout.trim());
      if (stderr.trim()) log(stderr.trim());
      if (error) {
        reject(new Error(error.code === 'ENOENT' ? `Cannot find ${executable}. Install VICE or configure its executable path in Ready settings.` : `${path.basename(executable)} failed: ${stderr.trim() || stdout.trim() || error.message}`));
      } else resolve({ stdout, stderr });
    });
  });
}

async function build({ source, sourcePath, target, targetId, petcat = 'petcat', mode = 'auto', start = 10, step = 10, characterCase = 'screen', log }) {
  const result = requireValid(analyze(source, { mode, start, step, basic: target.basic }));
  const dir = path.join(path.dirname(sourcePath), '.ready', path.basename(sourcePath), targetId);
  // Each source and target owns a directory; same stems with different extensions cannot collide.
  await fs.mkdir(dir, { recursive: true });
  const temp = await fs.mkdtemp(path.join(dir, '.build-'));
  const prg = path.join(dir, 'program.prg');
  try {
    const input = path.join(temp, 'program.bas');
    const output = path.join(temp, 'program.prg');
    await fs.writeFile(input, toPetcat(result.listing, characterCase, target.basic));
    await execute(petcat, [`-w${target.basic}`, '-l', target.loadAddress.toString(16).padStart(4, '0'), '-o', output, '--', input], { cwd: dir, log });
    const bytes = await fs.readFile(output);
    if (bytes.length < 4 || bytes.readUInt16LE(0) !== target.loadAddress) throw new Error('petcat did not produce a PRG at the expected load address.');
    if (target.loadAddress + bytes.length - 2 > 65536) throw new Error('Program exceeds the 16-bit address space.');
    const sourceMap = { version: 1, source: sourcePath, target: targetId, mode: result.mode, lines: result.lines.map(l => ({ basic: l.number, source: l.row + 1 })) };
    await fs.writeFile(path.join(temp, 'program.numbered.bas'), result.listing);
    await fs.writeFile(path.join(temp, 'program.map.json'), JSON.stringify(sourceMap, null, 2) + '\n');
    for (const file of ['program.numbered.bas', 'program.map.json', 'program.prg']) await fs.rename(path.join(temp, file), path.join(dir, file));
    return { prg, dir, result, sourceMap };
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

function emulatorCommand(target, prg, { emulator, args = [], configFile } = {}) {
  return { executable: emulator || target.emulator, args: [...(configFile ? ['-config', configFile, '+saveres'] : []), ...(target.args || []), '-autostartprgmode', '1', ...args, '-autostart', prg] };
}

async function launch(target, prg, options = {}) {
  const env = { ...process.env };
  let configFile;
  if (!options.useUserSettings) {
    const root = path.join(path.dirname(prg), '.vice');
    const configDir = path.join(root, 'config');
    const stateDir = path.join(root, 'state');
    await fs.mkdir(path.join(configDir, 'vice'), { recursive: true });
    await fs.mkdir(path.join(stateDir, 'vice'), { recursive: true });
    configFile = path.join(configDir, 'ready.vicerc');
    await fs.writeFile(configFile, '# Ready per-build VICE configuration. Launch arguments select the machine.\n');
    // Some Linux builds read their XDG config before processing -config/-default.
    if (process.platform === 'linux') { env.XDG_CONFIG_HOME = configDir; env.XDG_STATE_HOME = stateDir; }
  }
  const command = emulatorCommand(target, prg, { ...options, configFile });
  options.log?.([command.executable, ...command.args].map(a => JSON.stringify(a)).join(' '));
  return spawn(command.executable, command.args, { cwd: path.dirname(prg), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
}

async function createDisk(prg, destination, { c1541 = 'c1541', name = 'ready', log } = {}) {
  const diskName = name.toLowerCase().replace(/[^a-z0-9 _-]/g, '_').slice(0, 16) || 'ready';
  const temp = await fs.mkdtemp(path.join(path.dirname(destination), '.ready-disk-'));
  try {
    const output = path.join(temp, 'disk.d64');
    await execute(c1541, ['-format', `${diskName},01`, 'd64', output, '-write', prg, diskName, '-list'], { log });
    const stat = await fs.stat(output);
    if (stat.size !== 174848) throw new Error('c1541 did not produce a standard 35-track D64 image.');
    await fs.rename(output, destination);
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

async function importPrg(file, target, petcat = 'petcat', log) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ready-import-'));
  try {
    const output = path.join(temp, 'listing.bas');
    await execute(petcat, [`-${target.basic}`, '-c', '-nh', '-o', output, '--', file], { log });
    return await fs.readFile(output, 'utf8');
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

module.exports = { execute, build, emulatorCommand, launch, createDisk, importPrg };
