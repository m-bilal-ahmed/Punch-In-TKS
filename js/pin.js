/**
 * Optional client-side PIN gate.
 *
 * LIMITATION: this only discourages casual access. Anyone with browser
 * developer tools or access to the machine can read the configuration and
 * the stored records directly. It is not authentication.
 */

const encoder = new TextEncoder();

export async function hashPin(salt, pin) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(`${salt}:${pin}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two hex strings of equal length. */
function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function createPinGate(pinConfig, { now = () => Date.now(), maxAttempts = 5, lockoutMs = 30000 } = {}) {
  let failures = 0;
  let lockedUntil = 0;
  let unlockedUntil = 0;

  return {
    enabled: Boolean(pinConfig?.hash && pinConfig?.salt),
    lockedForMs: () => Math.max(0, lockedUntil - now()),
    isUnlocked: () => now() < unlockedUntil,
    /** Keep an unlocked session alive briefly so closing/reopening the panel is not tedious. */
    touch(ms = 60000) {
      unlockedUntil = now() + ms;
    },
    lock() {
      unlockedUntil = 0;
    },
    /** @returns {Promise<'ok'|'wrong'|'locked'>} */
    async verify(pin) {
      if (now() < lockedUntil) return 'locked';
      const ok = equal(await hashPin(pinConfig.salt, String(pin)), pinConfig.hash);
      if (ok) {
        failures = 0;
        unlockedUntil = now() + 60000;
        return 'ok';
      }
      failures += 1;
      if (failures >= maxAttempts) {
        failures = 0;
        lockedUntil = now() + lockoutMs;
        return 'locked';
      }
      return 'wrong';
    },
  };
}
