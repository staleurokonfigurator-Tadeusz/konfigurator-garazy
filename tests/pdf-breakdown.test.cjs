/* eslint-disable @typescript-eslint/no-require-imports */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname,'..');
const cache = {};
function load(file) {
  if (cache[file]) return cache[file];
  const exports = {}; cache[file] = exports;
  const out = ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const resolve = base => ['.ts','.tsx'].map(ext=>base+ext).find(f=>fs.existsSync(path.join(root,f)));
  const req = id => id.startsWith('@/') ? load(resolve('src/'+id.slice(2)))
    : id.startsWith('.') ? load(resolve(path.posix.join(path.posix.dirname(file), id)))
    : require(id);
  new Function('exports','require',out)(exports,req);
  return exports;
}
const pricing = load('src/lib/garagePricing.ts');
const presets = load('src/lib/garagePresets.ts');
const PIR = 'sqm_pir_v';
const data = {
  pricing: { sqm_single_v: 330, sqm_dual_v: 360, [PIR]: 690, gutter_v: 45, skylight_v: 120, win_80x60: 290, win_40x180: 340, win_60x180: 390,
    gate_up_2x2: 900, gate_up_3x2: 1100, gate_up_4x2: 1500, gate_up_5x2: 1900, gate_sec_3x2: 4200, gate_sec_4x2: 5200, gate_sec_5x2: 6100,
    gate_double_3x2: 1300, gate_double_4x2: 1700, door_in_gate_v: 450, door_t: 'pct_base', door_v: 4, flash_corner_t: 'fixed', flash_corner_v: 250,
    flash_roof_t: 'pct_final', flash_roof_v: 3, wood_t: 'pct_final', wood_v: 12, roof_tile_v: 60, integrated_carport_m2_v: 150 },
  baseConfig: { h: 210 },
  addons: [{ id: 'kotwy', label: 'Kotwienie', type: 'fixed', price: 300 }, { id: 'malowanie', label: 'Malowanie', type: 'pct', price: 5 }, { id: 'folia', label: 'Mata', type: 'm2', price: 25 }],
  colors: [{ id: 'ral9006', price: 0 }, { id: 'oak', label: 'Złoty dąb', type: 'drewnopodobny', price: 400 }],
};
const baseConfig = {
  width: 300, length: 500, height: 230, roofType: 'dual-slope', gutters: true, applyColorToAll: false, removeFoil: false,
  wallProfile: 'poziome-t14', wallColor: 'oak', roofProfile: 'pionowe-t7', roofColor: 'ral9006', gateProfile: 'poziome-t14', gateColor: 'ral9006',
  doorProfile: 'poziome-t14', doorColor: 'ral9006', cornerFlashingColor: 'ral9006', roofFlashingColor: 'ral9006', gutterColor: 'ral9006', windowColor: 'ral9006',
  extraOptions: ['cornerFlashings', 'roofFlashings', 'kotwy', 'malowanie', 'folia'],
  elements: [
    { id: 'g', type: 'gate', wall: 'front', x: 0, y: 0, width: 250, height: 200, gateType: 'up-and-over', hasDoor: true },
    { id: 'd', type: 'door', wall: 'left', x: 0, y: 0, width: 90, height: 200 },
    { id: 'w', type: 'window', wall: 'right', x: 0, y: 120, width: 100, height: 70 },
    { id: 's', type: 'skylight', wall: 'back', x: 0, y: 150, width: 200, height: 30 },
  ],
};

test('rozbicie ceny sumuje się dokładnie do ceny z cennika', () => {
  const configs = [baseConfig, { ...baseConfig, buildingMaterial: 'pir' }, { ...baseConfig, roofType: 'slope-back', gutters: false, extraOptions: [] }];
  let n = 0; for (const preset of presets.GARAGE_PRESETS) configs.push(preset.apply(baseConfig, () => 'id' + n++));
  for (const config of configs) {
    const breakdown = pricing.calculateGaragePriceBreakdown(config, data);
    const sum = breakdown.sections.reduce((total, section) => total + section.lines.reduce((s, line) => s + line.amount, 0), 0);
    assert.equal(breakdown.total, pricing.calculateGaragePrice(config, data));
    assert.ok(Math.abs(sum - breakdown.total) < 0.01, `suma ${sum} ≠ ${breakdown.total}`);
    assert.ok(breakdown.sections[0].lines.length >= 3);
  }
});

test('domyślne przetłoczenia: poziome T-14 dla ścian, bram i drzwi', () => {
  const page = fs.readFileSync(path.join(root, 'src/app/page.tsx'), 'utf8');
  for (const field of ['wallProfile', 'gateProfile', 'doorProfile']) assert.match(page, new RegExp(`${field}: 'poziome-t14'`));
  assert.match(page, /roofProfile: 'pionowe-t7'/);
});
