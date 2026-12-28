'use strict';
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const basic = require('./basic');
const { getTargets } = require('./targets');
const tools = require('./toolchain');

function activate(context) {
  const output = vscode.window.createOutputChannel('Ready');
  const diagnostics = vscode.languages.createDiagnosticCollection('ready');
  const targetStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  const modeStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 19);
  const timers = new Map();
  const emulators = new Set();
  let busy = false;
  targetStatus.command = 'ready.selectTarget';
  modeStatus.command = 'ready.selectMode';
  const log = text => output.appendLine(text);
  context.subscriptions.push(output, diagnostics, targetStatus, modeStatus, { dispose() {
    for (const timer of timers.values()) clearTimeout(timer);
    for (const child of emulators) child.kill();
  } });

  const config = doc => vscode.workspace.getConfiguration('ready', doc?.uri);
  function options(doc) {
    const c = config(doc);
    const targets = getTargets(c.get('customTargets', {}));
    const targetId = c.get('target', 'c64');
    if (!Object.hasOwn(targets, targetId)) throw new Error(`Unknown target '${targetId}'. Use Ready: Select Target.`);
    return { target: targets[targetId], targetId, mode: c.get('sourceMode', 'auto'), start: c.get('lineStart', 10), step: c.get('lineStep', 10), characterCase: c.get('characterCase', 'screen'), petcat: c.get('tools.petcat', 'petcat'), log };
  }
  function editor() {
    const e = vscode.window.activeTextEditor;
    if (!e || e.document.languageId !== 'cbmbasic') throw new Error('Open a Commodore BASIC (.bas or .cbm) file first.');
    return e;
  }
  function trusted() {
    if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace before running external tools. Editing and checks remain available.');
  }
  function validate(doc, force = false) {
    if (doc.languageId !== 'cbmbasic') return;
    if (!force && !config(doc).get('validation', true)) { diagnostics.delete(doc.uri); return; }
    try {
      const o = options(doc);
      const result = basic.analyze(doc.getText(), { ...o, basic: o.target.basic });
      diagnostics.set(doc.uri, result.issues.map(issue => {
        const text = doc.lineAt(issue.line).text;
        const range = new vscode.Range(issue.line, Math.min(issue.column, text.length), issue.line, text.length);
        const d = new vscode.Diagnostic(range, issue.message, issue.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
        d.source = 'Ready';
        return d;
      }));
      return result;
    } catch (error) {
      const d = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0), error.message, vscode.DiagnosticSeverity.Error);
      d.source = 'Ready configuration';
      diagnostics.set(doc.uri, [d]);
    }
  }
  function status() {
    const doc = vscode.window.activeTextEditor?.document;
    if (doc?.languageId !== 'cbmbasic') { targetStatus.hide(); modeStatus.hide(); return; }
    try {
      const o = options(doc);
      const result = basic.analyze(doc.getText(), { ...o, basic: o.target.basic });
      targetStatus.text = `$(device-desktop) ${o.target.name}`;
      targetStatus.tooltip = 'Ready: Select Commodore target';
      modeStatus.text = `$(list-ordered) ${result.mode === 'classic' ? 'Classic' : 'Unclassic'}${o.mode === 'auto' ? ' (Auto)' : ''}`;
      modeStatus.tooltip = 'Ready: Select source mode';
    } catch (error) { targetStatus.text = '$(warning) Ready: target/settings'; targetStatus.tooltip = error.message; modeStatus.text = 'Ready: mode'; }
    targetStatus.show(); modeStatus.show();
  }
  function register(id, fn, exclusive = false) {
    context.subscriptions.push(vscode.commands.registerCommand(`ready.${id}`, async () => {
      if (exclusive && busy) { vscode.window.showInformationMessage('Ready is still building.'); return; }
      if (exclusive) busy = true;
      try { return await fn(); }
      catch (error) { log(error.stack || error.message); output.show(true); vscode.window.showErrorMessage(`Ready: ${error.message}`); }
      finally { if (exclusive) busy = false; }
    }));
  }
  async function buildActive() {
    trusted();
    const doc = editor().document;
    if (!await doc.save()) throw new Error('Save the BASIC source before building.');
    if (doc.uri.scheme !== 'file') throw new Error('Ready builds require a local file.');
    const o = options(doc);
    validate(doc, true);
    output.show(true);
    log(`\nBuilding ${path.basename(doc.fileName)} for ${o.target.name}…`);
    const result = await tools.build({ ...o, source: doc.getText(), sourcePath: doc.fileName });
    for (const issue of result.result.issues) log(`${issue.severity}: source line ${issue.line + 1}: ${issue.message}`);
    log(`Built ${result.prg}`);
    return { ...result, doc, options: o };
  }

  register('build', async () => { await buildActive(); vscode.window.showInformationMessage('Ready: PRG built. See Ready output for the file path.'); }, true);
  register('run', async () => {
    const built = await buildActive();
    const c = config(built.doc);
    const child = await tools.launch(built.options.target, built.prg, { emulator: c.get('tools.emulator', ''), args: c.get('emulatorArgs', []), useUserSettings: c.get('useUserViceSettings', false), log });
    emulators.add(child);
    child.stdout.on('data', data => output.append(data.toString()));
    child.stderr.on('data', data => output.append(data.toString()));
    child.on('error', error => { emulators.delete(child); log(error.message); vscode.window.showErrorMessage(`Ready: Could not start VICE: ${error.message}. Check ready.tools.emulator.`); });
    child.on('close', (code, signal) => {
      emulators.delete(child);
      log(`VICE stopped (${signal || code}).`);
      if (code && !signal) vscode.window.showErrorMessage('Ready: VICE exited with an error. See the Ready output channel for details.');
    });
  }, true);
  register('stop', () => { for (const child of emulators) child.kill(); });
  register('check', () => {
    const result = validate(editor().document, true);
    if (!result) return;
    const errors = result.issues.filter(i => i.severity === 'error').length;
    const warnings = result.issues.length - errors;
    vscode.window.showInformationMessage(`Ready: ${errors} structural error(s), ${warnings} warning(s). Run in VICE to test runtime behavior.`);
  });
  async function updateSetting(key, value, doc) {
    const scope = doc && vscode.workspace.getWorkspaceFolder(doc.uri) ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    await config(doc).update(key, value, scope);
  }
  register('selectTarget', async () => {
    const doc = vscode.window.activeTextEditor?.document;
    const targets = getTargets(config(doc).get('customTargets', {}));
    const pick = await vscode.window.showQuickPick(Object.entries(targets).map(([id, t]) => ({ label: t.name, description: `${id} · ${t.emulator}`, id })), { title: 'Ready: Select Target' });
    if (pick) await updateSetting('target', pick.id, doc);
  });
  register('selectMode', async () => {
    const doc = vscode.window.activeTextEditor?.document;
    const pick = await vscode.window.showQuickPick([
      { label: 'Auto', description: 'Detect Classic or Unclassic from the source', id: 'auto' },
      { label: 'Classic', description: 'Explicit BASIC line numbers', id: 'classic' },
      { label: 'Unclassic', description: 'Statements and @labels; generate line numbers at build time', id: 'unclassic' }
    ], { title: 'Ready: Source Mode' });
    if (pick) await updateSetting('sourceMode', pick.id, doc);
  });
  register('renumber', async () => {
    const e = editor();
    const o = options(e.document);
    const text = basic.renumber(e.document.getText(), { ...o, basic: o.target.basic });
    if (basic.analyze(e.document.getText(), { ...o, basic: o.target.basic }).mode === 'unclassic') {
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'cbmbasic', content: text }));
      vscode.window.showInformationMessage('Ready: Numbered copy opened. Select Classic or Auto mode before building it.');
    } else await e.edit(edit => edit.replace(new vscode.Range(e.document.positionAt(0), e.document.positionAt(e.document.getText().length)), text));
  });
  register('disk', async () => {
    const built = await buildActive();
    const destination = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(path.join(built.dir, 'program.d64')), filters: { 'Commodore disk': ['d64'] } });
    if (!destination) return;
    if (destination.scheme !== 'file') throw new Error('Choose a local disk-image path.');
    await tools.createDisk(built.prg, destination.fsPath, { c1541: config(built.doc).get('tools.c1541', 'c1541'), name: path.parse(built.doc.fileName).name, log });
    vscode.window.showInformationMessage(`Ready: Created ${destination.fsPath}`);
  }, true);
  register('importPrg', async () => {
    trusted();
    const o = options(vscode.window.activeTextEditor?.document);
    const files = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'Tokenized BASIC': ['prg'] } });
    if (!files?.length) return;
    const content = await tools.importPrg(files[0].fsPath, o.target, o.petcat, log);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'cbmbasic', content }));
    vscode.window.showInformationMessage('Ready: Imported using the selected target dialect. Use Auto/Classic mode and Petcat character case for faithful rebuilding.');
  }, true);
  register('binaryToData', async () => {
    const files = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'Binary or PRG': ['bin', 'prg'], 'All files': ['*'] } });
    if (!files?.length) return;
    const stat = await fs.stat(files[0].fsPath);
    if (stat.size > 65536) throw new Error('Binary-to-DATA input must be at most 64 KiB.');
    let bytes = await fs.readFile(files[0].fsPath);
    if (/\.prg$/i.test(files[0].fsPath)) {
      if (bytes.length < 2) throw new Error('A PRG needs a two-byte load address.');
      const pick = await vscode.window.showQuickPick(['Skip PRG load-address header', 'Include every byte'], { title: `PRG load address: $${bytes.readUInt16LE(0).toString(16).padStart(4, '0')}` });
      if (!pick) return;
      if (pick.startsWith('Skip')) bytes = bytes.subarray(2);
    }
    const doc = vscode.window.activeTextEditor?.document;
    const o = options(doc);
    const detected = doc?.languageId === 'cbmbasic' ? basic.analyze(doc.getText(), { ...o, basic: o.target.basic }).mode : 'classic';
    const content = basic.bytesToData(bytes, { ...o, numbered: o.mode === 'classic' || (o.mode === 'auto' && detected === 'classic') });
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'cbmbasic', content }));
  });
  function selectedData() {
    const e = editor();
    return basic.dataToBytes(e.selection.isEmpty ? e.document.getText() : e.document.getText(e.selection));
  }
  register('dataToBinary', async () => {
    const bytes = selectedData();
    const destination = await vscode.window.showSaveDialog({ filters: { 'Raw binary (no load address)': ['bin'] } });
    if (destination) { await vscode.workspace.fs.writeFile(destination, bytes); vscode.window.showInformationMessage(`Ready: Wrote ${bytes.length} bytes.`); }
  });
  register('dataToAssembly', async () => {
    const bytes = selectedData();
    const rows = ['; Ready DATA export: raw bytes; add the origin for your assembler.'];
    for (let i = 0; i < bytes.length; i += 8) rows.push('.byte ' + [...bytes.subarray(i, i + 8)].map(b => '$' + b.toString(16).padStart(2, '0')).join(','));
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'asm', content: rows.join('\n') + '\n' }));
  });
  register('tools', async () => {
    trusted();
    const doc = vscode.window.activeTextEditor?.document;
    const o = options(doc);
    output.show(true);
    const checks = [[o.petcat, ['-version']], [config(doc).get('tools.c1541', 'c1541'), ['-help']], [config(doc).get('tools.emulator', '') || o.target.emulator, ['-version']]];
    let failures = 0;
    for (const [exe, args] of checks) {
      try { await tools.execute(exe, args, { log, timeout: 10000 }); }
      catch (error) { failures++; log(error.message); }
    }
    vscode.window.showInformationMessage(`Ready: Toolchain check finished (${failures} failure(s)). See Ready output.`);
  }, true);

  context.subscriptions.push(vscode.workspace.onDidOpenTextDocument(doc => validate(doc)));
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(doc => { diagnostics.delete(doc.uri); clearTimeout(timers.get(doc.uri.toString())); timers.delete(doc.uri.toString()); }));
  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(event => {
    if (event.document.languageId !== 'cbmbasic') return;
    const key = event.document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => { timers.delete(key); validate(event.document); status(); }, 250));
  }));
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('ready')) { for (const doc of vscode.workspace.textDocuments) validate(doc); status(); } }));
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(status));
  const selector = { language: 'cbmbasic' };
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider(selector, {
    provideCompletionItems(doc) {
      const o = options(doc);
      const words = o.target.basic === '2' ? basic.V2 : basic.KEYWORDS;
      const items = words.map(word => new vscode.CompletionItem(word, vscode.CompletionItemKind.Keyword));
      const result = basic.analyze(doc.getText(), { ...o, basic: o.target.basic });
      for (const name of result.labels.keys()) items.push(new vscode.CompletionItem(name.toLowerCase(), vscode.CompletionItemKind.Reference));
      return items;
    }
  }));
  context.subscriptions.push(vscode.languages.registerDocumentSymbolProvider(selector, {
    provideDocumentSymbols(doc) {
      const o = options(doc);
      const result = basic.analyze(doc.getText(), { ...o, basic: o.target.basic });
      return result.lines.map(line => {
        const range = doc.lineAt(line.row).range;
        const names = [...result.labels].filter(([, n]) => n === line.number).map(([label]) => label).join(', ');
        return new vscode.DocumentSymbol(names || String(line.number), line.body, vscode.SymbolKind.Function, range, range);
      });
    }
  }));
  context.subscriptions.push(vscode.languages.registerDefinitionProvider(selector, {
    provideDefinition(doc, position) {
      const o = options(doc);
      const result = basic.analyze(doc.getText(), { ...o, basic: o.target.basic });
      const line = result.lines.find(l => l.row === position.line);
      const ref = line?.refs.find(r => position.character >= r.start + line.offset && position.character <= r.end + line.offset);
      if (!ref) return;
      const number = ref.kind === 'label' ? result.labels.get(ref.value) : Number(ref.value);
      const destination = result.lines.find(l => l.number === number);
      if (destination) return new vscode.Location(doc.uri, new vscode.Position(destination.row, destination.offset));
    }
  }));
  for (const doc of vscode.workspace.textDocuments) validate(doc);
  status();
}

module.exports = { activate };
