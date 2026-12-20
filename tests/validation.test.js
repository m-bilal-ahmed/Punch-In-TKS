import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Reason, compileIdPattern, nameKey, validateScan } from '../app/js/validation.js';
import { RULES } from './helpers.js';

const ok = (extra = {}) => ({ name: 'Alex Morgan', badgeId: '001284', ...extra });

test('accepts a complete, well-formed scan and keeps the ID as a string', () => {
  assert.deepEqual(validateScan(ok(), RULES), { ok: true, name: 'Alex Morgan', badgeId: '001284' });
});

test('requires both name and badge ID', () => {
  assert.equal(validateScan(ok({ name: '' }), RULES).reason, Reason.INCOMPLETE);
  assert.equal(validateScan(ok({ badgeId: '   ' }), RULES).reason, Reason.INCOMPLETE);
  assert.equal(validateScan({}, RULES).reason, Reason.INCOMPLETE);
});

test('rejects numeric (non-string) badge IDs rather than converting them', () => {
  assert.equal(validateScan(ok({ badgeId: 1284 }), RULES).reason, Reason.INCOMPLETE);
});

test('rejects IDs outside the configured format, without correcting them', () => {
  assert.equal(validateScan(ok({ badgeId: '0O1284' }), RULES).reason, Reason.INVALID_ID);
  assert.equal(validateScan(ok({ badgeId: '01284' }), RULES).reason, Reason.INVALID_ID);
  assert.equal(validateScan(ok({ badgeId: '0012845' }), RULES).reason, Reason.INVALID_ID);
});

test('rejects names with digits, symbols or formula characters', () => {
  for (const name of ['Alex M0rgan', '=HYPERLINK("x")', '+Alex', '@Alex', 'Alex <b>', 'A']) {
    assert.equal(validateScan(ok({ name }), RULES).ok, false, name);
  }
});

test('accepts names in other scripts and with apostrophes, hyphens and accents', () => {
  for (const name of ['Mateo Álvarez-Ruiz', "Siobhán O'Neill", 'J. R. Okafor', '李 小龙', 'Zoë Hoffmann']) {
    assert.equal(validateScan(ok({ name }), RULES).ok, true, name);
  }
});

test('tidies whitespace only — case and characters are never changed', () => {
  assert.equal(validateScan(ok({ name: '  alex   MORGAN ' }), RULES).name, 'alex MORGAN');
});

test('enforces OCR confidence and multi-frame agreement when provided or required', () => {
  assert.equal(validateScan(ok({ confidence: 0.5 }), RULES).reason, Reason.LOW_CONFIDENCE);
  assert.equal(validateScan(ok(), { ...RULES, requireConfidence: true }).reason, Reason.LOW_CONFIDENCE);
  assert.equal(validateScan(ok({ confidence: 0.9, agreeingFrames: 1 }), RULES).reason, Reason.INCONSISTENT);
  assert.equal(validateScan(ok({ confidence: 0.9 }), { ...RULES, requireFrames: true }).reason, Reason.INCONSISTENT);
  assert.equal(validateScan(ok({ confidence: 0.9, agreeingFrames: 3 }), { ...RULES, requireFrames: true }).ok, true);
});

test('the configured pattern is always anchored', () => {
  const re = compileIdPattern('\\d{6}');
  assert.equal(re.test('001284'), true);
  assert.equal(re.test('x001284'), false);
  assert.throws(() => compileIdPattern('('));
});

test('name comparison ignores case, spacing and punctuation only', () => {
  assert.equal(nameKey('Mary-Jane  O’Neil'), nameKey("mary jane o'neil"));
  assert.notEqual(nameKey('Alex Morgan'), nameKey('Alex Moran'));
});
