'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, requireValid, renumber, toPetcat, bytesToData, dataToBytes } = require('../src/basic');
const { getTargets } = require('../src/targets');

test('Classic and Unclassic produce equivalent BASIC with a source map', () => {
  const classic = analyze('10 PRINT "HI"\n20 GOSUB 40\n30 END\n40 RETURN');
  const modern = analyze('PRINT "HI"\nGOSUB @sub\nEND\n\n@sub:\nRETURN');
  assert.equal(classic.mode, 'classic');
  assert.equal(modern.mode, 'unclassic');
  assert.equal(classic.listing, modern.listing);
  assert.equal(modern.lines[3].row, 5);
  assert.deepEqual(modern.issues, []);
});

test('labels are case insensitive, support forward references, ON lists and inline definitions', () => {
  const result = requireValid(analyze('ON X GOTO @a,@B\n@a: IF X THEN @b\n@b: END'));
  assert.equal(result.listing, '10 ON X GOTO 20,30\n20 IF X THEN 30\n30 END\n');
});

test('classic renumber updates compact branches and ON lists, preserving literal content', () => {
  const source = '5 PRINT "GOTO 100":DATA 100,"GOTO 5":REM GOTO 100\n100 ON X GOTO5,200\n200 IFXTHEN100\n300 GO TO 5';
  assert.equal(renumber(source), '10 PRINT "GOTO 100":DATA 100,"GOTO 5":REM GOTO 100\n20 ON X GOTO10,30\n30 IFXTHEN20\n40 GO TO 10');
});

test('renumber handles GOSUB, RUN, THEN and dialect RESTORE references', () => {
  assert.equal(renumber('1 GOSUB 2:RUN 2\n2 IF A THEN 1', { start: 100, step: 100 }), '100 GOSUB 200:RUN 200\n200 IF A THEN 100');
  assert.equal(renumber('1 RESTORE 2\n2 DATA 3', { basic: '70' }), '10 RESTORE 20\n20 DATA 3');
  assert.equal(renumber('0 TRAP 0\n1 RESUME 0', { basic: '70' }), '10 TRAP 0\n20 RESUME 0');
  assert.equal(renumber('1 IF A THEN 2 ELSE 3\n2 END\n3 END', { basic: '70' }), '10 IF A THEN 20 ELSE 30\n20 END\n30 END');
});

test('renumber preserves CRLF and blank lines', () => {
  assert.equal(renumber('1 PRINT 1\r\n\r\n2 END\r\n'), '10 PRINT 1\r\n\r\n20 END\r\n');
});

test('invalid programs are rejected before building or renumbering', () => {
  for (const source of ['10 END\n10 END', '20 END\n10 END', '64000 END', '10 PRINT (1', '10 PRINT 1)', '10', '10 END\nPRINT 2', '@x:\n@x: END', 'GOTO @missing', '@empty:']) {
    assert.throws(() => requireValid(analyze(source)), undefined, source);
  }
  assert.throws(() => requireValid(analyze('')));
  assert.throws(() => renumber('10 GOTO 20'));
  assert.throws(() => requireValid(analyze('PRINT 1\nEND', { start: 63999 })));
  assert.throws(() => analyze('END', { step: 0 }));
  assert.throws(() => requireValid(analyze('10 END', { mode: 'unclassic' })));
  assert.throws(() => requireValid(analyze('END', { mode: 'classic' })));
  assert.throws(() => requireValid(analyze('PRINT "caf\u00e9"')));
});

test('strings, REM, DATA and legitimate implicit closing quotes do not cause structural errors', () => {
  const result = analyze('10 PRINT "( @hello"\n20 DATA (,),"GOTO 9":REM (\n30 PRINT TAB(5);"HI\n40 REM @end:\n50 END');
  assert.deepEqual(result.issues, []);
});

test('BASIC 2 warnings and missing branch destinations do not claim complete syntax checking', () => {
  const result = analyze('10 DO\n20 GOTO 99');
  assert.equal(result.issues.length, 2);
  assert.ok(result.issues.every(i => i.severity === 'warning'));
  assert.deepEqual(analyze('10 DO\n20 LOOP', { basic: '70' }).issues, []);
});

test('PETSCII normalization is explicit and protects quoted data in petcat mode', () => {
  const text = '10 PRINT "Hello":DATA AbC,"ABC":REM AbC\n';
  assert.equal(toPetcat(text), text.toLowerCase());
  assert.equal(toPetcat(text, 'petcat'), '10 print "Hello":data AbC,"ABC":rem AbC\n');
});

test('numeric DATA round trips bytes, ignores strings/comments and supports multiple statements', () => {
  const bytes = Buffer.from([0, 1, 169, 255, 96]);
  assert.deepEqual(dataToBytes(bytesToData(bytes)), bytes);
  assert.deepEqual(dataToBytes('10 PRINT "DATA 9":DATA 1,2:DATA 3\n20 REM DATA 4'), Buffer.from([1, 2, 3]));
  for (const source of ['10 DATA 256', '10 DATA -1', '10 DATA 1.5', '10 DATA "hello"', '10 DATA 1,', '10 DATA', '10 REM DATA 1']) assert.throws(() => dataToBytes(source));
  assert.equal(bytesToData(bytes, { numbered: false }), 'DATA 0,1,169,255,96\n');
});

test('custom profiles validate executable, dialect and load address', () => {
  assert.equal(getTargets().c64.loadAddress, 0x801);
  assert.equal(getTargets({ expanded: { name: 'Expanded VIC', emulator: 'xvic', basic: '2', loadAddress: 0x1201, args: ['-memory', '8k'] } }).expanded.loadAddress, 0x1201);
  assert.throws(() => getTargets({ bad: { name: 'bad' } }));
});
