/**
 * End-to-end kiosk behaviour through the controller, with a real store over
 * in-memory storage, a controllable clock and manual timers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KioskController, View } from '../app/js/kiosk-controller.js';
import { LocalStorageSessionStore } from '../app/js/storage.js';
import { H, MemoryStorage, RULES, at, fakeTimers } from './helpers.js';

function setup({ reportsRemoval = true, maxShiftMs = null, backend = new MemoryStorage(), online = true } = {}) {
  const clock = { t: at('2026-12-19T13:00:00Z') };
  const timers = fakeTimers();
  const views = [];
  const store = new LocalStorageSessionStore({ key: 'k', storage: backend });
  const c = new KioskController({
    store,
    now: () => clock.t,
    rules: RULES,
    policy: { cooldownMs: 15000, maxShiftMs },
    timing: { confirmationMs: 3000, errorMs: 4500 },
    capabilities: { reportsRemoval },
    render: (view, data) => views.push({ view, data }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  c.probeStorage();
  if (online) c.handle({ type: 'status', online: true });
  const last = () => views.at(-1);
  const present = (badge) => {
    c.handle({ type: 'presence' });
    c.handle({ type: 'reading' });
    const r = c.handle({ type: 'result', ...badge });
    c.handle({ type: 'removed' });
    return r;
  };
  return { c, clock, timers, views, last, store, backend, present };
}

const alex = { name: 'Alex Morgan', badgeId: '001284' };
const jordan = { name: 'Jordan Lee', badgeId: '002156' };

test('ready → detected → reading → checked in → ready (after ~3 s)', () => {
  const k = setup();
  assert.equal(k.last().view, View.READY);
  k.c.handle({ type: 'presence' });
  assert.equal(k.last().view, View.DETECTED);
  k.c.handle({ type: 'reading' });
  assert.equal(k.last().view, View.READING);
  k.c.handle({ type: 'result', ...alex });
  const shown = k.last();
  assert.equal(shown.view, View.CHECKED_IN);
  assert.equal(shown.data.name, 'Alex Morgan');
  assert.equal(shown.data.badgeId, '001284');
  assert.equal(shown.data.at, '2026-12-19T13:00:00.000Z');
  assert.equal(shown.data.durationMs, 3000);
  k.timers.flush();
  assert.equal(k.last().view, View.READY);
});

test('confirmation is shown only after the record is saved and verified', () => {
  const k = setup();
  k.present(alex);
  assert.equal(k.store.load().length, 1);
  assert.equal(k.last().view, View.CHECKED_IN);
});

test('second presentation checks out; multiple employees are independent', () => {
  const k = setup();
  k.present(alex);
  k.clock.t += 60000;
  k.present(jordan);
  k.clock.t += 8 * H;
  assert.equal(k.present(alex), 'check-out');
  assert.equal(k.last().view, View.CHECKED_OUT);
  const [a, j] = k.store.load();
  assert.ok(a.checkOut);
  assert.equal(j.checkOut, null);
});

test('one presentation, one event: repeated reads before removal are ignored', () => {
  const k = setup();
  k.c.handle({ type: 'presence' });
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'check-in');
  k.clock.t += 20000; // even beyond the cooldown
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'ignored:awaiting-removal');
  assert.equal(k.store.load().length, 1);
});

test('a temporary read failure is not treated as removal', () => {
  const k = setup();
  k.c.handle({ type: 'presence' });
  k.c.handle({ type: 'result', ...alex });
  assert.equal(k.c.handle({ type: 'unreadable', reason: 'low-confidence' }), 'ignored:awaiting-removal');
  assert.equal(k.last().view, View.CHECKED_IN, 'confirmation not replaced by an error');
  k.clock.t += 20000;
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'ignored:awaiting-removal');
  k.c.handle({ type: 'removed' });
  k.clock.t += 8 * H;
  assert.equal(k.present(alex), 'check-out');
  assert.equal(k.store.load().length, 1);
});

test('scanners without removal detection rely on the cooldown', () => {
  const k = setup({ reportsRemoval: false });
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'check-in');
  k.clock.t += 2000;
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'duplicate');
  assert.equal(k.last().view, View.CHECKED_IN);
  assert.equal(k.last().data.duplicate, true);
  assert.equal(k.store.load().length, 1);
  k.clock.t += 60000;
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'check-out');
});

test('overnight session closes after midnight', () => {
  const k = setup();
  k.clock.t = at('2026-12-19T23:40:00Z');
  k.present(alex);
  k.clock.t = at('2026-12-20T07:05:00Z');
  assert.equal(k.present(alex), 'check-out');
  assert.equal(k.store.load()[0].checkOut, '2026-12-20T07:05:00.000Z');
});

test('missed check-out with maximum shift enabled starts a new session and keeps the old one open', () => {
  const k = setup({ maxShiftMs: 14 * H });
  k.present(alex);
  k.clock.t += 20 * H;
  assert.equal(k.present(alex), 'check-in');
  assert.equal(k.last().data.supersededOpenSession, true);
  const s = k.store.load();
  assert.equal(s.length, 2);
  assert.equal(s[0].checkOut, null);
});

test('invalid and incomplete scans request a rescan and record nothing', () => {
  const k = setup();
  assert.equal(k.present({ name: '', badgeId: '001284' }), 'rejected:incomplete');
  assert.equal(k.last().view, View.UNREADABLE);
  assert.equal(k.present({ name: 'Alex Morgan', badgeId: '0O1284' }), 'rejected:invalid-id');
  assert.equal(k.present({ ...alex, confidence: 0.4 }), 'rejected:low-confidence');
  assert.equal(k.present({ ...alex, confidence: 0.95, agreeingFrames: 1 }), 'rejected:inconsistent');
  assert.equal(k.store.load().length, 0);
});

test('known badge with a different name requests a rescan and records nothing', () => {
  const k = setup();
  k.present(alex);
  k.clock.t += H;
  assert.equal(k.present({ name: 'Taylor Brooks', badgeId: '001284' }), 'rejected:name-mismatch');
  assert.equal(k.last().data.reason, 'name-mismatch');
  assert.equal(k.store.load()[0].checkOut, null);
});

test('storage failure shows "unable to save" — never a success confirmation', () => {
  const backend = new MemoryStorage();
  const k = setup({ backend });
  backend.setItem = () => {
    const e = new Error('quota');
    e.name = 'QuotaExceededError';
    throw e;
  };
  assert.equal(k.present(alex), 'save-failed');
  assert.ok(!k.views.some((v) => v.view === View.CHECKED_IN));
  assert.equal(k.last().view, View.SAVE_FAILED);
  assert.equal(k.last().data.reason, 'full');
});

test('storage unavailable at startup blocks scanning persistently', () => {
  const k = setup({ backend: { getItem: () => { throw new Error('denied'); }, setItem() {} } });
  assert.equal(k.last().view, View.SAVE_FAILED);
  assert.equal(k.last().data.persistent, true);
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'ignored');
});

test('scanner unavailable: no ready state and no scans accepted', () => {
  const k = setup({ online: false });
  assert.equal(k.last().view, View.UNAVAILABLE);
  assert.equal(k.c.handle({ type: 'result', ...alex }), 'ignored');
  k.c.handle({ type: 'status', online: true });
  assert.equal(k.last().view, View.READY);
  k.c.handle({ type: 'status', online: false });
  assert.equal(k.last().view, View.UNAVAILABLE);
});

test('a badge removed before recognition returns to ready without recording', () => {
  const k = setup();
  k.c.handle({ type: 'presence' });
  k.c.handle({ type: 'reading' });
  k.c.handle({ type: 'removed' });
  assert.equal(k.last().view, View.READY);
  assert.equal(k.store.load().length, 0);
});
