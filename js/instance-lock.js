/**
 * Single active kiosk per browser profile and origin.
 *
 * Uses the Web Locks API: the first window holds the lock for its lifetime.
 * Any other window shows a notice and waits; if the active window closes,
 * the waiting window takes over automatically. Attendance writes therefore
 * come from one window only, and every write also re-reads the latest saved
 * data first (see storage.js).
 */
export function acquireInstanceLock(name, { onAcquired, onBlocked }) {
  const locks = globalThis.navigator?.locks;
  if (!locks) {
    onAcquired({ degraded: true });
    return;
  }
  const hold = () => new Promise(() => {});
  locks
    .request(name, { ifAvailable: true }, (lock) => {
      if (lock) {
        onAcquired({ degraded: false });
        return hold();
      }
      onBlocked();
      locks.request(name, () => {
        onAcquired({ degraded: false });
        return hold();
      });
      return undefined;
    })
    .catch(() => onAcquired({ degraded: true }));
}
