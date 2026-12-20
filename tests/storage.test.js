import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalStorageSessionStore, StorageError } from '../app/js/storage.js';
import { MemoryStorage } from './helpers.js';

const session = { name: 'Alex Morgan', badgeId: '001284', checkIn: '2026-12-19T13:00:00.000Z', checkOut: null };
const add = (s) => (sessions) => ({ sessions: [...sessions, s], result: 'ok' });

test('records persist across store instances (simulated page reload)', () => {
  const backend = new MemoryStorage();
  new LocalStorageSessionStore({ key: 'k', storage: backend }).commit(add(session));
  assert.deepEqual(new LocalStorageSessionStore({ key: 'k', storage: backend }).load(), [session]);
});

test('each event stores only name, badge ID and timestamps', () => {
  const backend = new MemoryStorage();
  new LocalStorageSessionStore({ key: 'k', storage: backend }).commit(add(session));
  const doc = JSON.parse(backend.getItem('k'));
  assert.deepEqual(Object.keys(doc.sessions[0]).sort(), ['badgeId', 'checkIn', 'checkOut', 'name']);
});

test('separate keys keep simulation and production data apart', () => {
  const backend = new MemoryStorage();
  new LocalStorageSessionStore({ key: 'tks.simulation.sessions.v1', storage: backend }).commit(add(session));
  assert.deepEqual(new LocalStorageSessionStore({ key: 'tks.production.sessions.v1', storage: backend }).load(), []);
});

test('storage full → StorageError("full") and existing data unchanged', () => {
  const backend = new MemoryStorage();
  const store = new LocalStorageSessionStore({ key: 'k', storage: backend });
  store.commit(add(session));
  const before = backend.getItem('k');
  backend.setItem = () => {
    const e = new Error('quota');
    e.name = 'QuotaExceededError';
    throw e;
  };
  assert.throws(() => store.commit(add({ ...session, badgeId: '002156' })), (e) => e instanceof StorageError && e.code === 'full');
  assert.equal(backend.getItem('k'), before);
});

test('unavailable storage (getter throws) → StorageError("unavailable")', () => {
  const store = new LocalStorageSessionStore({
    key: 'k',
    storage: () => {
      throw new Error('SecurityError');
    },
  });
  assert.throws(() => store.load(), (e) => e.code === 'unavailable');
  assert.throws(() => store.commit(add(session)), (e) => e.code === 'unavailable');
});

test('a write that does not read back identically → StorageError("verify")', () => {
  const backend = new MemoryStorage();
  backend.setItem = () => {}; // silently dropped
  const store = new LocalStorageSessionStore({ key: 'k', storage: backend });
  assert.throws(() => store.commit(add(session)), (e) => e.code === 'verify');
});

test('unreadable stored data is never overwritten', () => {
  const backend = new MemoryStorage();
  backend.setItem('k', '{not json');
  const store = new LocalStorageSessionStore({ key: 'k', storage: backend });
  assert.throws(() => store.commit(add(session)), (e) => e.code === 'corrupt');
  assert.equal(backend.getItem('k'), '{not json');
  backend.setItem('k', JSON.stringify({ version: 1, sessions: [{ name: 'x' }] }));
  assert.throws(() => store.load(), (e) => e.code === 'corrupt');
});

test('commit re-reads the latest data before writing (no lost updates)', () => {
  const backend = new MemoryStorage();
  const a = new LocalStorageSessionStore({ key: 'k', storage: backend });
  const b = new LocalStorageSessionStore({ key: 'k', storage: backend });
  a.commit(add(session));
  b.commit(add({ ...session, badgeId: '002156', name: 'Jordan Lee' }));
  assert.equal(a.load().length, 2);
});

test('a mutator that returns no sessions does not write', () => {
  const backend = new MemoryStorage();
  let writes = 0;
  const set = backend.setItem.bind(backend);
  backend.setItem = (k, v) => {
    writes++;
    set(k, v);
  };
  const store = new LocalStorageSessionStore({ key: 'k', storage: backend });
  assert.equal(store.commit(() => ({ result: 'noop' })), 'noop');
  assert.equal(writes, 0);
});
