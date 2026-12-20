/**
 * Kiosk rendering. All dynamic text is set with textContent — scanned values
 * are never interpreted as HTML.
 */

import { View } from './kiosk-controller.js';

const $ = (id) => document.getElementById(id);

const UNREADABLE_HINTS = {
  incomplete: 'The name and badge number must both be readable. Please present your badge again.',
  'invalid-id': 'The badge number was not recognised. Please present your badge again.',
  'invalid-name': 'The name was not read clearly. Please present your badge again.',
  'low-confidence': 'The print was not clear enough. Hold the badge flat and still, then try again.',
  inconsistent: 'The reading was not consistent. Hold the badge flat and still, then try again.',
  'name-mismatch':
    'The name does not match the earlier record for this badge number. If this continues, please contact a supervisor.',
};

const SAVE_HINTS = {
  full: 'Terminal storage is full. Your scan was not recorded. Please notify a supervisor.',
  unavailable: 'Terminal storage is unavailable. Your scan was not recorded. Please notify a supervisor.',
  corrupt: 'Stored attendance data could not be read, so nothing was changed. Please notify a supervisor.',
  verify: 'The record could not be confirmed as saved. Please notify a supervisor.',
  clock: 'The terminal clock appears to be incorrect. Your scan was not recorded. Please notify a supervisor.',
};

const RESULT_VIEWS = new Set([View.CHECKED_IN, View.CHECKED_OUT, View.UNREADABLE, View.UNAVAILABLE, View.SAVE_FAILED]);

export function createUI({ fmt }) {
  const el = {
    body: document.body,
    panel: $('panel'),
    eyebrow: $('panelEyebrow'),
    title: $('panelTitle'),
    meta: $('panelMeta'),
    hint: $('panelHint'),
    timer: $('panelTimer'),
    discIcon: $('discIcon'),
    status: $('scannerStatus'),
    statusLabel: $('scannerLabel'),
    clockHM: $('clockHM'),
    clockSec: $('clockSec'),
    clockPeriod: $('clockPeriod'),
    clockDate: $('clockDate'),
    overlay: $('overlay'),
    overlayIcon: $('overlayIcon'),
    overlayTitle: $('overlayTitle'),
    overlayText: $('overlayText'),
    toast: $('toast'),
    toastIcon: $('toastIcon'),
    toastText: $('toastText'),
  };

  let previousView = null;
  let scannerDetail = '';
  let toastTimer = null;

  function metaItem(key, value, extraClass = '') {
    const item = document.createElement('span');
    item.className = 'meta-item';
    const k = document.createElement('span');
    k.className = 'meta-key';
    k.textContent = key;
    const v = document.createElement('span');
    v.className = `meta-value ${extraClass}`.trim();
    v.textContent = value;
    item.append(k, v);
    return item;
  }

  function content(view, data) {
    switch (view) {
      case View.READY:
        return { title: 'Present your badge', hint: 'Hold the printed side of your badge to the scanner.' };
      case View.DETECTED:
        return { eyebrow: 'Badge detected', title: 'Hold still', hint: 'Reading the printed name and badge number.' };
      case View.READING:
        return { eyebrow: 'Reading badge', title: 'Hold still', hint: 'Reading the printed name and badge number.' };
      case View.CHECKED_IN:
      case View.CHECKED_OUT: {
        const isIn = view === View.CHECKED_IN;
        let hint = '';
        if (data.duplicate) hint = 'Already recorded a moment ago. No new entry was made.';
        else if (data.supersededOpenSession) hint = 'Your previous check-in has no check-out recorded.';
        return {
          icon: data.duplicate ? 'i-repeat' : isIn ? 'i-check-in' : 'i-check-out',
          eyebrow: data.duplicate ? (isIn ? 'Already checked in' : 'Already checked out') : isIn ? 'Checked in' : 'Checked out',
          title: data.name,
          meta: [
            ['Badge', data.badgeId, 'meta-id'],
            [data.duplicate ? 'Recorded' : 'Time', fmt.time(data.at), ''],
          ],
          hint,
          duplicate: data.duplicate,
        };
      }
      case View.UNREADABLE:
        return {
          icon: 'i-alert',
          eyebrow: 'Not recorded',
          title: data.reason === 'name-mismatch' ? 'Please scan again' : 'Unable to read badge',
          hint: UNREADABLE_HINTS[data.reason] ?? UNREADABLE_HINTS.incomplete,
        };
      case View.UNAVAILABLE:
        return {
          icon: 'i-scanner-off',
          eyebrow: 'Not recording',
          title: 'Scanner unavailable',
          hint:
            scannerDetail === 'No scanner configured'
              ? 'No scanner has been configured for this terminal yet. Attendance cannot be recorded.'
              : 'Attendance cannot be recorded right now. Please notify the control room supervisor.',
        };
      case View.SAVE_FAILED:
        return {
          icon: 'i-save-failed',
          eyebrow: 'Not recorded',
          title: data.persistent ? 'Attendance storage unavailable' : 'Unable to save attendance',
          hint: data.persistent
            ? 'Attendance cannot be recorded until browser storage is available. Please notify a supervisor.'
            : SAVE_HINTS[data.reason] ?? SAVE_HINTS.unavailable,
        };
      default:
        return { title: '' };
    }
  }

  function group(view) {
    return view === View.READY || view === View.DETECTED || view === View.READING ? 'reader' : view;
  }

  function render(view, data = {}) {
    const c = content(view, data);
    el.body.dataset.view = view;

    el.eyebrow.textContent = c.eyebrow ?? '';
    el.title.textContent = c.title ?? '';
    el.title.classList.toggle('is-duplicate', Boolean(c.duplicate));
    el.meta.replaceChildren(...(c.meta ?? []).map(([k, v, cls]) => metaItem(k, v, cls)));
    el.hint.textContent = c.hint ?? '';
    if (c.icon) el.discIcon.setAttribute('href', `#${c.icon}`);

    const animate = RESULT_VIEWS.has(view) || group(view) !== group(previousView);
    if (animate) {
      el.panel.classList.remove('is-entering');
      void el.panel.offsetWidth; // restart the CSS animation
      el.panel.classList.add('is-entering');
    }

    const timed = data.durationMs != null && RESULT_VIEWS.has(view) && !data.persistent;
    el.timer.classList.remove('is-running');
    if (timed) {
      el.timer.style.setProperty('--duration', `${data.durationMs}ms`);
      void el.timer.offsetWidth;
      el.timer.classList.add('is-running');
    }
    previousView = view;
  }

  function setScanner({ label, tone }) {
    scannerDetail = label;
    el.status.dataset.tone = tone;
    el.statusLabel.textContent = label;
    if (el.body.dataset.view === View.UNAVAILABLE) render(View.UNAVAILABLE);
  }

  function startClock(now) {
    const tick = () => {
      const date = new Date(now());
      const c = fmt.clock(date);
      el.clockHM.textContent = c.hm;
      el.clockSec.textContent = c.seconds;
      el.clockPeriod.textContent = c.period;
      const longDate = fmt.longDate(date);
      if (el.clockDate.textContent !== longDate) el.clockDate.textContent = longDate;
      setTimeout(tick, 1000 - (now() % 1000) + 5);
    };
    tick();
  }

  function showOverlay({ icon = 'i-window', title, text, error = false }) {
    el.overlayIcon.setAttribute('href', `#${icon}`);
    el.overlayTitle.textContent = title;
    el.overlayText.textContent = text;
    el.overlay.classList.toggle('is-error', error);
    el.overlay.hidden = false;
  }

  function hideOverlay() {
    el.overlay.hidden = true;
  }

  function toast(message, { error = false, ms = 3600 } = {}) {
    clearTimeout(toastTimer);
    el.toastText.textContent = message;
    el.toastIcon.setAttribute('href', error ? '#i-alert' : '#i-check');
    el.toast.classList.toggle('is-error', error);
    el.toast.hidden = false;
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, ms);
  }

  return { render, setScanner, startClock, showOverlay, hideOverlay, toast };
}

/** Hide the pointer after a few seconds without movement (kiosk polish). */
export function autoHideCursor(ms = 4000) {
  let t;
  const wake = () => {
    document.body.classList.remove('cursor-idle');
    clearTimeout(t);
    t = setTimeout(() => document.body.classList.add('cursor-idle'), ms);
  };
  window.addEventListener('pointermove', wake, { passive: true });
  window.addEventListener('pointerdown', wake, { passive: true });
  wake();
}

/** Keep the display awake while the kiosk is visible, where supported. */
export function keepScreenAwake() {
  const wl = navigator.wakeLock;
  if (!wl) return;
  const request = () => wl.request('screen').catch(() => {});
  request();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') request();
  });
}
