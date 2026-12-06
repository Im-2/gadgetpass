import test from 'node:test';
import assert from 'node:assert/strict';
import { findPersonal, flagFields, flagSignature } from './personal.ts';

test('phone numbers: 7 or more digits, with or without separators', () => {
  for (const s of ['call 08012345678', '+234 801 234 5678', '0801-234-5678', '(020) 7946 0958', '1234567', 'ring 555.123.4567 after 5']) {
    assert.equal(findPersonal(s).some((h) => h.kind === 'phone'), true, s);
  }
});
test('ordinary text is not flagged', () => {
  for (const s of ['Battery at 82 percent. Screen protector fitted.', 'iPhone 15 Pro 256 GB', 'Corner Phones', 'Test repairer 1 (mock)', 'serial 123456', 'bought 2024, 12 months', '']) {
    assert.deepEqual(findPersonal(s), [], s);
  }
});
test('email addresses', () => {
  const h = findPersonal('write to Ada <ada.o@example.co.uk> please');
  assert.equal(h.length, 1); assert.equal(h[0]!.kind, 'email'); assert.equal(h[0]!.text, 'ada.o@example.co.uk');
});
test('an email with digits is reported once, as an email', () => {
  assert.deepEqual(findPersonal('me@example.com 12345678').map((h) => h.kind), ['email', 'phone']);
  assert.deepEqual(findPersonal('user12345678@example.com').map((h) => h.kind), ['email']);
});
test('flags and signature follow the text', () => {
  const a = flagFields([{ id: 'n', label: 'Notes', value: 'call 08012345678' }, { id: 's', label: 'Shop', value: 'Corner Phones' }]);
  assert.equal(a.length, 1);
  const b = flagFields([{ id: 'n', label: 'Notes', value: 'call 08012345679' }]);
  assert.notEqual(flagSignature(a), flagSignature(b));
  assert.equal(flagSignature(flagFields([{ id: 'n', label: 'Notes', value: 'fine' }])), '');
});
