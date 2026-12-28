'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { TARGETS } = require('../src/targets');
const { build, createDisk, importPrg, emulatorCommand, execute } = require('../src/toolchain');
async function available(name) {
  try { await execute(name, [name === 'petcat' ? '-version' : '-help']); return true; }
  catch (error) { if (error.message.startsWith('Cannot find')) return false; throw error; }
}

test('real petcat builds both source modes for every built-in target', async t => {
  if (!await available('petcat')) return t.skip('petcat is not installed');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ready tools with spaces-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const [targetId, target] of Object.entries(TARGETS)) {
    const classic = await build({ source: '10 PRINT "HELLO"\n20 GOTO 40\n30 END\n40 END', sourcePath: path.join(root, 'classic.bas'), target, targetId });
    const modern = await build({ source: 'PRINT "HELLO"\nGOTO @done\nEND\n@done:\nEND', sourcePath: path.join(root, 'modern.bas'), target, targetId });
    const bytes = await fs.readFile(classic.prg);
    assert.equal(bytes.readUInt16LE(0), target.loadAddress);
    assert.deepEqual(await fs.readFile(modern.prg), bytes);
    assert.equal(bytes[6], 0x99, 'PRINT must be tokenized, not literal ASCII');
    const listing = await importPrg(classic.prg, target);
    assert.match(listing, /10 print "hello"/);
    assert.match(listing, /20 goto 40/);
    assert.equal(modern.sourceMap.lines[3].source, 5);
    assert.equal((await fs.readdir(classic.dir)).some(f => f.startsWith('.build-')), false);
  }
});

test('real c1541 creates a D64 and extracts the identical PRG', async t => {
  if (!await available('petcat') || !await available('c1541')) return t.skip('VICE tools are not installed');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ready disk-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const built = await build({ source: '10 PRINT "READY"\n20 END', sourcePath: path.join(root, 'disk.bas'), target: TARGETS.c64, targetId: 'c64' });
  const image = path.join(root, 'test disk.d64');
  await createDisk(built.prg, image, { name: 'Ready Test' });
  assert.equal((await fs.stat(image)).size, 174848);
  const extracted = path.join(root, 'extracted.prg');
  await execute('c1541', [image, '-read', 'ready test', extracted]);
  assert.deepEqual(await fs.readFile(extracted), await fs.readFile(built.prg));
});

test('failed builds preserve the previous artifact and clean temporary files', async t => {
  if (!await available('petcat')) return t.skip('petcat is not installed');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ready-failure-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const options = { source: '10 END', sourcePath: path.join(root, 'test.bas'), target: TARGETS.c64, targetId: 'c64' };
  const built = await build(options);
  const before = await fs.readFile(built.prg);
  await assert.rejects(build({ ...options, petcat: path.join(root, 'missing-petcat') }), /Cannot find/);
  assert.deepEqual(await fs.readFile(built.prg), before);
  assert.equal((await fs.readdir(built.dir)).some(f => f.startsWith('.build-')), false);
});

test('VICE command uses argument arrays and supports target/config overrides', () => {
  assert.deepEqual(emulatorCommand(TARGETS.c64, '/test path/my.prg'), { executable: 'x64sc', args: ['-autostartprgmode', '1', '-autostart', '/test path/my.prg'] });
  assert.deepEqual(emulatorCommand(TARGETS.pet, 'test.prg', { emulator: '/my vice/xpet', args: ['-warp'] }), { executable: '/my vice/xpet', args: ['-model', '4032', '-autostartprgmode', '1', '-warp', '-autostart', 'test.prg'] });
});

test('petcat import preserves control codes for rebuilding', async t => {
  if (!await available('petcat')) return t.skip('petcat is not installed');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ready-controls-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const options = { source: '10 PRINT "{clr}Hello{down}"\n20 END', sourcePath: path.join(root, 'original.bas'), target: TARGETS.c64, targetId: 'c64', characterCase: 'petcat' };
  const original = await build(options);
  const imported = await importPrg(original.prg, TARGETS.c64);
  assert.match(imported, /\{clr\}/);
  const copy = await build({ ...options, source: imported, sourcePath: path.join(root, 'copy.bas') });
  assert.deepEqual(await fs.readFile(copy.prg), await fs.readFile(original.prg));
});
