/**
 * Kiosk state machine. Free of DOM access so it can be tested in Node.
 *
 * Scanner events in → view states out:
 *   ready · detected · reading · checked-in · checked-out ·
 *   unreadable · unavailable · save-failed
 *
 * One physical presentation produces at most one attendance event:
 *  - Adapters that can report badge removal must report it before another
 *    result is accepted. A failed read is NOT treated as removal.
 *  - Every adapter is additionally protected by a per-badge cooldown based on
 *    the stored history (see attendance.decide).
 */

import { Reason, validateScan } from './validation.js';
import { Decision, apply, decide } from './attendance.js';

export const View = Object.freeze({
  READY: 'ready',
  DETECTED: 'detected',
  READING: 'reading',
  CHECKED_IN: 'checked-in',
  CHECKED_OUT: 'checked-out',
  UNREADABLE: 'unreadable',
  UNAVAILABLE: 'unavailable',
  SAVE_FAILED: 'save-failed',
});

/** A badge that is detected but never produces a result returns to ready after this. */
const PRESENCE_TIMEOUT_MS = 10000;

export class KioskController {
  /**
   * @param {object} deps
   * @param {{ commit: Function, load: Function }} deps.store
   * @param {() => number} deps.now                 epoch ms (offsettable in simulation)
   * @param {object} deps.rules                     validation rules (see validateScan)
   * @param {{ cooldownMs: number, maxShiftMs: number|null }} deps.policy
   * @param {{ confirmationMs: number, errorMs: number }} deps.timing
   * @param {{ reportsRemoval: boolean }} deps.capabilities
   * @param {(view: string, data: object) => void} deps.render
   * @param {(metrics: object) => void} [deps.onMetrics]
   * @param {() => number} [deps.perf]
   * @param {Function} [deps.setTimer]
   * @param {Function} [deps.clearTimer]
   */
  constructor(deps) {
    this.d = {
      perf: () => globalThis.performance?.now() ?? Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (t) => clearTimeout(t),
      onMetrics: () => {},
      ...deps,
    };
    this.scannerOnline = false;
    this.storageFault = null; // persistent storage problem detected at startup
    this.awaitingRemoval = false;
    this.busy = false;
    this.presenceAt = null;
    this.timer = null;
    this.view = null;
  }

  /** Check storage once at startup; a failure blocks scanning until resolved. */
  probeStorage() {
    try {
      this.d.store.load();
      this.storageFault = null;
    } catch (error) {
      this.storageFault = error.code ?? 'unavailable';
    }
    this._toBase();
  }

  _show(view, data = {}, durationMs = null) {
    this._clear();
    this.view = view;
    this.d.render(view, { ...data, durationMs });
    if (durationMs != null) {
      this.timer = this.d.setTimer(() => {
        this.timer = null;
        this._toBase();
      }, durationMs);
    }
  }

  _clear() {
    if (this.timer != null) {
      this.d.clearTimer(this.timer);
      this.timer = null;
    }
  }

  _toBase() {
    this.presenceAt = null;
    if (this.storageFault) return this._show(View.SAVE_FAILED, { reason: this.storageFault, persistent: true });
    if (!this.scannerOnline) return this._show(View.UNAVAILABLE);
    return this._show(View.READY);
  }

  _showingResult() {
    return this.timer != null && [View.CHECKED_IN, View.CHECKED_OUT, View.UNREADABLE, View.SAVE_FAILED].includes(this.view);
  }

  /** Entry point for every adapter event. Returns a short outcome string (useful in tests). */
  handle(event) {
    switch (event?.type) {
      case 'status': {
        const wasOnline = this.scannerOnline;
        this.scannerOnline = Boolean(event.online);
        if (!this.scannerOnline) this.awaitingRemoval = false;
        if (wasOnline !== this.scannerOnline && !this._showingResult()) this._toBase();
        return 'status';
      }
      case 'presence':
      case 'reading': {
        if (!this.scannerOnline || this.storageFault || this.busy) return 'ignored';
        if (this.awaitingRemoval) return 'ignored:awaiting-removal';
        if (event.type === 'presence' || this.presenceAt == null) this.presenceAt = this.d.perf();
        this._show(event.type === 'presence' ? View.DETECTED : View.READING, {}, PRESENCE_TIMEOUT_MS);
        return event.type;
      }
      case 'removed': {
        this.awaitingRemoval = false;
        if (this.view === View.DETECTED || this.view === View.READING) this._toBase();
        return 'removed';
      }
      case 'unreadable': {
        if (!this.scannerOnline || this.storageFault) return 'ignored';
        // The badge that was just recorded is still on the reader; a failed frame is not a new presentation.
        if (this.awaitingRemoval) return 'ignored:awaiting-removal';
        this._show(View.UNREADABLE, { reason: event.reason ?? Reason.INCOMPLETE }, this.d.timing.errorMs);
        return 'unreadable';
      }
      case 'result':
        return this._result(event);
      default:
        return 'ignored';
    }
  }

  _result(event) {
    if (!this.scannerOnline || this.storageFault) return 'ignored';
    if (this.busy) return 'ignored:busy';
    if (this.awaitingRemoval) return 'ignored:awaiting-removal';

    const started = this.d.perf();
    const detectedAt = this.presenceAt ?? started;

    const checked = validateScan(event, this.d.rules);
    if (!checked.ok) {
      this._show(View.UNREADABLE, { reason: checked.reason }, this.d.timing.errorMs);
      return `rejected:${checked.reason}`;
    }

    const scan = { name: checked.name, badgeId: checked.badgeId };
    const nowMs = this.d.now();
    let outcome;
    this.busy = true;
    try {
      outcome = this.d.store.commit((sessions) => {
        const decision = decide(sessions, scan, nowMs, this.d.policy);
        if (decision.kind === Decision.CHECK_IN || decision.kind === Decision.CHECK_OUT) {
          const applied = apply(sessions, scan, decision, nowMs);
          return { sessions: applied.sessions, result: { decision, session: applied.session } };
        }
        return { result: { decision, session: decision.index >= 0 ? sessions[decision.index] : null } };
      });
    } catch (error) {
      this.busy = false;
      this._show(View.SAVE_FAILED, { reason: error?.code ?? 'unavailable' }, this.d.timing.errorMs);
      return 'save-failed';
    }
    this.busy = false;

    const { decision, session } = outcome;
    const savedAt = this.d.perf();

    switch (decision.kind) {
      case Decision.NAME_MISMATCH:
        this._show(View.UNREADABLE, { reason: Reason.NAME_MISMATCH }, this.d.timing.errorMs);
        return `rejected:${Reason.NAME_MISMATCH}`;
      case Decision.CLOCK_ERROR:
        this._show(View.SAVE_FAILED, { reason: 'clock' }, this.d.timing.errorMs);
        return 'clock-error';
      default:
        break;
    }

    const isOut =
      decision.kind === Decision.CHECK_OUT ||
      (decision.kind === Decision.DUPLICATE && decision.action === Decision.CHECK_OUT);
    const view = isOut ? View.CHECKED_OUT : View.CHECKED_IN;
    const at = isOut ? session.checkOut : session.checkIn;

    if (this.d.capabilities.reportsRemoval) this.awaitingRemoval = true;

    this._show(
      view,
      {
        name: session.name,
        badgeId: session.badgeId,
        at,
        duplicate: decision.kind === Decision.DUPLICATE,
        supersededOpenSession: decision.supersedes != null,
      },
      this.d.timing.confirmationMs,
    );

    this.d.onMetrics({
      kind: decision.kind,
      validateAndSaveMs: savedAt - started,
      presentationToSavedMs: savedAt - detectedAt,
      renderedAtMs: this.d.perf() - detectedAt,
    });
    return decision.kind;
  }
}
