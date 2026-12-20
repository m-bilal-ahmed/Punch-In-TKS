/**
 * Structured-text scanner adapter — UNVERIFIED WITH REAL HARDWARE.
 *
 * For optical scanners that perform their own recognition and emit the result
 * as text, most commonly by behaving like a USB keyboard ("keyboard wedge")
 * and typing one line terminated by Enter. The line is parsed with the
 * configured pattern, which must contain named groups `name` and `badgeId`.
 *
 * Text that arrives already recognised is not passed through another OCR engine.
 *
 * Safeguards
 *  - Keystrokes are ignored while a text field (e.g. the PIN prompt) has focus.
 *  - Input slower than `maxKeyIntervalMs` per character is treated as human
 *    typing and discarded, so a stray keyboard cannot fake a scan easily.
 *  - The raw line is cleared immediately after parsing and is never logged.
 *  - Such scanners cannot report badge removal, so duplicate protection relies
 *    on the per-badge cooldown.
 */
export function createStructuredTextScanner(options, { target = globalThis, isInputBlocked = () => false } = {}) {
  const pattern = new RegExp(options.pattern, 'u');
  const maxGap = options.maxKeyIntervalMs ?? 80;
  let buffer = '';
  let lastKeyAt = 0;
  let verified = false;
  let emit = () => {};

  function reset() {
    buffer = '';
  }

  function onKeyDown(event) {
    const el = event.target;
    if (
      isInputBlocked() ||
      (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
    ) {
      reset();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const now = event.timeStamp || performance.now();
    if (buffer && now - lastKeyAt > maxGap) reset();
    lastKeyAt = now;

    if (event.key === 'Enter') {
      const line = buffer;
      reset();
      if (line.length < 3) return;
      event.preventDefault();
      const match = pattern.exec(line);
      if (!match?.groups) {
        emit({ type: 'unreadable', reason: 'incomplete' });
        return;
      }
      if (!verified) {
        verified = true;
        emit({ type: 'status', online: true, label: 'Scanner active', tone: 'ok' });
      }
      emit({ type: 'result', name: match.groups.name ?? '', badgeId: match.groups.badgeId ?? '' });
      return;
    }

    if (event.key === 'Tab') {
      buffer += '\t';
      event.preventDefault();
    } else if (event.key.length === 1) {
      buffer += event.key;
      if (buffer.length > 256) reset();
    }
  }

  return {
    id: 'structured-text',
    simulated: false,
    capabilities: { reportsPresence: false, reportsRemoval: false, providesConfidence: false, multiFrame: false },
    start(fn) {
      emit = fn;
      target.addEventListener('keydown', onKeyDown, true);
      // Input can be received, but the device has not been verified: never claim "ready".
      emit({ type: 'status', online: true, label: 'Awaiting scanner input', tone: 'pending' });
    },
    stop() {
      target.removeEventListener('keydown', onKeyDown, true);
      reset();
    },
  };
}
