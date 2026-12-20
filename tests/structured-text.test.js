import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStructuredTextScanner } from '../app/js/scanner/structured-text.js';

function rig(options = {}) {
  const listeners = [];
  const target = { addEventListener: (_t, fn) => listeners.push(fn), removeEventListener() {} };
  const events = [];
  const scanner = createStructuredTextScanner(
    { pattern: '^(?<name>[^|\\t]+)[|\\t](?<badgeId>[^|\\t]+)$', maxKeyIntervalMs: 80, ...options },
    { target, isInputBlocked: options.blocked ?? (() => false) },
  );
  scanner.start((e) => events.push(e));
  let t = 1000;
  const type = (text, gap = 10, el = { tagName: 'BODY' }) => {
    for (const key of [...text, 'Enter']) {
      t += gap;
      listeners.forEach((fn) => fn({ key, timeStamp: t, target: el, preventDefault() {} }));
    }
  };
  return { events, type };
}

test('reports pending (not "ready") until a well-formed line arrives', () => {
  const r = rig();
  assert.deepEqual(r.events[0], { type: 'status', online: true, label: 'Awaiting scanner input', tone: 'pending' });
  r.type('Alex Morgan|001284');
  assert.equal(r.events[1].label, 'Scanner active');
  assert.deepEqual(r.events[2], { type: 'result', name: 'Alex Morgan', badgeId: '001284' });
});

test('slow human typing is discarded', () => {
  const r = rig();
  r.type('Alex Morgan|001284', 250);
  assert.equal(r.events.filter((e) => e.type === 'result').length, 0);
});

test('malformed lines are reported as unreadable, not guessed', () => {
  const r = rig();
  r.type('Alex Morgan 001284');
  assert.deepEqual(r.events.at(-1), { type: 'unreadable', reason: 'incomplete' });
});

test('keystrokes into text fields (e.g. the PIN prompt) are ignored', () => {
  const r = rig();
  r.type('Alex Morgan|001284', 10, { tagName: 'INPUT' });
  assert.equal(r.events.length, 1);
  const blocked = rig({ blocked: () => true });
  blocked.type('Alex Morgan|001284');
  assert.equal(blocked.events.length, 1);
});
