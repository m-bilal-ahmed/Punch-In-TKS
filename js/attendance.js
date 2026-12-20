/**
 * Attendance rules. Pure functions over an append-only list of sessions.
 *
 * A session is exactly:
 *   { name: string, badgeId: string, checkIn: ISO-8601 UTC, checkOut: ISO-8601 UTC | null }
 *
 * Rules
 *  - No open session for a badge  → new session with a check-in timestamp.
 *  - Open session for a badge     → that session receives its check-out timestamp.
 *  - Completed sessions are never modified.
 *  - Sessions are keyed only by badge ID and are independent of calendar dates,
 *    so a shift that crosses midnight closes normally.
 *  - Optional maximum shift: an open session older than the limit is left open
 *    (it is reported as "no check-out recorded") and a new session starts.
 *    A check-out time is never invented, estimated or backdated.
 */

import { nameKey } from './validation.js';

export const Decision = Object.freeze({
  CHECK_IN: 'check-in',
  CHECK_OUT: 'check-out',
  DUPLICATE: 'duplicate',
  NAME_MISMATCH: 'name-mismatch',
  CLOCK_ERROR: 'clock-error',
});

/** Whole-second UTC ISO timestamp. Seconds are the recorded precision. */
export function toTimestamp(ms) {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString();
}

function lastIndexForBadge(sessions, badgeId) {
  for (let i = sessions.length - 1; i >= 0; i--) {
    if (sessions[i].badgeId === badgeId) return i;
  }
  return -1;
}

/**
 * Decide what a valid scan means, without changing anything.
 *
 * @param {Array} sessions
 * @param {{ name: string, badgeId: string }} scan  already validated
 * @param {number} nowMs
 * @param {{ cooldownMs: number, maxShiftMs: number|null }} policy
 */
export function decide(sessions, scan, nowMs, policy) {
  const index = lastIndexForBadge(sessions, scan.badgeId);
  if (index === -1) return { kind: Decision.CHECK_IN, index: -1 };

  const latest = sessions[index];

  if (nameKey(latest.name) !== nameKey(scan.name)) {
    return { kind: Decision.NAME_MISMATCH, index };
  }

  const lastEventMs = Date.parse(latest.checkOut ?? latest.checkIn);
  const elapsed = nowMs - lastEventMs;

  // The terminal clock is earlier than a stored event: refuse rather than record nonsense.
  if (elapsed < -1000) return { kind: Decision.CLOCK_ERROR, index };

  if (elapsed < policy.cooldownMs) {
    return {
      kind: Decision.DUPLICATE,
      index,
      action: latest.checkOut ? Decision.CHECK_OUT : Decision.CHECK_IN,
    };
  }

  if (latest.checkOut === null) {
    const openFor = nowMs - Date.parse(latest.checkIn);
    if (policy.maxShiftMs != null && openFor > policy.maxShiftMs) {
      return { kind: Decision.CHECK_IN, index: -1, supersedes: index };
    }
    return { kind: Decision.CHECK_OUT, index };
  }

  return { kind: Decision.CHECK_IN, index: -1 };
}

/**
 * Apply a check-in or check-out decision, returning a new array.
 * Existing session objects are copied, never mutated in place.
 */
export function apply(sessions, scan, decision, nowMs) {
  const at = toTimestamp(nowMs);
  if (decision.kind === Decision.CHECK_IN) {
    const session = { name: scan.name, badgeId: scan.badgeId, checkIn: at, checkOut: null };
    return { sessions: [...sessions, session], session };
  }
  if (decision.kind === Decision.CHECK_OUT) {
    const current = sessions[decision.index];
    if (!current || current.checkOut !== null) throw new Error('No open session to complete');
    const session = { ...current, checkOut: at };
    const next = sessions.slice();
    next[decision.index] = session;
    return { sessions: next, session };
  }
  throw new Error(`Decision "${decision.kind}" does not change attendance`);
}

/**
 * Display-only status of each session. Nothing here is stored or exported.
 *   'complete' – has a check-out
 *   'open'     – awaiting check-out
 *   'missing'  – no check-out was recorded (superseded by a later session,
 *                or older than the configured maximum shift)
 */
export function sessionStatus(sessions, nowMs, maxShiftMs) {
  const laterSeen = new Set();
  const status = new Array(sessions.length);
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i];
    if (s.checkOut) status[i] = 'complete';
    else if (laterSeen.has(s.badgeId)) status[i] = 'missing';
    else if (maxShiftMs != null && nowMs - Date.parse(s.checkIn) > maxShiftMs) status[i] = 'missing';
    else status[i] = 'open';
    laterSeen.add(s.badgeId);
  }
  return status;
}

/** Structural check used when loading stored data. */
export function isSession(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.name === 'string' &&
    typeof value.badgeId === 'string' &&
    typeof value.checkIn === 'string' &&
    !Number.isNaN(Date.parse(value.checkIn)) &&
    (value.checkOut === null ||
      (typeof value.checkOut === 'string' && !Number.isNaN(Date.parse(value.checkOut))))
  );
}
