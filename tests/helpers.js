/** Shared test utilities. All data is fictional. */

export class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

export const H = 3600000;
export const at = (iso) => Date.parse(iso);

export const RULES = {
  idPattern: /^(?:\d{6})$/u,
  nameMinLength: 2,
  nameMaxLength: 64,
  minConfidence: 0.8,
  minAgreeingFrames: 3,
};

/** Manually advanced timers for controller tests. */
export function fakeTimers() {
  let seq = 0;
  const pending = new Map();
  return {
    setTimer: (fn, ms) => {
      const id = ++seq;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => pending.delete(id),
    flush() {
      const items = [...pending.entries()];
      pending.clear();
      for (const [, { fn }] of items) fn();
    },
    get count() {
      return pending.size;
    },
  };
}
