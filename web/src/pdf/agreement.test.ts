import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderAgreement } from './render.ts';
import { buildAgreement, strings, pdfStrings, verifyAgreement, type AgreementData, type ChainReader } from './agreement.ts';
import { termsHash, type Terms } from '../terms/terms.ts';
import { ClaimState, type ClaimLike } from '../claims/words.ts';

const A = (n: number) => '0x' + n.toString(16).padStart(40, '0');
const terms: Terms = {
  chainId: 196, contract: A(0xc0ffee), shopWallet: A(1), shopName: 'Corner Phones', type: 'phone', brand: 'Acme', model: 'P1 Pro', storage: '256 GB',
  serialLast4: '4821', priceAmount: '450', priceCurrency: 'USD', items: ['good', 'good', 'faulty', 'good', 'good', 'good', 'good', 'good', 'na', 'good', 'good'],
  faults: ['Small scratch on the back'], notes: 'Battery at 82 percent. Screen protector fitted.', photos: [],
  warrantyDays: 90, depositUsdc: '50', responseDays: 3, repairDays: 7, primaryRepairer: A(3), backupRepairer: A(4), primaryLabel: 'Fix-It Ltd', backupLabel: '',
  processor: A(0x7335), circuitId: 26,
};
const fp = termsHash(terms);
const data: AgreementData = {
  passId: 7, terms, fingerprint: fp, chainId: 196, contract: terms.contract, processor: terms.processor, circuitId: 26, shop: terms.shopWallet, buyer: A(2),
  startedAt: 1_800_000_000, coverageEnd: 1_800_000_000 + 91 * 86400, agreedAt: 1_800_000_000, txHash: ('0x' + 'ab'.repeat(32)) as `0x${string}`, verifyUrl: `http://localhost/verify?pass=7&fp=${fp}`,
};
const TX2 = ('0x' + 'cd'.repeat(32)) as `0x${string}`;
const CLAIMS: ClaimLike[] = [
  { no: 1, state: ClaimState.NotCovered, eligible: true, daysAtFiling: 5, claimedFault: 0, findingFault: 0, reasonCode: 3, assessor: A(3), filedAt: 1_800_000_000 + 5 * 86400, findingAt: 1_800_000_000 + 6 * 86400, repairDeadline: 0 },
  { no: 2, state: ClaimState.Repaired, eligible: true, daysAtFiling: 12, claimedFault: 1, findingFault: 1, reasonCode: 0, assessor: A(3), filedAt: 1_800_000_000 + 12 * 86400, findingAt: 1_800_000_000 + 13 * 86400, repairDeadline: 1_800_000_000 + 20 * 86400 },
  { no: 3, state: ClaimState.Filed, eligible: true, daysAtFiling: 40, claimedFault: 2, findingFault: 0, reasonCode: 0, assessor: A(0), filedAt: 1_800_000_000 + 40 * 86400, findingAt: 0, repairDeadline: 0 },
];
const chain: ChainReader = {
  chainId: 196, contract: terms.contract,
  getPass: async () => ({ shop: terms.shopWallet, owner: A(2), conditionHash: fp, deposit: 50_000_000n, startedAt: data.startedAt, warrantyDays: 90, primaryRepairer: A(3), backupRepairer: A(4), processor: terms.processor, circuitId: 26, responsePeriod: 3 * 86400, repairPeriod: 7 * 86400, coverageEnd: data.coverageEnd }),
  getAcceptance: async (tx) => (tx === data.txHash ? { passId: 7, owner: A(2), timestamp: data.agreedAt } : null),
  getTransfer: async (tx) => (tx === TX2 ? { passId: 7, from: A(2), to: A(5), timestamp: 1_800_000_000 + 20 * 86400 } : null),
  getClaims: async () => CLAIMS,
  verifyUrl: (id, f) => `http://localhost/verify?pass=${id}&fp=${f}`,
};

const makeBytes = async () => new Uint8Array(await (await renderAgreement(data)).arrayBuffer());
const swap = (b: Uint8Array, from: string, to: string) => { const s = new TextDecoder('latin1').decode(b); assert.ok(s.includes(from), 'test text present: ' + from); assert.equal(from.length, to.length); return Uint8Array.from(Buffer.from(s.replace(from, to), 'latin1')); };

test('the PDF text equals the regenerated text', async () => {
  const b = await makeBytes();
  assert.deepEqual(pdfStrings(b), strings(buildAgreement(data)));
});
test('an untouched PDF verifies', async () => {
  const v = await verifyAgreement(await makeBytes(), chain);
  assert.ok(v.ok, JSON.stringify(v.checks));
});
test('changing the deposit in the text fails', async () => {
  const v = await verifyAgreement(swap(await makeBytes(), '(50 USDC)', '(90 USDC)'), chain);
  assert.equal(v.ok, false);
});
test('changing the buyer wallet in the text fails', async () => {
  const v = await verifyAgreement(swap(await makeBytes(), A(2), A(9)), chain);
  assert.equal(v.ok, false);
});
test('changing the condition in the text fails', async () => {
  const v = await verifyAgreement(swap(await makeBytes(), '(Faulty)', '(Good  )'), chain);
  assert.equal(v.ok, false);
});
test('changing the embedded terms fails against the chain fingerprint', async () => {
  const b = await makeBytes();
  const s = new TextDecoder('latin1').decode(b);
  const i = s.indexOf('terms=') + 8;
  const t = s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
  const v = await verifyAgreement(Uint8Array.from(Buffer.from(t, 'latin1')), chain);
  assert.equal(v.ok, false);
});
test('a different pass number or transaction fails', async () => {
  const b = await makeBytes();
  const s = new TextDecoder('latin1').decode(b).replace('gp1;pass=7;', 'gp1;pass=8;');
  const v = await verifyAgreement(Uint8Array.from(Buffer.from(s, 'latin1')), { ...chain, getPass: async () => { throw new Error('none'); } });
  assert.equal(v.ok, false);
  const s2 = new TextDecoder('latin1').decode(b).replace('tx=0xabab', 'tx=0xabac');
  assert.equal((await verifyAgreement(Uint8Array.from(Buffer.from(s2, 'latin1')), chain)).ok, false);
});
test('a file that is not an agreement fails', async () => {
  assert.equal((await verifyAgreement(new TextEncoder().encode('%PDF-1.3 hello'), chain)).ok, false);
});

const resaleData: AgreementData = { ...data, buyer: A(5), agreedAt: 1_800_000_000 + 20 * 86400, txHash: TX2, resale: { from: A(2), history: CLAIMS.filter((c) => c.filedAt <= 1_800_000_000 + 20 * 86400) } };
const resaleBytes = async () => new Uint8Array(await (await renderAgreement(resaleData)).arrayBuffer());

test('a new owner gets their own copy, with the history, and it verifies', async () => {
  const b = await resaleBytes();
  const text = pdfStrings(b).join('\n');
  assert.match(text, /passed on to a new owner/);
  assert.match(text, /Claim 1: reported Screen. Ruling: Not covered \(Liquid damage\)/);
  assert.match(text, /Claim 2: reported Battery. Ruling: Covered. Repaired/);
  assert.doesNotMatch(text, /Claim 3/, 'a claim filed after the hand-over is not in the history');
  const v = await verifyAgreement(b, chain);
  assert.ok(v.ok, JSON.stringify(v.checks));
});
test('the first buyer\'s copy is unaffected by the later hand-over', async () => {
  const v = await verifyAgreement(await makeBytes(), chain);
  assert.ok(v.ok, JSON.stringify(v.checks));
  assert.doesNotMatch(pdfStrings(await makeBytes()).join('\n'), /passed on/);
});
test('changing the history in a new owner\'s copy fails', async () => {
  const v = await verifyAgreement(swap(await resaleBytes(), 'Ruling: Not covered', 'Ruling: Covered    '), chain);
  assert.equal(v.ok, false);
});
test('a hand-over of a different pass fails', async () => {
  const bad: ChainReader = { ...chain, getTransfer: async () => ({ passId: 9, from: A(2), to: A(5), timestamp: 0 }) };
  assert.equal((await verifyAgreement(await resaleBytes(), bad)).ok, false);
});
