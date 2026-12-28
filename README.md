# Ready

A VS Code extension for writing, checking, building, and running Commodore BASIC. The main target is a C64 with BASIC 2.0; machine profiles keep the editor independent of the target and its tokenizer.

**Version 0.1 is a working prototype.** It uses VICE's `petcat` to build real tokenized PRGs, the selected VICE emulator to run them, and `c1541` to create distributable D64 images. No Node packages or compilation step are needed to use or develop it.

## Try it

1. Open the `Ready` folder or `Ready.code-workspace` in desktop VS Code.
2. Press **F5**, selecting **Run Ready Extension** if prompted. This opens an Extension Development Host with the examples folder.
3. Open `hello-classic.bas` or `hello-unclassic.bas`.
4. Click the **play** button in the editor title, or run **Ready: Run in VICE** from the Command Palette. The source is saved, checked, tokenized, and autostarted in VICE.

Use **Ctrl+Alt+R** to run and **Ctrl+Alt+B** to build (**Cmd+Alt+R/B** on macOS). These shortcuts apply only to Commodore BASIC editors. Click the status bar to select a machine or source mode. **Ready: Stop VICE** stops emulator processes launched by this extension.

Alternatively, install the included `thog-ready-cbm-0.1.0.vsix` with **Extensions → … → Install from VSIX**. Reload VS Code if prompted. 

Alternatively, alternatively the extension is published in the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=TheHouseofGalahad.thog-ready-cbm) for easy installation.

### Requirements

- Desktop VS Code 1.90 or newer.
- VICE with `petcat`, `c1541`, and the emulator for your target, plus that emulator's machine ROMs.
- A trusted, local workspace for external tool execution. Highlighting and structural checks work in Restricted Mode.

Run **Ready: Check Toolchain** to inspect executable availability. Executables are found through the extension host's `PATH`. If necessary, configure full paths in Settings:

```json
{
  "ready.tools.petcat": "/usr/local/bin/petcat",
  "ready.tools.c1541": "/usr/local/bin/c1541",
  "ready.tools.emulator": "/usr/local/bin/x64sc"
}
```

Leave `ready.tools.emulator` empty to use the selected target's default executable. On Windows, use paths to `petcat.exe`, `c1541.exe`, and the relevant emulator; JSON paths need escaped backslashes. With SSH, WSL, or containers, tools run on the extension host, so displaying the emulator requires a working GUI connection there.

## Classic and Unclassic

**Classic** is traditional numbered BASIC:

```basic
10 PRINT "READY."
20 GOSUB 100
30 END
100 PRINT "HELLO!"
110 RETURN
```

**Unclassic** omits line numbers and uses named destinations:

```basic
PRINT "READY."
GOSUB @greeting
END

@greeting:
PRINT "HELLO!"
RETURN
```

The second example builds to ordinary BASIC with generated line numbers. Labels are case insensitive, can appear on their own line or before a statement, and refer to the next statement. References use `@name` after `GOTO`, `GO TO`, `GOSUB`, `THEN`, and `RUN`, including `ON … GOTO/GOSUB` lists. Extended dialects also support line destinations following `ELSE`, `RESTORE`, `RESUME`, and `TRAP`. `RESUME 0` and `TRAP 0` retain their special meanings. Labels are resolved before tokenization and cost no target memory.

Every nonblank source line becomes one BASIC line; use `:` for multiple statements. Blank lines and label-only lines generate no BASIC lines. Use `REM` for comments. Write full keywords rather than the original editor's shifted-letter abbreviations. Unclassic is still CBM BASIC: it does not add block syntax, local variables, or structured control flow. Prefer labels to numeric destinations in Unclassic, since inserting source lines changes generated numbers.

`ready.sourceMode` accepts `classic`, `unclassic`, or `auto` (the default). Auto chooses Classic if any nonblank line begins with a digit; otherwise it chooses Unclassic. Mixing numbered and unnumbered statements is rejected. An explicit mode applies to the workspace folder, not just the active file; use Auto when keeping both styles together.

`ready.lineStart` and `ready.lineStep` default to 10. **Ready: Renumber / Add Line Numbers** renumbers Classic source in one undoable editor edit and updates recognized branch references. It leaves numbers inside strings, DATA, and REM untouched, and refuses to renumber unresolved destinations. For Unclassic, it opens a numbered copy while preserving your labeled source. Select Auto or Classic before building that copy.

## Editing and checking

- Syntax highlighting, keyword completion, snippets, and line/label outline entries.
- Go to Definition on recognized numeric or named branch destinations.
- Diagnostics for duplicate, out-of-order, missing, or out-of-range line numbers; unresolved/duplicate labels; mixed source styles; and unbalanced parentheses outside strings, DATA, and REM.
- Warnings for missing numeric destinations, long BASIC 2.0 source lines, and some statements unavailable in BASIC 2.0.

**The checker is structural, not a complete BASIC parser or emulator.** A successful check or `petcat` build does not prove a program is syntactically or logically correct. `petcat` can tokenize malformed expressions. Run the program in VICE to test it; runtime errors remain on the emulated machine's screen. There is no automatic test/assertion runner for user BASIC programs in this version. Disable live diagnostics with `ready.validation`; **Ready: Check BASIC** still runs them explicitly.

The TextMate grammar favors spaced, readable source. Compact keyword forms are understood by the core branch scanner, but may receive less precise highlighting. Extended dialect completion is a shared keyword list, not a complete per-dialect language service.

### PETSCII and letter case

Source files use ASCII and petcat escapes such as `"{clr}HELLO{down}"`. `ready.characterCase` controls conversion:

- `screen` (default): normalize ASCII letters, including string/DATA/REM text, to petcat's lowercase input convention, which produces normal uppercase PETSCII on the default screen. You can write readable uppercase BASIC without accidentally generating shifted graphics.
- `petcat`: normalize program code while preserving the case of strings, DATA, and REM. Use this for deliberate PETSCII case/graphics and when rebuilding imported listings.

Unicode text is rejected; use petcat escapes for CBM characters. See the [petcat manual](https://vice-emu.sourceforge.io/vice_16.html) for character controls and supported dialects. Control names and screen characters vary by machine.

## Targets

| Profile | BASIC | Load address | Emulator |
| --- | --- | --- | --- |
| `c64` | 2.0 | `$0801` | `x64sc` |
| `c128` | 7.0 | `$1C01` | `x128` |
| `vic20` | 2.0, unexpanded | `$1001` | `xvic` |
| `pet` | 4.0, model 4032 | `$0401` | `xpet -model 4032` |
| `plus4` | 3.5 | `$1001` | `xplus4` |

Profiles choose a petcat dialect, load address, emulator, and optional launch arguments. Machine-specific memory pokes and programs are not automatically portable. Ready supplies a separate VICE configuration under the build directory and disables saving settings on exit; on Linux it also isolates VICE's XDG configuration/state directories. This gives reproducible machine defaults without editing your personal VICE settings. Enable `ready.useUserViceSettings` to use your existing VICE configuration instead. The VIC-20 profile assumes no RAM expansion. Memory layout and available BASIC RAM must match your program. There is a 16-bit address-space check but no target-specific free-RAM check yet.

For another setup, add a profile. For example, configure an 8 KiB expanded VIC-20:

```json
{
  "ready.customTargets": {
    "vic20-8k": {
      "name": "VIC-20 with 8 KiB expansion",
      "emulator": "xvic",
      "basic": "2",
      "loadAddress": 4609,
      "args": ["-memory", "8k"]
    }
  },
  "ready.target": "vic20-8k"
}
```

Additional emulator arguments go in `ready.emulatorArgs`, one array element per argument. Commands use executable/argument arrays without a shell. PRG execution uses VICE's RAM-injection autostart mode. See [VICE autostart settings](https://vice-emu.sourceforge.io/vice_6.html).

## Artifacts and exchange

Builds go next to the source, inside `.ready/<source-filename>/<target>/`:

| File | Purpose |
| --- | --- |
| `program.prg` | Tokenized program with its two-byte load address |
| `program.numbered.bas` | Readable generated listing |
| `program.map.json` | BASIC line → original one-based source line mapping |

Builds use temporary files and publish the PRG only after successful tokenization. A failed tokenizer run preserves the last successful output and never launches it as the new build. Add `.ready/` to your project's `.gitignore`.

**Ready: Create D64 Disk Image** builds the active program, asks where to save the image, and creates a standard 35-track disk with one PRG. A sanitized, 16-character source filename becomes the disk/program name. The image can be loaded with `LOAD"*",8` followed by `RUN` on a compatible setup. The [VICE disk utility documentation](https://vice-emu.sourceforge.io/vice_14.html) describes additional image operations.

**Ready: Import BASIC PRG** detokenizes a selected PRG into a new unsaved document using the selected dialect. Choose Auto/Classic mode and `petcat` character case for rebuilding. Import expects tokenized BASIC; it is not a machine-code disassembler.

**Ready: Binary / PRG to DATA** creates numeric DATA statements in a new document. For a PRG, choose whether to omit the two-byte load-address header. **Ready: DATA to Binary** exports numeric DATA from the selection (or entire document) as raw bytes, with no load address. **Ready: DATA to Assembly Bytes** opens the same data as `.byte $xx,…` directives. Only integer byte values 0–255 are accepted for export.

For an assembly-to-DATA workflow today, assemble with your existing assembler and import the resulting binary/PRG. The reverse conversion emits byte directives, not recovered labels or assembly instructions. `examples/data-loader.bas` demonstrates a six-byte 6502 routine called from BASIC.

## Debugging and next steps

VICE supplies machine-level debugging through its monitor. You can open the monitor in the emulator while running a Ready program. This release does **not** register a VS Code debug adapter, so editor breakpoints, stepping, and variable watches are not connected to VICE.

A practical development sequence is:

1. Add automated BASIC runtime tests using bounded emulator sessions and memory/screen assertions.
2. Connect VICE's [binary monitor](https://vice-emu.sourceforge.io/vice_13.html) to a VS Code debug adapter for CPU stepping, registers, memory, and machine-code breakpoints.
3. Use the generated source map and target-specific BASIC interpreter hooks for BASIC line stepping, breakpoints, and variables.
4. Add multi-file disk projects, tape image export (T64/TAP), and richer PETSCII editing.
5. Add assembler adapters, linker/source maps, mixed BASIC/assembly projects, and standalone assembly programs.

The independent source processor and target/toolchain modules provide a starting point for that work. BASIC interpreter hooks need to be versioned per machine/ROM; machine-code breakpoints alone do not give BASIC source debugging.

## Develop and verify

No installation step is required before pressing F5. JavaScript runs directly in VS Code's extension host.

```sh
npm test                       # Node.js 20+; real VICE integration when installed
bash scripts/test.sh           # also supports this machine's VS Code Electron runtime
READY_TEST_VICE=1 bash scripts/test.sh  # also execute bounded C64 runtime tests
python3 scripts/package.py     # creates a local VSIX without npm or network access
```

Tests cover numbering/labels, literal preservation, diagnostics, DATA conversion, profile validation, actual tokenization/detokenization for all built-in targets, D64 extraction, and build failure cleanup. Missing external tools cause the corresponding integration tests to skip explicitly. The opt-in runtime test launches bounded C64 sessions, performs arithmetic and a branch in both source modes, and checks that each reaches its success write to VICE's debug cartridge.

`test/vscode-smoke.js` is also an extension-host test entry point. Run VS Code with `--extensionDevelopmentPath=<Ready folder>` and `--extensionTestsPath=<Ready folder>/test/vscode-smoke.js`, using a temporary user-data directory and trusted workspace. It checks actual activation, commands, diagnostics, completion, navigation, building, and numbered-copy behavior. It writes a result to the system temp directory as `ready-vscode-smoke-result.json`.

Validated on this Linux workspace with VICE 3.10: all 17 unit/integration/runtime tests passed; the extension-host smoke test passed; VS Code successfully installed the generated VSIX into an isolated test profile. C128/VIC-20/PET/Plus/4 validation covered tokenization and load addresses, not emulator execution. Windows/macOS have not been exercised. The installed SDL VICE build crashed while reading the existing user configuration, which motivated the separate-config launch default.

| Module | Responsibility |
| --- | --- |
| `src/basic.js` | Source analysis, labels, renumbering, PETSCII preparation, DATA conversion |
| `src/targets.js` | Built-in/custom target profiles |
| `src/toolchain.js` | External tools, build artifacts, emulator launch, disk export |
| `src/extension.js` | VS Code commands, diagnostics, navigation, status, process lifecycle |

The extension's publisher ID is `TheHouseOfGalahad`, and its full extension ID is `TheHouseOfGalahad.ready-cbm`. Ready is licensed under the [MIT License](LICENSE). The `.vsix` builder includes extension sources, documentation, examples, the icon, and the license; it excludes workspace internals and generated artifacts.
