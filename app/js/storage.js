/**
 * Attendance persistence.
 *
 * Interface (any future store — IndexedDB, a local service, etc. — implements this):
 *   load()            → Session[]                         throws StorageError
 *   commit(mutator)   → mutator's result, after the write is verified on disk
 *
 * `commit` always re-reads the latest saved data, lets the mutator compute the
 * change, writes it, and reads it back. Callers must only report success after
 * `commit` resolves. Stored data that cannot be understood is never overwritten.
 */

import { isSession } from './attendance.js';

export class StorageError extends Error {
  /** @param {'unavailable'|'full'|'corrupt'|'verify'} code */
  constructor(code, message, cause) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

const FORMAT_VERSION = 1;

function isQuotaError(error) {
  return (
    error?.name === 'QuotaExceededError' ||
    error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error?.code === 22 ||
    error?.code === 1014
  );
}

export class LocalStorageSessionStore {
  /**
   * @param {{ key: string, storage?: Storage | (() => Storage) }} options
   *   `storage` is injectable for tests; defaults to window.localStorage.
   */
  constructor({ key, storage }) {
    this.key = key;
    this._storage = storage;
  }

  _backend() {
    try {
      const s = typeof this._storage === 'function' ? this._storage() : this._storage ?? globalThis.localStorage;
      if (!s) throw new Error('localStorage is not available');
      return s;
    } catch (error) {
      throw new StorageError('unavailable', 'Browser storage is unavailable', error);
    }
  }

  _readRaw(backend) {
    try {
      return backend.getItem(this.key);
    } catch (error) {
      throw new StorageError('unavailable', 'Browser storage could not be read', error);
    }
  }

  _parse(raw) {
    if (raw === null) return [];
    let doc;
    try {
      doc = JSON.parse(raw);
    } catch (error) {
      throw new StorageError('corrupt', 'Stored attendance data is unreadable', error);
    }
    if (!doc || doc.version !== FORMAT_VERSION || !Array.isArray(doc.sessions) || !doc.sessions.every(isSession)) {
      throw new StorageError('corrupt', 'Stored attendance data is not in the expected format');
    }
    return doc.sessions;
  }

  load() {
    return this._parse(this._readRaw(this._backend()));
  }

  /**
   * @template T
   * @param {(sessions: object[]) => { sessions?: object[], result: T }} mutator
   *   Return `sessions` to write a change; omit it to leave storage untouched.
   * @returns {T}
   */
  commit(mutator) {
    const backend = this._backend();
    const current = this._parse(this._readRaw(backend));
    const { sessions, result } = mutator(current);
    if (!sessions) return result;

    const serialized = JSON.stringify({ version: FORMAT_VERSION, sessions });
    try {
      backend.setItem(this.key, serialized);
    } catch (error) {
      if (isQuotaError(error)) throw new StorageError('full', 'Browser storage is full', error);
      throw new StorageError('unavailable', 'Browser storage could not be written', error);
    }

    if (this._readRaw(backend) !== serialized) {
      throw new StorageError('verify', 'Saved attendance data could not be verified');
    }
    return result;
  }

  /** Approximate bytes used by this store (UTF-16 code units × 2). */
  usageBytes() {
    try {
      const raw = this._backend().getItem(this.key);
      return raw ? raw.length * 2 : 0;
    } catch {
      return null;
    }
  }
}
