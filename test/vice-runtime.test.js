'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { build, launch } = require('../src/toolchain');
const { TARGETS } = require('../src/targets');

test('C64 executes Classic and Unclassic programs through the real launch path', { skip: process.env.READY_TEST_VICE !== '1', timeout: 45000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ready-runtime-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const programs = {
    classic: '10 S=0:FOR I=1 TO 5:S=S+I:NEXT I\n20 IF S=15 THEN 40\n30 POKE 55295,1\n40 POKE 55295,42\n',
    unclassic: 'S=0:FOR I=1 TO 5:S=S+I:NEXT I\nIF S=15 THEN @pass\nPOKE 55295,1\n@pass:\nPOKE 55295,42\n'
  };
  for (const [name, source] of Object.entries(programs)) {
    const built = await build({ source, sourcePath: path.join(root, name + '.bas'), target: TARGETS.c64, targetId: 'c64' });
    const child = await launch(TARGETS.c64, built.prg, { args: ['-console', '+sound', '+confirmonexit', '-warp', '-debugcart', '-limitcycles', '20000000'] });
    let log = '';
    child.stdout.on('data', data => { log += data; });
    child.stderr.on('data', data => { log += data; });
    const timeout = setTimeout(() => child.kill('SIGKILL'), 20000);
    try {
      const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
      assert.equal(code, 42, `${name} must reach its success POKE; VICE output:\n${log}`);
      assert.match(log, /DBGCART: exit\(42\)/);
    } finally { clearTimeout(timeout); if (child.exitCode === null) child.kill('SIGKILL'); }
  }
});
