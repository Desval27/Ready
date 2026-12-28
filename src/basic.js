'use strict';

// Deliberately structural, not a BASIC interpreter. Keep this independent of VS Code.
const V2 = 'END FOR NEXT DATA INPUT# INPUT DIM READ LET GOTO RUN IF RESTORE GOSUB RETURN REM STOP ON WAIT LOAD SAVE VERIFY DEF POKE PRINT# PRINT CONT LIST CLR CMD SYS OPEN CLOSE GET NEW TAB( TO FN SPC( THEN NOT STEP AND OR SGN INT ABS USR FRE POS SQR RND LOG EXP COS SIN TAN ATN PEEK LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ GO'.split(' ');
const EXTENDED = 'DIRECTORY DLOAD DSAVE DOPEN DCLOSE HEADER SCRATCH RENAME COPY COLLECT BACKUP APPEND RECORD CONCAT DCLEAR DVERIFY DO LOOP WHILE UNTIL ELSE BEGIN BEND CHAR COLOR DRAW BOX CIRCLE GRAPHIC PAINT LOCATE SCALE SOUND VOL TRAP RESUME DELETE AUTO RENUMBER MONITOR BANK BOOT BLOAD BSAVE FAST SLOW SPRITE MOVSPR PLAY TEMPO FILTER ENVELOPE SLEEP EXIT GETKEY RGR RCLR JOY DEC HEX$ INSTR ERR$'.split(' ');
const KEYWORDS = [...new Set([...V2, ...EXTENDED])].sort((a, b) => b.length - a.length);

function lex(body, basic = '2') {
  const keywords = basic === '2' ? [...V2].sort((a, b) => b.length - a.length) : KEYWORDS;
  const tokens = [];
  let i = 0;
  let data = false;
  const add = (kind, start, end, value = body.slice(start, end).toUpperCase()) => tokens.push({ kind, start, end, value });
  while (i < body.length) {
    const start = i;
    if (/\s/.test(body[i])) { i++; continue; }
    if (body[i] === '"') {
      i++;
      while (i < body.length && body[i] !== '"') i++;
      if (i < body.length) i++;
      add('string', start, i);
      continue;
    }
    if (body[i] === ':') { add('symbol', i, ++i); data = false; continue; }
    if (data) { while (i < body.length && ![':', '"'].includes(body[i])) i++; add('data', start, i); continue; }
    const label = /^@[A-Za-z_][A-Za-z0-9_]*/.exec(body.slice(i));
    if (label) { i += label[0].length; add('label', start, i); continue; }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?/i.exec(body.slice(i));
    if (number) { i += number[0].length; add('number', start, i); continue; }
    const kw = keywords.find(k => body.slice(i, i + k.length).toUpperCase() === k);
    if (kw) {
      i += kw.length;
      add('keyword', start, i, kw);
      if (kw === 'REM') { add('comment', i, body.length); break; }
      if (kw === 'DATA') data = true;
      continue;
    }
    if (/[a-z]/i.test(body[i])) {
      i++;
      while (i < body.length && /[a-z0-9$%]/i.test(body[i]) &&
        !keywords.some(k => body.slice(i, i + k.length).toUpperCase() === k)) i++;
      add('identifier', start, i);
    } else { add('symbol', i, ++i); }
  }
  return tokens;
}

function references(tokens, basic = '2') {
  const refs = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind !== 'keyword') continue;
    let key = token.value;
    if (key === 'GO' && tokens[i + 1]?.value === 'TO') { key = 'GOTO'; i++; }
    if (!['GOTO', 'GOSUB', 'THEN', 'RUN', ...(basic === '2' ? [] : ['ELSE', 'RESTORE', 'RESUME', 'TRAP'])].includes(key)) continue;
    let j = i + 1;
    while (tokens[j]?.kind === 'label' || (tokens[j]?.kind === 'number' && /^\d+$/.test(tokens[j].value))) {
      // RESUME 0 retries the failing statement; TRAP 0 disables the trap.
      if (!(tokens[j].value === '0' && ['RESUME', 'TRAP'].includes(key))) refs.push(tokens[j]);
      if (!['GOTO', 'GOSUB'].includes(key) || tokens[j + 1]?.value !== ',') break;
      j += 2;
    }
  }
  return refs;
}

function replaceSpans(text, changes) {
  for (const { start, end, value } of [...changes].sort((a, b) => b.start - a.start)) text = text.slice(0, start) + value + text.slice(end);
  return text;
}

function analyze(source, options = {}) {
  const { mode = 'auto', start = 10, step = 10, basic = '2' } = options;
  if (!['auto', 'classic', 'unclassic'].includes(mode)) throw new Error(`Unknown source mode: ${mode}`);
  if (!Number.isInteger(start) || start < 0 || start > 63999 || !Number.isInteger(step) || step < 1 || step > 63999) throw new Error('Line start must be 0–63999 and step must be 1–63999.');
  const rawLines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  const nonempty = rawLines.filter(l => l.trim());
  const detected = nonempty.some(l => /^\s*\d/.test(l)) ? 'classic' : 'unclassic';
  const selected = mode === 'auto' ? detected : mode;
  const issues = [];
  const lines = [];
  const labels = new Map();
  const pending = [];
  const numbers = new Set();
  let previous = -1;
  const issue = (line, message, severity = 'error', column = 0) => issues.push({ line, column, message, severity });
  for (let row = 0; row < rawLines.length; row++) {
    const raw = rawLines[row];
    if (!raw.trim()) continue;
    if (/[^\x09\x20-\x7e]/.test(raw)) issue(row, 'Use ASCII source and petcat {control} escapes for PETSCII characters.');
    let body = raw.trimStart();
    let number;
    let offset = raw.length - body.length;
    const explicit = /^(\d+)\s*/.exec(body);
    if (selected === 'classic') {
      if (!explicit) { issue(row, 'Classic mode requires a line number on every nonblank line.'); continue; }
      number = Number(explicit[1]);
      offset += explicit[0].length;
      body = body.slice(explicit[0].length);
      if (number > 63999) issue(row, 'BASIC line numbers must be between 0 and 63999.');
      if (numbers.has(number)) issue(row, `Duplicate line number ${number}.`);
      if (number < previous) issue(row, 'Line numbers must be in ascending order.');
      previous = number;
    } else {
      if (explicit) { issue(row, 'Unclassic mode uses statements and @labels, without explicit line numbers.'); continue; }
      const label = /^(@[A-Za-z_][A-Za-z0-9_]*):\s*/.exec(body);
      if (label) {
        const name = label[1].toUpperCase();
        if (labels.has(name) || pending.some(l => l.name === name)) issue(row, `Duplicate label ${label[1]}.`);
        pending.push({ name, row });
        offset += label[0].length;
        body = body.slice(label[0].length);
      }
      if (!body.trim()) continue;
      number = start + lines.length * step;
      if (number > 63999) issue(row, 'Generated line number exceeds 63999; reduce the start or step.');
      for (const label of pending.splice(0)) labels.set(label.name, number);
    }
    numbers.add(number);
    if (!body.trim()) issue(row, 'A numbered line needs a statement (use REM for an empty line).');
    const tokens = lex(body, basic);
    const refs = references(tokens, basic);
    let balance = 0;
    for (const token of tokens) {
      if (token.kind === 'symbol' && token.value === '(' || token.kind === 'keyword' && token.value.endsWith('(')) balance++;
      if (token.kind === 'symbol' && token.value === ')') {
        if (!balance) issue(row, 'Unmatched closing parenthesis.', 'error', offset + token.start);
        else balance--;
      }
      if (token.kind === 'label' && !refs.includes(token)) issue(row, 'Use @labels only as branch destinations (GOTO, GOSUB, THEN, etc.).', 'error', offset + token.start);
    }
    if (balance) issue(row, 'Unclosed parenthesis.');
    if (body.length > 80 && basic === '2') issue(row, 'This line exceeds the 80-character C64 editor limit; tokenized programs may still run.', 'warning');
    if (basic === '2') {
      const first = /^(?:\s*)([A-Za-z]+)/.exec(body)?.[1].toUpperCase();
      if (EXTENDED.includes(first) && !V2.includes(first) && !/^\s*[A-Za-z][A-Za-z0-9]*[$%]?\s*=/.test(body)) issue(row, `${first} is not a BASIC 2.0 statement.`, 'warning');
    }
    lines.push({ row, number, body, offset, tokens, refs });
  }
  for (const label of pending) issue(label.row, `Label ${label.name} has no following statement.`);
  for (const line of lines) {
    const edits = [];
    for (const ref of line.refs) {
      if (ref.kind === 'label') {
        if (selected === 'classic') issue(line.row, 'Named labels require Unclassic mode.', 'error', line.offset + ref.start);
        else if (!labels.has(ref.value)) issue(line.row, `Undefined label ${ref.value}.`, 'error', line.offset + ref.start);
        else edits.push({ ...ref, value: String(labels.get(ref.value)) });
      } else if (!numbers.has(Number(ref.value))) {
        issue(line.row, `Destination line ${ref.value} does not exist.`, 'warning', line.offset + ref.start);
      }
    }
    line.resolved = replaceSpans(line.body, edits);
  }
  return { mode: selected, lines, labels, issues, listing: lines.map(l => `${l.number} ${l.resolved}`).join('\n') + (lines.length ? '\n' : '') };
}

function requireValid(result) {
  const errors = result.issues.filter(i => i.severity === 'error');
  if (errors.length) throw new Error(errors.map(i => `Line ${i.line + 1}: ${i.message}`).join('\n'));
  if (!result.lines.length) throw new Error('The BASIC program is empty.');
  return result;
}

function renumber(source, options = {}) {
  const result = requireValid(analyze(source, options));
  // Refuse to silently turn a dangling destination into a valid but unrelated line.
  if (result.issues.some(i => i.message.startsWith('Destination line'))) throw new Error('Fix missing branch destinations before renumbering.');
  const start = options.start ?? 10;
  const step = options.step ?? 10;
  if (start + (result.lines.length - 1) * step > 63999) throw new Error('Renumbered lines exceed 63999.');
  if (result.mode === 'unclassic') return result.listing;
  const map = new Map(result.lines.map((l, i) => [l.number, start + i * step]));
  const rows = source.split(/\r?\n/);
  for (const line of result.lines) {
    const changes = line.refs.filter(r => r.kind === 'number' && map.has(Number(r.value))).map(r => ({ ...r, value: String(map.get(Number(r.value))) }));
    rows[line.row] = `${map.get(line.number)} ${replaceSpans(line.body, changes)}`;
  }
  return rows.join(source.includes('\r\n') ? '\r\n' : '\n');
}

function toPetcat(listing, characterCase = 'screen', basic = '2') {
  if (characterCase === 'screen') return listing.toLowerCase();
  return listing.split('\n').map(line => {
    const tokens = lex(line, basic);
    return replaceSpans(line, tokens.filter(t => !['string', 'data', 'comment'].includes(t.kind)).map(t => ({ ...t, value: line.slice(t.start, t.end).toLowerCase() })));
  }).join('\n');
}

function bytesToData(bytes, { start = 10, step = 10, numbered = true, perLine = 8 } = {}) {
  if (!Number.isInteger(perLine) || perLine < 1 || perLine > 16) throw new Error('Bytes per DATA line must be 1–16.');
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(step) || step < 1 || start + (Math.ceil(bytes.length / perLine) - 1) * step > 63999) throw new Error('DATA line numbers exceed the BASIC range.');
  const lines = [];
  for (let i = 0; i < bytes.length; i += perLine) lines.push(`${numbered ? start + lines.length * step + ' ' : ''}DATA ${[...bytes.subarray(i, i + perLine)].join(',')}`);
  return lines.join('\n') + (lines.length ? '\n' : '');
}

function dataToBytes(source) {
  const bytes = [];
  for (const [row, raw] of source.split(/\r?\n/).entries()) {
    const tokens = lex(raw.replace(/^\s*\d+\s*/, ''));
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].kind !== 'keyword' || tokens[i].value !== 'DATA') continue;
      let values = '';
      for (i++; i < tokens.length && tokens[i].value !== ':'; i++) {
        if (tokens[i].kind === 'string') throw new Error(`Line ${row + 1}: string DATA cannot be converted to bytes.`);
        values += tokens[i].value;
      }
      for (const field of values.split(',')) {
        if (!/^\s*\d+\s*$/.test(field) || Number(field) > 255) throw new Error(`Line ${row + 1}: DATA values must be integer bytes (0–255).`);
        bytes.push(Number(field));
      }
    }
  }
  if (!bytes.length) throw new Error('No numeric DATA statements found.');
  return Buffer.from(bytes);
}

module.exports = { V2, KEYWORDS, lex, references, analyze, requireValid, renumber, toPetcat, bytesToData, dataToBytes };
