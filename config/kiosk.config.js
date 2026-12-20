/**
 * Production kiosk configuration.
 *
 * Served to the browser as /config.js by `npm start` (http://127.0.0.1:8765).
 * Edit this file to adapt the terminal; restart the server and reload the page.
 *
 * IMPORTANT: values marked PLACEHOLDER are fictional development defaults,
 * not confirmed production requirements.
 */
export default {
  /** 'production' or 'simulation'. The simulator only runs in 'simulation'. */
  mode: 'production',

  terminal: {
    name: 'Attendance Terminal',
    location: 'Control Room',
  },

  scanner: {
    /**
     * Which scanner adapter feeds the terminal:
     *   'none'            – no scanner configured; the kiosk shows "Scanner unavailable".
     *   'structured-text' – scanners that emit recognised text (e.g. USB keyboard-style
     *                       output terminated by Enter). UNVERIFIED with real hardware.
     *   'camera-ocr'      – reserved for local OCR (Tesseract.js); not yet implemented.
     * The production scanner model has not been chosen, so this defaults to 'none'.
     */
    adapter: 'none',

    structuredText: {
      /**
       * Regular expression applied to one complete line of scanner output.
       * It must define the named groups `name` and `badgeId`. PLACEHOLDER format:
       *   "Alex Morgan|001284"
       */
      pattern: '^(?<name>[^|\\t]+)[|\\t](?<badgeId>[^|\\t]+)$',
      /** Keyboard-style scanners type far faster than people. Slower input is discarded. */
      maxKeyIntervalMs: 80,
    },
  },

  badge: {
    /** PLACEHOLDER: six digits. Replace with the confirmed printed badge ID format. */
    idPattern: '^\\d{6}$',
    idDescription: 'six digits (development placeholder)',
    nameMinLength: 2,
    nameMaxLength: 64,
  },

  recognition: {
    /** Minimum OCR confidence (0–1) for adapters that report confidence. */
    minConfidence: 0.8,
    /** Consecutive identical frames required for continuous camera input. */
    minAgreeingFrames: 3,
  },

  attendance: {
    /**
     * Repeat scans of the same badge within this window never create a new
     * event; the earlier confirmation is shown instead.
     */
    duplicateCooldownSeconds: 15,
    /**
     * Maximum shift duration in hours, or null to disable (default).
     * When set, an open session older than this is left without a check-out
     * and the next scan starts a new session. No check-out is ever invented.
     */
    maxShiftHours: null,
  },

  display: {
    /** How long a successful confirmation stays on screen. */
    confirmationMs: 3000,
    /** How long an error message stays on screen. */
    errorMs: 4500,
    /** BCP 47 locale for dates and times, or null to use the system locale. */
    locale: null,
    /** true = 12-hour clock, false = 24-hour clock, null = locale default. */
    hour12: null,
  },

  admin: {
    /**
     * Optional PIN gate for attendance records and Excel export.
     * null = no PIN. To enable, run `npm run hash-pin -- <pin>` and paste the
     * printed object here. A client-side PIN only discourages casual access.
     */
    pin: null,
    /** Records panel closes automatically after this many idle seconds. */
    idleCloseSeconds: 120,
  },
};
