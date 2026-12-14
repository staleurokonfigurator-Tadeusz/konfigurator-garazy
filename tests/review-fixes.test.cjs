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
const options = load('src/lib/garageOptions.ts');
const collision = load('src/lib/collision.ts');
const colors = load('src/lib/colorGroups.ts');
const legal = load('src/lib/legalLinks.ts');
const summary = load('src/lib/quoteSummary.ts');

const garage = (over = {}) => ({
  width: 500, length: 600, height: 210, roofType: 'dual-slope', gutters: false, applyColorToAll: false, removeFoil: false,
  wallColor: 'a', roofColor: 'a', gateColor: 'a', doorColor: 'a', windowColor: 'a', cornerFlashingColor: 'a', roofFlashingColor: 'a', gutterColor: 'a',
  wallProfile: 'pionowe-t7', roofProfile: 'pionowe-t7', gateProfile: 'pionowe-t7', doorProfile: 'pionowe-t7',
  elements: [], ...over,
});
const valid = config => config.elements.every((el, index) => {
  const wall = el.wall === 'front' || el.wall === 'back' ? config.width : config.length;
  const rect = collision.getElementRect(el);
  return collision.checkWallBounds(rect, wall, config.height)
    && config.elements.every((other, j) => j === index || other.wall !== el.wall || !collision.checkCollision(rect, collision.getElementRect(other)));
});

test('narrowing the garage keeps openings on the wall', () => {
  const config = garage({ elements: [
    { id: 'g', type: 'gate', wall: 'front', x: 0, y: 0, width: 400, height: 200, gateType: 'up-and-over' },
    { id: 'w', type: 'window', wall: 'left', x: 250, y: 100, width: 80, height: 60 },
  ] });
  const narrow = options.fitElementsToWalls({ ...config, width: 300, length: 400 });
  assert.equal(narrow.elements[0].width, 290);
  assert.ok(valid(narrow), JSON.stringify(narrow.elements));
  assert.equal(narrow.elements[1].x, 400 / 2 - 5 - 40);
});

test('lowering the garage lowers gates and windows', () => {
  const config = garage({ elements: [
    { id: 'g', type: 'gate', wall: 'front', x: 0, y: 0, width: 300, height: 200, clearanceHeight: 190, gateType: 'swing' },
    { id: 'w', type: 'window', wall: 'back', x: 0, y: 140, width: 80, height: 60 },
  ] });
  const low = options.fitElementsToWalls({ ...config, height: 200 });
  assert.equal(low.elements[0].height, 195);
  assert.equal(low.elements[0].clearanceHeight, 185);
  assert.equal(low.elements[1].y, 135);
  assert.ok(valid(low));
});

test('unchanged garage returns the same object', () => {
  const config = garage({ elements: [{ id: 'd', type: 'door', wall: 'right', x: 0, y: 0, width: 100, height: 200 }] });
  assert.equal(options.fitElementsToWalls(config), config);
});

test('colour groups follow WordPress order', () => {
  const list = [{ id: 'z', type: 'Drewnopodobne' }, { id: 'r', type: 'Połysk' }, { id: 'm', type: 'Mat' }, { id: 'x' }];
  assert.deepEqual(colors.groupColors(list, ['Mat', 'Połysk', 'Drewnopodobne']).map(([name]) => name), ['Mat', 'Połysk', 'Drewnopodobne', 'Inne']);
  // WordPress potrafi wysłać pusty tekst albo obiekt zamiast listy.
  assert.deepEqual(colors.groupColors(list, '').map(([name]) => name), ['Drewnopodobne', 'Połysk', 'Mat', 'Inne']);
  assert.deepEqual(colors.groupColors(list, 'Mat, Połysk').map(([name]) => name), ['Mat', 'Połysk', 'Drewnopodobne', 'Inne']);
  assert.deepEqual(colors.groupColors(list, { 0: 'Połysk' }).map(([name]) => name), ['Połysk', 'Drewnopodobne', 'Mat', 'Inne']);
});

test('policy links point to the WordPress site', () => {
  assert.equal(legal.legalUrls().privacy, 'https://konfigurator.staleuro.pl/polityka-prywatnosci/');
  legal.setLegalSiteOrigin('https://konfigurator.staleuro.pl/konfigurator');
  assert.equal(legal.legalUrls().cookies, 'https://konfigurator.staleuro.pl/polityka-cookies/');
  legal.setLegalSiteOrigin('http://evil.example');
  assert.equal(legal.legalUrls().privacy, 'https://konfigurator.staleuro.pl/polityka-prywatnosci/');
});

test('skylight is described on its wall, not on the roof', () => {
  const config = garage({ elements: [{ id: 's', type: 'skylight', wall: 'left', x: 0, y: 150, width: 100, height: 30 }] });
  const rows = summary.quoteSpecRows(config, id => id || '—', []);
  const text = rows.map(row => row[1]).join('\n');
  assert.match(text, /Świetlik 100 × 30 cm.*lewa ściana, 250 cm od lewego narożnika, 150 cm nad posadzką/);
});

test('two gates on a narrowed wall are shrunk or reported', () => {
  const config = garage({ width: 600, elements: [
    { id: 'a', type: 'gate', wall: 'front', x: -150, y: 0, width: 250, height: 200, gateType: 'up-and-over' },
    { id: 'b', type: 'gate', wall: 'front', x: 150, y: 0, width: 250, height: 200, gateType: 'up-and-over' },
  ] });
  const mid = options.fitElementsToWalls({ ...config, width: 400 });
  assert.ok(valid(mid), JSON.stringify(mid.elements));
  assert.deepEqual(options.findOpeningConflicts(mid), []);
  const tiny = options.fitElementsToWalls({ ...config, width: 300 });
  assert.equal(options.findOpeningConflicts(tiny).length, 2);
});
