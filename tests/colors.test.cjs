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
const extras = load('src/lib/garageExtras.ts');
const pricing = load('src/lib/garagePricing.ts');

const base = {
  width: 300, length: 500, height: 210, roofType: 'dual-slope', gutters: false, applyColorToAll: false, removeFoil: false,
  wallProfile: 'pionowe-t7', wallColor: 'ral9006', roofProfile: 'pionowe-t7', roofColor: 'ral9006',
  gateProfile: 'pionowe-t7', gateColor: 'ral9006', doorProfile: 'pionowe-t7', doorColor: 'ral9006',
  cornerFlashingColor: 'ral9006', roofFlashingColor: 'ral9006', gutterColor: 'ral9006', windowColor: 'ral9006',
  elements: [
    { id: 'g1', type: 'gate', wall: 'front', x: -80, y: 0, width: 140, height: 200, gateType: 'up-and-over' },
    { id: 'g2', type: 'gate', wall: 'front', x: 80, y: 0, width: 140, height: 200, gateType: 'up-and-over' },
  ],
  hasCarport: true, carportSide: 'right', carportRight: { width: 300, postColor: 'ral9006', walls: { front: true, back: false, side: true } },
};

test('gate colour: own colour or the shared one', () => {
  assert.equal(extras.getGateColor(base, base.elements[0]), 'ral9006');
  assert.equal(extras.getGateColor(base, { color: 'oak' }), 'oak');
});

test('carport slats: defaults, per-slat colours and preservation on other carport changes', () => {
  const count = extras.getCarportSlatCount(base);
  assert.equal(count, 12);
  const insert = [...Array(count).keys()].filter(i => extras.isCarportInsertSlat(i, count));
  assert.deepEqual(insert, [5, 6]);
  assert.equal(extras.getCarportSlatColor(base, 'right', 'front', 0), 'ral9006');
  let next = extras.setCarportSlatColors(base, 'right', 'front', [1, 3], 'oak');
  assert.equal(extras.getCarportSlatColor(next, 'right', 'front', 3), 'oak');
  assert.equal(extras.getCarportSlatColor(next, 'right', 'front', 2), 'ral9006');
  assert.equal(extras.getCarportSlatColor(next, 'right', 'side', 3), 'ral9006');
  // Zmiana szerokości wiaty nie może zgubić kolorów lameli.
  next = extras.withCarportSettings(next, 'right', { width: 350 });
  assert.equal(extras.getCarportSlatColor(next, 'right', 'front', 1), 'oak');
  assert.deepEqual(extras.getCarportSlatColorIds(next).sort(), ['oak', 'oak']);
  // Przywrócenie domyślnego usuwa wpisy.
  next = extras.setCarportSlatColors(next, 'right', 'front', [1, 3], null);
  assert.deepEqual(extras.getCarportSlatColorIds(next), []);
  assert.equal(extras.getCarportSettings(next, 'right').slatColors.front, undefined);
});

test('pricing counts a priced colour used only on one gate or on slats', () => {
  const appData = {
    pricing: { base_m2: 300, price_m2: 300 },
    colors: [{ id: 'ral9006', type: 'Matowe', price: 0 }, { id: 'oak', type: 'Drewnopodobne', price: 250 }],
  };
  const plain = pricing.calculateGaragePrice(base, appData);
  const oneGate = pricing.calculateGaragePrice({ ...base, elements: [base.elements[0], { ...base.elements[1], color: 'oak' }] }, appData);
  const slats = pricing.calculateGaragePrice(extras.setCarportSlatColors(base, 'right', 'side', [0], 'oak'), appData);
  assert.ok(oneGate > plain, `gate colour price: ${oneGate} > ${plain}`);
  assert.ok(slats > plain, `slat colour price: ${slats} > ${plain}`);
  assert.equal(oneGate, pricing.calculateGaragePrice({ ...base, gateColor: 'oak' }, appData));
});
