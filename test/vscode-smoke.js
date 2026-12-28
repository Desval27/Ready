'use strict';
// Run with VS Code --extensionDevelopmentPath=<root> --extensionTestsPath=<this file>.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vscode = require('vscode');

async function run() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ready-editor-smoke-'));
  const resultPath = process.env.READY_SMOKE_RESULT || path.join(os.tmpdir(), 'ready-vscode-smoke-result.json');
  const checks = [];
  try {
    const extension = vscode.extensions.getExtension('TheHouseOfGalahad.ready-cbm');
    assert.ok(extension, 'extension must be discovered');
    await extension.activate();
    checks.push('extension activation');
    const commands = await vscode.commands.getCommands();
    for (const name of ['build', 'run', 'selectMode', 'renumber', 'disk', 'dataToAssembly']) assert.ok(commands.includes('ready.' + name));
    checks.push('command registration');
    const file = path.join(root, 'smoke.bas');
    await fs.writeFile(file, 'PRINT "READY"\nGOTO @done\n@done:\nEND\n');
    const doc = await vscode.workspace.openTextDocument(file);
    assert.equal(doc.languageId, 'cbmbasic');
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('ready.check');
    assert.equal(vscode.languages.getDiagnostics(doc.uri).filter(d => d.source === 'Ready').length, 0);
    checks.push('language registration and diagnostics');
    const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, new vscode.Position(1, 8));
    assert.equal(definitions[0].range.start.line, 3);
    checks.push('label definition navigation');
    const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri);
    assert.equal(symbols.length, 3);
    const completions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(0, 2));
    assert.ok(completions.items.some(c => c.label === 'PRINT'));
    checks.push('outline and completions');
    await vscode.commands.executeCommand('ready.build');
    const artifact = path.join(root, '.ready', 'smoke.bas', 'c64', 'program.prg');
    const bytes = await fs.readFile(artifact);
    assert.equal(bytes.readUInt16LE(0), 0x801);
    checks.push('build through the VS Code command');
    await vscode.commands.executeCommand('ready.renumber');
    assert.equal(doc.getText(), 'PRINT "READY"\nGOTO @done\n@done:\nEND\n', 'renumber must preserve Unclassic source');
    assert.match(vscode.window.activeTextEditor.document.getText(), /^10 PRINT/);
    checks.push('numbered copy preserves Unclassic source');
    await fs.writeFile(resultPath, JSON.stringify({ success: true, checks }, null, 2));
  } catch (error) {
    await fs.writeFile(resultPath, JSON.stringify({ success: false, checks, error: error.stack }, null, 2));
    throw error;
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

module.exports = { run };
