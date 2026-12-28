'use strict';

const TARGETS = Object.freeze({
  c64: { name: 'C64 · BASIC 2.0', emulator: 'x64sc', basic: '2', loadAddress: 0x0801 },
  c128: { name: 'C128 · BASIC 7.0', emulator: 'x128', basic: '70', loadAddress: 0x1c01 },
  vic20: { name: 'VIC-20 (unexpanded) · BASIC 2.0', emulator: 'xvic', basic: '2', loadAddress: 0x1001 },
  pet: { name: 'PET 4032 · BASIC 4.0', emulator: 'xpet', basic: '40', loadAddress: 0x0401, args: ['-model', '4032'] },
  plus4: { name: 'Plus/4 · BASIC 3.5', emulator: 'xplus4', basic: '3', loadAddress: 0x1001 }
});

function getTargets(custom = {}) {
  const targets = { ...TARGETS };
  for (const [id, target] of Object.entries(custom)) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || !target || typeof target.name !== 'string' ||
        typeof target.emulator !== 'string' || !target.emulator.trim() ||
        typeof target.basic !== 'string' || !/^[a-zA-Z0-9]+$/.test(target.basic) ||
        !Number.isInteger(target.loadAddress) || target.loadAddress < 0 || target.loadAddress > 65535 ||
        (target.args !== undefined && (!Array.isArray(target.args) || target.args.some(a => typeof a !== 'string')))) {
      throw new Error(`Invalid custom target: ${id}. Supply name, emulator, basic, loadAddress and optional args.`);
    }
    targets[id] = { ...target };
  }
  return targets;
}

module.exports = { TARGETS, getTargets };
