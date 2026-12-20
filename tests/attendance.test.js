import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Decision, apply, decide, sessionStatus, toTimestamp } from '../app/js/attendance.js';
import { H, at } from './helpers.js';

const policy = { cooldownMs: 15000, maxShiftMs: null };
const alex = { name: 'Alex Morgan', badgeId: '001284' };
const jordan = { name: 'Jordan Lee', badgeId: '002156' };

function scan(sessions, who, nowMs, p = policy) {
  const d = decide(sessions, who, nowMs, p);
  if (d.kind === Decision.CHECK_IN || d.kind === Decision.CHECK_OUT) return { d, ...apply(sessions, who, d, nowMs) };
  return { d, sessions };
}

test('a previously unseen badge is accepted and checked in', () => {
  const { d, sessions } = scan([], alex, at('2026-12-19T13:00:24Z'));
  assert.equal(d.kind, Decision.CHECK_IN);
  assert.deepEqual(sessions, [{ name: 'Alex Morgan', badgeId: '001284', checkIn: '2026-12-19T13:00:24.000Z', checkOut: null }]);
});

test('check-in, check-out, then a new session; completed sessions are untouched', () => {
  let s = scan([], alex, at('2026-12-19T13:00:00Z')).sessions;
  const second = scan(s, alex, at('2026-12-19T21:00:38Z'));
  assert.equal(second.d.kind, Decision.CHECK_OUT);
  s = second.sessions;
  assert.equal(s[0].checkOut, '2026-12-19T21:00:38.000Z');
  const completed = structuredClone(s[0]);

  const third = scan(s, alex, at('2026-12-20T13:00:00Z'));
  assert.equal(third.d.kind, Decision.CHECK_IN);
  const fourth = scan(third.sessions, alex, at('2026-12-20T21:00:00Z'));
  assert.equal(fourth.d.kind, Decision.CHECK_OUT);
  assert.equal(fourth.sessions.length, 2);
  assert.deepEqual(fourth.sessions[0], completed);
});

test('employees are tracked independently', () => {
  let s = scan([], alex, at('2026-12-19T13:00:00Z')).sessions;
  s = scan(s, jordan, at('2026-12-19T13:05:00Z')).sessions;
  const r = scan(s, alex, at('2026-12-19T21:00:00Z'));
  assert.equal(r.d.kind, Decision.CHECK_OUT);
  assert.equal(r.sessions[1].checkOut, null, 'Jordan is still open');
  assert.equal(scan(r.sessions, jordan, at('2026-12-19T22:00:00Z')).d.kind, Decision.CHECK_OUT);
});

test('overnight sessions close normally across midnight (no date reset)', () => {
  let s = scan([], alex, at('2026-12-19T22:45:10Z')).sessions;
  const r = scan(s, alex, at('2026-12-20T07:15:42Z'));
  assert.equal(r.d.kind, Decision.CHECK_OUT);
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0].checkOut, '2026-12-20T07:15:42.000Z');
});

test('with maximum shift disabled, even a very long open session is closed by the next scan', () => {
  const s = scan([], alex, at('2026-12-19T08:00:00Z')).sessions;
  assert.equal(decide(s, alex, at('2026-12-21T08:00:00Z'), policy).kind, Decision.CHECK_OUT);
});

test('missed check-out: past the maximum shift, a new session starts and the old one stays open', () => {
  const p = { cooldownMs: 15000, maxShiftMs: 14 * H };
  const s = scan([], alex, at('2026-12-19T08:00:00Z'), p).sessions;
  const r = scan(s, alex, at('2026-12-20T08:30:00Z'), p);
  assert.equal(r.d.kind, Decision.CHECK_IN);
  assert.equal(r.d.supersedes, 0);
  assert.equal(r.sessions.length, 2);
  assert.equal(r.sessions[0].checkOut, null, 'no check-out invented');
  assert.equal(r.sessions[0].checkIn, '2026-12-19T08:00:00.000Z', 'original preserved');
  assert.deepEqual(sessionStatus(r.sessions, at('2026-12-20T09:00:00Z'), p.maxShiftMs), ['missing', 'open']);
  // Within the limit, a scan still checks out.
  assert.equal(decide(s, alex, at('2026-12-19T21:59:00Z'), p).kind, Decision.CHECK_OUT);
});

test('repeat scans within the cooldown are duplicates and change nothing', () => {
  const s = scan([], alex, at('2026-12-19T13:00:00Z')).sessions;
  const d = decide(s, alex, at('2026-12-19T13:00:09Z'), policy);
  assert.equal(d.kind, Decision.DUPLICATE);
  assert.equal(d.action, Decision.CHECK_IN);
  const out = scan(s, alex, at('2026-12-19T13:00:20Z')).sessions;
  const d2 = decide(out, alex, at('2026-12-19T13:00:25Z'), policy);
  assert.equal(d2.kind, Decision.DUPLICATE);
  assert.equal(d2.action, Decision.CHECK_OUT);
});

test('a known badge ID with a materially different name is refused', () => {
  const s = scan([], alex, at('2026-12-19T13:00:00Z')).sessions;
  assert.equal(decide(s, { name: 'Taylor Brooks', badgeId: '001284' }, at('2026-12-19T15:00:00Z'), policy).kind, Decision.NAME_MISMATCH);
  assert.equal(decide(s, { name: 'Alex Moran', badgeId: '001284' }, at('2026-12-19T15:00:00Z'), policy).kind, Decision.NAME_MISMATCH);
  // Case, spacing and punctuation differences are not material.
  assert.equal(decide(s, { name: 'ALEX  MORGAN', badgeId: '001284' }, at('2026-12-19T15:00:00Z'), policy).kind, Decision.CHECK_OUT);
});

test('leading zeros are significant: 001284 and 1284 are different badges', () => {
  const s = scan([], alex, at('2026-12-19T13:00:00Z')).sessions;
  const d = decide(s, { name: 'Alex Morgan', badgeId: '1284' }, at('2026-12-19T15:00:00Z'), policy);
  assert.equal(d.kind, Decision.CHECK_IN);
  assert.equal(typeof s[0].badgeId, 'string');
  assert.equal(s[0].badgeId, '001284');
});

test('a clock earlier than stored history is refused', () => {
  const s = scan([], alex, at('2026-12-19T13:00:00Z')).sessions;
  assert.equal(decide(s, alex, at('2026-12-19T12:00:00Z'), policy).kind, Decision.CLOCK_ERROR);
});

test('timestamps are UTC ISO 8601 with whole seconds', () => {
  assert.equal(toTimestamp(at('2026-12-19T13:00:24.987Z')), '2026-12-19T13:00:24.000Z');
});
