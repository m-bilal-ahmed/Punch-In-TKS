/**
 * DEVELOPMENT-ONLY simulated scanner.
 *
 * Loaded only when config.mode === 'simulation' and config.scanner.adapter === 'simulator'.
 * Emits the same events a camera-style reader would (presence, reading,
 * result with confidence and frame agreement, removal) so every kiosk state
 * and safeguard can be exercised without hardware.
 *
 * All names and badge IDs below are fictional.
 *
 * The "conditions" (blur, glare, tilt, dim light) are SIMULATED OUTCOMES of
 * those conditions, not image processing. Real image-based testing requires
 * the camera OCR adapter and is pending.
 */

export const FICTIONAL_BADGES = Object.freeze([
  { name: 'Alex Morgan', badgeId: '001284' },
  { name: 'Jordan Lee', badgeId: '002156' },
  { name: 'Priya Natarajan', badgeId: '000417' },
  { name: 'Samuel Okafor', badgeId: '010203' },
  { name: 'Lena Hoffmann', badgeId: '004218' },
  { name: 'Mateo Álvarez-Ruiz', badgeId: '098765' },
]);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createSimulatedScanner() {
  let emit = () => {};
  let online = false;
  let running = Promise.resolve();

  const good = (badge) => ({ type: 'result', ...badge, confidence: 0.96, agreeingFrames: 3 });

  /** Queue a scripted presentation so overlapping clicks play in order. */
  function play(steps) {
    running = running.then(async () => {
      for (const [delay, event] of steps) {
        await wait(delay);
        if (online) emit(event);
      }
    });
    return running;
  }

  const presentation = (resultEvents, { holdMs = 900 } = {}) => [
    [0, { type: 'presence' }],
    [260, { type: 'reading' }],
    ...resultEvents,
    [holdMs, { type: 'removed' }],
  ];

  const scenarios = {
    /** Normal presentation of a fictional badge. */
    present: (badge) => play(presentation([[420, good(badge)]])),

    /** Badge left on the reader; the reader keeps recognising it. One event expected. */
    hold: (badge) =>
      play(
        presentation(
          [
            [420, good(badge)],
            [700, good(badge)],
            [700, good(badge)],
            [700, good(badge)],
          ],
          { holdMs: 1500 },
        ),
      ),

    /** Glare: recognition succeeds, then frames fail while the badge stays put. One event expected. */
    glare: (badge) =>
      play(
        presentation(
          [
            [420, good(badge)],
            [500, { type: 'unreadable', reason: 'low-confidence' }],
            [500, { type: 'unreadable', reason: 'low-confidence' }],
            [500, good(badge)],
          ],
          { holdMs: 800 },
        ),
      ),

    /** Two separate presentations a moment apart. Second is caught by the cooldown. */
    doubleTap: (badge) => play([...presentation([[420, good(badge)]], { holdMs: 400 }), ...presentation([[420, good(badge)]])]),

    /** Blurry or dim: low recognition confidence. */
    blurry: (badge) => play(presentation([[420, { ...good(badge), confidence: 0.52 }]])),

    /** Tilted: frames disagree, so consistent recognition is not reached. */
    tilted: (badge) => play(presentation([[420, { ...good(badge), agreeingFrames: 1 }]])),

    /** Name region unreadable. */
    missingName: (badge) => play(presentation([[420, { ...good(badge), name: '' }]])),

    /** Badge ID misread with a letter O in place of a zero. Rejected, never corrected. */
    invalidId: (badge) => play(presentation([[420, { ...good(badge), badgeId: badge.badgeId.replace('0', 'O') }]])),

    /** Known badge ID read with a materially different name. */
    nameMismatch: (badge) => play(presentation([[420, { ...good(badge), name: 'Taylor Brooks' }]])),

    /** Badge placed and removed before recognition completed. */
    abandoned: () => play([[0, { type: 'presence' }], [260, { type: 'reading' }], [700, { type: 'removed' }]]),
  };

  return {
    id: 'simulator',
    simulated: true,
    capabilities: { reportsPresence: true, reportsRemoval: true, providesConfidence: true, multiFrame: true },
    start(fn) {
      emit = fn;
      this.connect();
    },
    stop() {
      online = false;
    },
    connect() {
      online = true;
      emit({ type: 'status', online: true, label: 'Simulated scanner', tone: 'sim' });
    },
    disconnect() {
      emit({ type: 'status', online: false, label: 'Simulated scanner offline', tone: 'off' });
      online = false;
    },
    isOnline: () => online,
    scenarios,
  };
}
