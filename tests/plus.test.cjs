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

test('quote rows include site and date answers', () => {
  const rows = summary.customerRows({ name: 'Jan', phone: '600', email: 'a@b.pl', street: 'Polna 1', postalCode: '30-001', city: 'Kraków', surface: 'kostka', slab: 'brak', installDate: '1-3m' });
  const map = Object.fromEntries(rows);
  assert.equal(map['Podłoże'], 'Kostka brukowa');
  assert.equal(map['Wylewka'], 'Nie ma – przygotuję we własnym zakresie');
  assert.equal(map['Termin montażu'], 'Za 1–3 miesiące');
  assert.equal(summary.customerRows({ name: 'Jan', phone: '600', email: 'a@b.pl', street: 'x', postalCode: '1', city: 'y' }).find(r => r[0] === 'Podłoże')[1], '—');
});

test('form choices match the WordPress plugin keys', () => {
  const php = fs.readFileSync(path.join(root, 'wordpress/staleuro-konfigurator-plus/includes/quotes.php'), 'utf8');
  for (const [group, values] of Object.entries(summary.QUOTE_CHOICES)) {
    for (const [key, label] of Object.entries(values)) {
      assert.ok(php.includes(`'${key}' => '${label}'`), `${group}.${key} w wtyczce`);
    }
  }
});

test('offer prefill reads customer data and default brand', () => {
  global.window = { atob: s => Buffer.from(s, 'base64').toString('binary') };
  global.escape = s => s.replace(/[^\w.@*+\-/]/g, ch => ch.charCodeAt(0) < 256 ? '%' + ch.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase() : '%u' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
  const prefill = load('src/lib/offerPrefill.ts');
  const empty = { brand: 'gardhouse', name: '', company: '', email: '', phone: '', address: '', notes: '', validDays: 14, arUrl: '' };
  prefill.setOfferDefaults('https://konfigurator.staleuro.pl/wyceny/');
  assert.equal(prefill.offerInitialCustomer(empty).brand, 'staleuro');
  const raw = Buffer.from(JSON.stringify({ name: 'Łukasz Żak', email: 'l@z.pl', phone: '600', address: 'Polna 1, 30-001 Kraków', notes: 'Podłoże: Kostka brukowa', brand: 'staleuro' }), 'utf8').toString('base64');
  prefill.setOfferPrefillFromParam(raw);
  const customer = prefill.offerInitialCustomer(empty);
  assert.equal(customer.name, 'Łukasz Żak');
  assert.equal(customer.address, 'Polna 1, 30-001 Kraków');
  assert.equal(customer.validDays, 14);
  assert.ok(prefill.hasOfferPrefill());
  prefill.setOfferPrefillFromParam('nie-base64!!');
  assert.equal(prefill.hasOfferPrefill(), false);
});

test('nie obiecujemy fundamentu: komunikat w formularzu, kalkulatorze, PDF i mailu', () => {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  for (const file of ['src/lib/quoteSummary.ts', 'src/components/GarageExtras.tsx', 'src/lib/offerPdf.ts', 'wordpress/staleuro-konfigurator-plus/includes/quotes.php']) {
    assert.doesNotMatch(read(file), /proszę o wycenę fundamentu/, file);
  }
  assert.match(read('src/components/GarageExtras.tsx'), /FOUNDATION_NOTICE\} \{FOUNDATION_CALCULATOR_NOTICE/);
  assert.match(read('src/lib/offerPdf.ts'), /\$\{FOUNDATION_NOTICE\}/);
  assert.match(read('wordpress/staleuro-konfigurator-plus/includes/quotes.php'), /nie wykonujemy podłoża ani fundamentów/);
});
