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

const summary = load('src/lib/quoteSummary.ts');
const visibility = load('src/lib/priceVisibility.ts');
const pricing = load('src/lib/garagePricing.ts');

const base = {
  width: 300, length: 500, height: 210, roofType: 'dual-slope', gutters: true, applyColorToAll: false, removeFoil: true,
  wallProfile: 'pionowe-rabek', wallColor: 'winchester-jasny', roofProfile: 'pionowe-t7', roofColor: 'ral-7024',
  gateProfile: 'pionowe-t7', gateColor: 'ral-7024', doorProfile: 'pionowe-t7', doorColor: 'ral-7024',
  cornerFlashingColor: 'ral-7024', roofFlashingColor: 'ral-7024', gutterColor: 'ral-7024', windowColor: 'ral-7024',
  extraOptions: ['cornerFlashings', 'kotwy'],
  elements: [
    { id: 'g1', type: 'gate', wall: 'front', x: 0, y: 0, width: 250, height: 200, gateType: 'sectional', color: 'winchester-jasny' },
    { id: 'd1', type: 'door', wall: 'right', x: 100, y: 0, width: 90, height: 190, hingeSide: 'right' },
  ],
};
const labels = { 'winchester-jasny': 'Winchester jasny', 'ral-7024': 'RAL 7024' };
const colorLabel = id => labels[id] || id;

test('prices are hidden for clients by default, visible in offer mode or when enabled', () => {
  assert.equal(visibility.pricesVisible({}), false);
  assert.equal(visibility.pricesVisible({ features: { showPrices: true } }), true);
  assert.equal(visibility.pricesVisible({ features: { showPrices: false } }, true), true);
});

test('quote specification lists profiles, colours, elements and options', () => {
  const rows = summary.quoteSpecRows(base, colorLabel, [{ id: 'kotwy', label: 'Kotwienie' }]);
  const text = rows.map(([a, b]) => `${a}: ${b}`).join('\n');
  assert.match(text, /blacha na rąbek/);
  assert.match(text, /Winchester jasny/);
  assert.match(text, /Brama segmentowa 250 × 200 cm.*kolor Winchester jasny \(własny\)/);
  assert.match(text, /Drzwi 90 × 190 cm – prawa ściana.*zawiasy prawe/);
  assert.match(text, /Rynny i rury spustowe/);
  assert.match(text, /Kotwienie/);
  assert.match(text, /Ściągnięcie folii/);
  const customer = summary.customerRows({ name: 'Jan', phone: '600', email: 'a@b.pl', street: 'Leśna 1', postalCode: '00-001', city: 'Warszawa' });
  assert.deepEqual(customer[3], ['Adres montażu', 'Leśna 1, 00-001 Warszawa']);
});

test('Winchester jasny counts as a wood colour in pricing (same surcharge as other wood decors)', () => {
  const colors = [
    { id: 'ral-7024', label: 'RAL 7024', type: 'Mat', price: 0 },
    { id: 'zloty-dab', label: 'Złoty Dąb', type: 'Drewnopodobne', price: 0 },
    { id: 'winchester-jasny', label: 'Winchester jasny', type: 'Drewnopodobne', price: 0 },
  ];
  const appData = { baseConfig: { w: 300, l: 500, h: 210, p: 5000 }, pricing: { sqm_dual_v: 150, sqm_single_v: 150, wood_t: 'pct', wood_v: 15 }, addons: [], colors };
  const plain = { ...base, wallColor: 'ral-7024', elements: [] };
  const oak = pricing.calculateGaragePrice({ ...plain, wallColor: 'zloty-dab' }, appData);
  const winchester = pricing.calculateGaragePrice({ ...plain, wallColor: 'winchester-jasny' }, appData);
  assert.ok(winchester > pricing.calculateGaragePrice(plain, appData));
  assert.equal(winchester, oak);
});

test('custom opening sizes: catalogue sizes priced as before, custom ones like the nearest larger size', () => {
  const pricingData = { sqm_dual_v: 100, sqm_single_v: 100, gate_up_2x2: 2000, gate_up_3x2: 3000, gate_up_4x2: 4000, gate_up_5x2: 5000,
    win_80x60: 300, win_40x180: 450, win_60x180: 500, gate_double_3x2: 3500, gate_double_4x2: 4500 };
  const appData = { baseConfig: { w: 300, l: 500, h: 210, p: 5000 }, pricing: pricingData, addons: [], colors: [] };
  const plain = { ...base, wallColor: 'x', roofColor: 'x', gateColor: 'x', doorColor: 'x', windowColor: 'x', cornerFlashingColor: 'x', roofFlashingColor: 'x', gutterColor: 'x', gutters: false, removeFoil: false, extraOptions: [], elements: [] };
  const priceOf = elements => pricing.calculateGaragePrice({ ...plain, elements }, appData);
  const empty = priceOf([]);
  const gate = (width, gateType = 'up-and-over') => ({ id: 'g', type: 'gate', wall: 'front', x: 0, y: 0, width, height: 200, gateType });
  assert.equal(priceOf([gate(290)]) - empty, 3000);
  assert.equal(priceOf([gate(400)]) - empty, 4000);
  assert.equal(priceOf([gate(250)]) - empty, 3000);
  assert.equal(priceOf([gate(350)]) - empty, 4000);
  const win = (width, height) => ({ id: 'w', type: 'window', wall: 'left', x: 0, y: 100, width, height });
  assert.equal(priceOf([win(80, 60)]) - empty, 300);
  assert.equal(priceOf([win(60, 180)]) - empty, 500);
  assert.equal(priceOf([win(70, 50)]) - empty, 300);
  assert.equal(priceOf([win(120, 120)]) - empty, 500);
  assert.equal(pricing.isStandardOpeningSize(win(80, 60)), true);
  assert.equal(pricing.isStandardOpeningSize(win(70, 50)), false);
});
