import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLISTS, BadTerms, decodeTerms, encodeTerms, parseCanonical, canonicalize, termsHash, depositUnits, formatUsdc, faultsAtSale, type Terms } from './terms.ts';

const A = (n: number) => '0x' + n.toString(16).padStart(40, '0');
const base: Terms = {
  chainId: 196, contract: A(9), shopWallet: A(1), shopName: 'Corner Phones', type: 'laptop', brand: 'Acme', model: 'Book 14', storage: '512 GB', serialLast4: '9X21',
  priceAmount: '600', priceCurrency: 'USD', items: CHECKLISTS.laptop.map(() => 'good'), faults: [], notes: 'ok', photos: [], warrantyDays: 90, depositUsdc: '50.5',
  responseDays: 3, repairDays: 7, primaryRepairer: A(3), backupRepairer: A(4), primaryLabel: '', backupLabel: '', processor: A(5), circuitId: 26,
};

test('round trip through the link encoding keeps the same fingerprint', async () => {
  const enc = await encodeTerms(base);
  const back = await decodeTerms(enc);
  assert.equal(termsHash(back), termsHash(base));
});
test('any change to the terms changes the fingerprint', () => {
  const h = termsHash(base);
  for (const t of [{ ...base, warrantyDays: 91 }, { ...base, notes: 'ok.' }, { ...base, items: base.items.map((_, i) => (i === 0 ? 'faulty' : 'good')) as Terms['items'] }, { ...base, depositUsdc: '50.6' }]) assert.notEqual(termsHash(t as Terms), h);
});
test('text is normalised before hashing (spacing)', () => {
  assert.equal(termsHash({ ...base, notes: '  ok  ' }), termsHash(base));
});
test('damaged or hostile links are rejected', async () => {
  for (const bad of ['', '***', 'AAAA', 'x'.repeat(9000)]) await assert.rejects(() => decodeTerms(bad), BadTerms);
  assert.throws(() => parseCanonical('[1,2,3]'), BadTerms);
  assert.throws(() => parseCanonical(canonicalize(base).replace('"laptop"', '"toaster"')), BadTerms);
  assert.throws(() => parseCanonical(canonicalize(base).replace(/"g+"/, '"gg"')), BadTerms);
});
test('the link stays small enough for a QR code', async () => {
  const big: Terms = { ...base, notes: 'x'.repeat(300), faults: ['Scratch on the lid', 'Dent on the corner'], shopName: 'Corner Phones and Laptops' };
  const enc = await encodeTerms(big);
  assert.ok(enc.length < 1000, 'compressed terms are ' + enc.length + ' characters');
});
test('deposit units and faults list', () => {
  assert.equal(depositUnits('50.5'), 50_500_000n);
  assert.equal(formatUsdc(50_500_000n), '50.5');
  assert.deepEqual(faultsAtSale({ ...base, items: base.items.map((_, i) => (i === 1 ? 'faulty' : 'good')) as Terms['items'], faults: ['Dent'] }), ['Body and frame: faulty at sale', 'Dent']);
});
