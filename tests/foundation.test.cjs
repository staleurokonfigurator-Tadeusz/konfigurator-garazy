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
const f = load('src/lib/foundation.ts');
const base = { width: 300, length: 500, height: 213, roofType: 'dual-slope', elements: [] };
const opts = (o={}) => ({ ...f.DEFAULT_FOUNDATION, ...o });

test('slab under a 3 × 5 m garage: area with margin, concrete with reserve, mesh, gravel and cost', () => {
  const r = f.calculateFoundation(base, opts({ slabThickness: 12, margin: 10, concretePrice: 450 }));
  // (3,2 × 5,2) = 16,64 m² × 0,12 = 1,9968 m³ → ×1,05 = 2,1 m³
  assert.equal(r.slabArea, 16.6);
  assert.equal(r.concrete, 2.1);
  assert.equal(r.trucks, 1);
  assert.equal(r.meshSheets, 2);
  assert.equal(r.cost, 945);
  assert.equal(r.hasCarport, false);
});

test('strip footing uses the wall perimeter and no slab materials', () => {
  const r = f.calculateFoundation(base, opts({ garage: 'strip' }));
  // obwód 16 m × 0,3 × 0,8 = 3,84 m³ → ×1,05 = 4,0 m³
  assert.equal(r.concrete, 4);
  assert.equal(r.slabArea, 0);
  assert.equal(r.meshSheets, 0);
});

test('carport: paving area, footings or slab', () => {
  const withCarport = { ...base, hasCarport: true, carportSides: ['right'], carportRight: { width: 300 } };
  const paving = f.calculateFoundation(withCarport, opts({ carport: 'paving' }));
  const footings = f.calculateFoundation(withCarport, opts({ carport: 'footings' }));
  const slab = f.calculateFoundation(withCarport, opts({ carport: 'slab' }));
  assert.equal(paving.hasCarport, true);
  assert.equal(paving.pavingArea, 15);
  assert.ok(footings.concrete > paving.concrete);
  assert.ok(slab.concrete > footings.concrete);
  assert.match(f.foundationShoppingList(slab, opts({ carport: 'slab' })), /Beton C20\/25 razem/);
});
