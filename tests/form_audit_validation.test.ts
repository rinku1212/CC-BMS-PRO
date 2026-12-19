import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampIntRange,
  filterRecordsByCustomer,
  hasSnapshotChanged,
  reconcileLinkedChildId,
  sanitizeAreaCodeInput,
  validateEmailOptional,
  validatePhoneOptional,
  validatePhoneRequired,
} from '../src/lib/formValidation';

test('validatePhoneOptional accepts empty strings, valid BD mobiles, +8801 prefixes, and landlines', () => {
  assert.equal(validatePhoneOptional(''), null);
  assert.equal(validatePhoneOptional('   '), null);
  assert.equal(validatePhoneOptional('01712345678'), null);
  assert.equal(validatePhoneOptional('+880 1812-345678'), null);
  assert.equal(validatePhoneOptional('8801912345678'), null);
  assert.equal(validatePhoneOptional('031-654321'), null);
  assert.equal(validatePhoneOptional('+44 20 7946 0958'), null);
});

test('validatePhoneOptional rejects malformed BD mobiles, short/long digits, and alphabetic inputs', () => {
  assert.match(validatePhoneOptional('12345', 'Mobile') || '', /6 and 15 digits/);
  assert.match(validatePhoneOptional('017123456789012345', 'Mobile') || '', /6 and 15 digits/);
  assert.match(validatePhoneOptional('017123abc90', 'Mobile') || '', /cannot contain letters/);
  assert.match(validatePhoneOptional('0171234567', 'Mobile') || '', /valid 11-digit Bangladesh mobile/);
  assert.match(validatePhoneOptional('01212345678', 'Mobile') || '', /valid 11-digit Bangladesh mobile/);
});

test('validatePhoneRequired requires non-empty phone numbers', () => {
  assert.equal(validatePhoneRequired('', 'Primary Mobile'), 'Primary Mobile is required.');
  assert.equal(validatePhoneRequired('01711223344', 'Primary Mobile'), null);
});

test('validateEmailOptional validates optional emails cleanly', () => {
  assert.equal(validateEmailOptional(''), null);
  assert.equal(validateEmailOptional('help@colourcat.com'), null);
  assert.match(validateEmailOptional('not-an-email', 'Reply-To') || '', /valid email address/);
  assert.match(validateEmailOptional('user@invalid', 'Reply-To') || '', /valid email address/);
});

test('sanitizeAreaCodeInput lowercases, strips symbols, and caps at 6 chars', () => {
  assert.equal(sanitizeAreaCodeInput(' Khu-01/A '), 'khu01a');
  assert.equal(sanitizeAreaCodeInput('DHA123456'), 'dha123');
});

test('filterRecordsByCustomer scopes linked child records cleanly', () => {
  const rows = [
    {id: 'p1', customer_id: 'c1'},
    {id: 'p2', customer_id: 'c2'},
    {id: 'p3', customer_id: null},
  ];
  assert.deepEqual(filterRecordsByCustomer(rows, null), rows);
  assert.deepEqual(filterRecordsByCustomer(rows, 'c1'), [{id: 'p1', customer_id: 'c1'}]);
});

test('reconcileLinkedChildId keeps compatible ID and clears incompatible customer links', () => {
  const projects = [
    {id: 'p1', customer_id: 'c1'},
    {id: 'p2', customer_id: 'c2'},
  ];
  assert.equal(reconcileLinkedChildId('p1', projects, 'c1'), 'p1');
  assert.equal(reconcileLinkedChildId('p1', projects, 'c2'), null);
  assert.equal(reconcileLinkedChildId('p1', projects, null), 'p1');
  assert.equal(reconcileLinkedChildId('missing', projects, 'c1'), null);
});

test('clampIntRange clamps within min/max bounds and falls back on invalid inputs', () => {
  assert.equal(clampIntRange('70', 20, 140, 70), 70);
  assert.equal(clampIntRange('5', 20, 140, 70), 20);
  assert.equal(clampIntRange('999', 20, 140, 70), 140);
  assert.equal(clampIntRange('abc', 20, 140, 70), 70);
});

test('hasSnapshotChanged detects object edits deterministically', () => {
  assert.equal(hasSnapshotChanged({a: 1, b: 'x'}, {a: 1, b: 'x'}), false);
  assert.equal(hasSnapshotChanged({a: 1, b: 'x'}, {a: 1, b: 'y'}), true);
});
