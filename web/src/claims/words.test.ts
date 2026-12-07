import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ClaimState, claimStatus, canReport, findingByte, reasonLabel, reasonPlain, REASON_PLAIN, FAULT_NAMES, GRACE, type ClaimLike, type PassLike } from './words.ts';

const day = 86400;
const pass: PassLike = { responsePeriod: 3 * day, repairPeriod: 7 * day, startedAt: 1000, coverageEnd: 1000 + 91 * day, deposit: 50_000_000n, warrantyDays: 90 };
const claim = (o: Partial<ClaimLike>): ClaimLike => ({ no: 1, state: ClaimState.Filed, eligible: true, daysAtFiling: 5, claimedFault: 0, findingFault: 0, reasonCode: 0, assessor: '0x0', filedAt: 5000, findingAt: 0, repairDeadline: 0, ...o });

test('the reason-codes copy equals the circuit file and every code has a sentence', () => {
  const src = JSON.parse(fs.readFileSync(new URL('../../../circuit/reason-codes-v2.json', import.meta.url), 'utf8'));
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL('./reason-codes-v2.json', import.meta.url), 'utf8')), src);
  for (const code of Object.values(src.codes) as number[]) { assert.ok(reasonLabel(code)); assert.ok(REASON_PLAIN[code], 'sentence for ' + code); }
  assert.equal(reasonLabel(3), 'Liquid damage');
  assert.equal(FAULT_NAMES.length, 8);
});
test('finding byte matches the contract layout', () => {
  assert.equal(findingByte({ faultType: 0, liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false, faultListedAtSale: false }), 0);
  assert.equal(findingByte({ faultType: 5, liquidDamage: true, newPhysicalDamage: false, openedElsewhere: true, faultListedAtSale: true }), 5 | 8 | 32 | 64);
});
test('filed claim: first window, second window, then no response', () => {
  const c = claim({});
  const a = claimStatus(c, pass, 5000 + day); assert.deepEqual(a.actions, ['inspect']); assert.equal(a.until, 5000 + 3 * day);
  const b = claimStatus(c, pass, 5000 + 4 * day); assert.deepEqual(b.actions, ['inspect']); assert.equal(b.until, 5000 + 6 * day);
  const d = claimStatus(c, pass, 5000 + 6 * day + 1); assert.deepEqual(d.actions, ['noResponse']); assert.match(d.detail, /owner is paid/);
});
test('covered claim: repair window then payout', () => {
  const c = claim({ state: ClaimState.Covered, repairDeadline: 9000 });
  assert.deepEqual(claimStatus(c, pass, 8999).actions, ['confirmRepair']);
  assert.deepEqual(claimStatus(c, pass, 9001).actions, ['payout']);
  assert.match(claimStatus(c, pass, 9001).detail, /50 USDC/);
});
test('closed claims never leave a deposit unexplained', () => {
  for (const state of [ClaimState.NotCovered, ClaimState.Repaired]) {
    const s = claimStatus(claim({ state, reasonCode: 3 }), pass, 6000);
    assert.deepEqual(s.actions, []); assert.match(s.detail, /deposit/i); assert.match(s.detail, /UTC/);
  }
  assert.match(claimStatus(claim({ state: ClaimState.PaidOut }), pass, 6000).detail, /paid to the owner/);
  const none = claimStatus(claim({ state: ClaimState.Unassessed }), pass, 6000);
  assert.deepEqual(none.actions, []); assert.match(none.detail, /50 USDC was paid to the owner/); assert.match(none.detail, /pass are closed/);
  assert.ok(pass.coverageEnd + GRACE > pass.coverageEnd);
});
test('report a fault only while running', () => {
  assert.equal(canReport('active', 2000, pass).ok, true);
  assert.equal(canReport('other', 2000, pass).ok, false);
  assert.equal(canReport('active', pass.coverageEnd, pass).ok, false);
  assert.ok(reasonPlain(4).includes('contract'));
});
