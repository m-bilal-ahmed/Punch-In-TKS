/**
 * Development-only SIMULATION configuration.
 *
 * Served as /config.js only by `npm run simulate` (http://127.0.0.1:8766).
 * The different port is a different browser origin, so simulated records live
 * in completely separate storage from real attendance records. They also use a
 * separate storage key, and exported files are prefixed "SIMULATION".
 *
 * Use fictional names and badge IDs only.
 */
export default {
  mode: 'simulation',

  terminal: {
    name: 'Attendance Terminal',
    location: 'Control Room',
  },

  scanner: {
    adapter: 'simulator',
    structuredText: {
      pattern: '^(?<name>[^|\\t]+)[|\\t](?<badgeId>[^|\\t]+)$',
      maxKeyIntervalMs: 80,
    },
  },

  badge: {
    idPattern: '^\\d{6}$',
    idDescription: 'six digits (development placeholder)',
    nameMinLength: 2,
    nameMaxLength: 64,
  },

  recognition: {
    minConfidence: 0.8,
    minAgreeingFrames: 3,
  },

  attendance: {
    duplicateCooldownSeconds: 15,
    /** Enabled here (fictional value) so missed check-outs can be exercised. */
    maxShiftHours: 14,
  },

  display: {
    confirmationMs: 3000,
    errorMs: 4500,
    locale: null,
    hour12: null,
  },

  admin: {
    /** Fictional development PIN "2468". Never reuse a real PIN here. */
    pin: {
      salt: 'c2ltdWxhdGlvbi1vbmx5',
      hash: 'e19eae277ce7be568ee66888f0b0bf9a65380fcd442fb0febd8253802277a542',
    },
    idleCloseSeconds: 120,
  },
};
