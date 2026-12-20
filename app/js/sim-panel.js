/**
 * DEVELOPMENT-ONLY simulation tools. Loaded only in simulation mode.
 *
 * Provides: fictional badge presentations and failure scenarios, scanner
 * connect/disconnect, a clock offset (for overnight and maximum-shift tests),
 * storage fault injection, and timing readouts.
 *
 * Timings shown here measure this software with simulated scanner pacing.
 * They are NOT measurements of any physical scanner.
 */

import { FICTIONAL_BADGES } from './scanner/simulator.js';

/** Wrap a Storage so failures can be injected on demand. */
export function createFaultyStorage(getReal) {
  const faults = { mode: 'none' };
  const fail = (name, message) => {
    const error = new Error(message);
    error.name = name;
    return error;
  };
  const storage = {
    getItem(key) {
      if (faults.mode === 'unavailable') throw fail('SecurityError', 'Simulated: storage unavailable');
      return getReal().getItem(key);
    },
    setItem(key, value) {
      if (faults.mode === 'unavailable') throw fail('SecurityError', 'Simulated: storage unavailable');
      if (faults.mode === 'full-once') {
        faults.mode = 'none';
        throw fail('QuotaExceededError', 'Simulated: storage full');
      }
      if (faults.mode === 'verify-once') {
        faults.mode = 'none';
        return; // silently dropped write → read-back verification fails
      }
      getReal().setItem(key, value);
    },
    removeItem(key) {
      getReal().removeItem(key);
    },
  };
  return { storage, faults };
}

function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [evt, fn] of Object.entries(v)) node.addEventListener(evt, fn);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

export function mountSimulationPanel({ scanner, clock, faults, store, timesheet, getMetrics, refreshMetrics }) {
  const badgeSelect = h(
    'select',
    { ariaLabel: 'Fictional badge' },
    FICTIONAL_BADGES.map((b, i) => h('option', { value: String(i), textContent: `${b.name} · ${b.badgeId}` })),
  );
  const badge = () => FICTIONAL_BADGES[Number(badgeSelect.value)];
  const btn = (label, fn, title = '') => h('button', { className: 'sim-btn', type: 'button', textContent: label, title, on: { click: fn } });

  const offsetOut = h('p', { className: 'sim-readout' });
  const metricsOut = h('p', { className: 'sim-readout' });
  const dataOut = h('p', { className: 'sim-readout' });

  const faultButtons = [];
  const faultBtn = (label, mode) => {
    const b = btn(label, () => {
      faults.mode = faults.mode === mode && mode === 'unavailable' ? 'none' : mode;
      syncFaults();
    });
    b.dataset.mode = mode;
    faultButtons.push(b);
    return b;
  };
  function syncFaults() {
    for (const b of faultButtons) b.setAttribute('aria-pressed', String(faults.mode === b.dataset.mode));
  }

  function shift(hours) {
    clock.offsetMs = hours === null ? 0 : clock.offsetMs + hours * 3600000;
    timesheet.refresh();
    update();
  }

  function update() {
    const h = clock.offsetMs / 3600000;
    offsetOut.textContent = `Clock offset: ${h >= 0 ? '+' : ''}${h.toFixed(1)} h${h ? ' (simulated time)' : ''}`;
    const m = getMetrics();
    metricsOut.textContent = m
      ? [
          `Last result: ${m.kind}`,
          `Validate + save + verify: ${m.validateAndSaveMs.toFixed(1)} ms`,
          `Detection → saved: ${m.presentationToSavedMs.toFixed(0)} ms (includes simulated scanner delay)`,
          'Simulated timing only. Not a hardware measurement.',
        ].join('\n')
      : 'No scans yet.';
    let count = '—';
    try {
      count = String(store.load().length);
    } catch {
      count = 'unreadable';
    }
    dataOut.textContent = `Simulation sessions stored: ${count}\nStorage key: ${store.key}`;
    syncFaults();
  }

  const s = scanner.scenarios;
  const panel = h('div', { className: 'sim-panel', id: 'simPanel', hidden: true }, [
    h('h3', { textContent: 'Fictional badge' }),
    badgeSelect,
    h('h3', { textContent: 'Presentations' }),
    h('div', { className: 'sim-grid' }, [
      btn('Present badge', () => s.present(badge()), 'Normal presentation'),
      btn('Hold on reader', () => s.hold(badge()), 'Badge left in place; repeated reads'),
      btn('Present twice', () => s.doubleTap(badge()), 'Two presentations within the cooldown'),
      btn('Glare mid-read', () => s.glare(badge()), 'Read failures while badge stays in place'),
      btn('Blurry / dim', () => s.blurry(badge()), 'Simulated low confidence'),
      btn('Tilted', () => s.tilted(badge()), 'Simulated inconsistent frames'),
      btn('Name unreadable', () => s.missingName(badge())),
      btn('ID misread (O for 0)', () => s.invalidId(badge())),
      btn('Different name', () => s.nameMismatch(badge()), 'Known badge ID, different name'),
      btn('Removed too soon', () => s.abandoned()),
    ]),
    h('h3', { textContent: 'Scanner' }),
    h('div', { className: 'sim-row' }, [btn('Connect', () => scanner.connect()), btn('Disconnect', () => scanner.disconnect())]),
    h('h3', { textContent: 'Clock' }),
    h('div', { className: 'sim-row' }, [btn('+1 h', () => shift(1)), btn('+8 h', () => shift(8)), btn('+15 h', () => shift(15)), btn('Reset', () => shift(null))]),
    offsetOut,
    h('h3', { textContent: 'Storage faults' }),
    h('div', { className: 'sim-row' }, [
      faultBtn('None', 'none'),
      faultBtn('Next write: full', 'full-once'),
      faultBtn('Next write: unverified', 'verify-once'),
      faultBtn('Unavailable', 'unavailable'),
    ]),
    h('h3', { textContent: 'Simulation data' }),
    h('div', { className: 'sim-row' }, [
      btn('Clear simulation records', () => {
        if (confirm('Delete all SIMULATION sessions? Real attendance is stored separately and is not affected.')) {
          store._backend().removeItem(store.key);
          timesheet.refresh();
          update();
        }
      }),
    ]),
    dataOut,
    h('h3', { textContent: 'Timing' }),
    metricsOut,
  ]);

  const toggle = h('button', {
    className: 'sim-toggle',
    type: 'button',
    ariaExpanded: 'false',
    on: {
      click: () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
        update();
      },
    },
  });
  toggle.innerHTML = '<svg aria-hidden="true"><use href="#i-settings"/></svg>';
  toggle.append('Simulator');

  document.body.append(h('div', { className: 'sim-dock' }, [panel, toggle]));
  refreshMetrics(update);
  update();
}
