/**
 * Attendance terminal — entry point.
 *
 * Present badge → check in → present badge again → check out.
 * Everything runs locally in this browser. No network requests are made.
 */

import config from '../config.js';
import { compileIdPattern } from './validation.js';
import { LocalStorageSessionStore } from './storage.js';
import { KioskController } from './kiosk-controller.js';
import { createProductionScanner } from './scanner/scanner.js';
import { acquireInstanceLock } from './instance-lock.js';
import { createFormatter } from './format.js';
import { createUI, autoHideCursor, keepScreenAwake } from './ui.js';
import { createAdmin } from './admin.js';
import { createPinGate } from './pin.js';

const $ = (id) => document.getElementById(id);

/** Returns a list of human-readable configuration problems. */
function checkConfig(c) {
  const problems = [];
  if (!['production', 'simulation'].includes(c?.mode)) problems.push('mode must be "production" or "simulation".');
  const adapter = c?.scanner?.adapter;
  if (!['none', 'structured-text', 'camera-ocr', 'simulator'].includes(adapter)) problems.push(`Unknown scanner adapter "${adapter}".`);
  if (adapter === 'simulator' && c.mode !== 'simulation') problems.push('The simulator adapter is only allowed in simulation mode.');
  try {
    compileIdPattern(c?.badge?.idPattern);
  } catch (error) {
    problems.push(`badge.idPattern is invalid: ${error.message}`);
  }
  if (adapter === 'structured-text') {
    try {
      const src = c.scanner.structuredText.pattern;
      new RegExp(src, 'u');
      if (!src.includes('(?<name>') || !src.includes('(?<badgeId>')) problems.push('scanner.structuredText.pattern needs named groups "name" and "badgeId".');
    } catch (error) {
      problems.push(`scanner.structuredText.pattern is invalid: ${error.message}`);
    }
  }
  const max = c?.attendance?.maxShiftHours;
  if (max !== null && !(typeof max === 'number' && max > 0)) problems.push('attendance.maxShiftHours must be null or a positive number.');
  if (!(c?.attendance?.duplicateCooldownSeconds >= 0)) problems.push('attendance.duplicateCooldownSeconds must be zero or more.');
  const pin = c?.admin?.pin;
  if (pin !== null && !(pin && typeof pin.salt === 'string' && /^[0-9a-f]{64}$/.test(pin.hash))) {
    problems.push('admin.pin must be null or the object printed by "npm run hash-pin".');
  }
  return problems;
}

async function start({ ui, fmt, simulation, degradedLock }) {
  ui.hideOverlay();

  const clock = { offsetMs: 0, now: () => Date.now() + clock.offsetMs };
  const storageKey = `tks.${config.mode}.sessions.v1`;

  let storage = () => window.localStorage;
  let faults = null;
  let simModule = null;
  if (simulation) {
    simModule = await import('./sim-panel.js');
    const faulty = simModule.createFaultyStorage(() => window.localStorage);
    storage = faulty.storage;
    faults = faulty.faults;
  }
  const store = new LocalStorageSessionStore({ key: storageKey, storage });

  let admin = { isOpen: () => false, close() {}, refresh() {} };

  const scanner = simulation
    ? (await import('./scanner/simulator.js')).createSimulatedScanner()
    : createProductionScanner(config, { isInputBlocked: () => admin.isOpen() });

  const caps = scanner.capabilities;
  let lastMetrics = null;
  let onMetricsUpdate = () => {};

  const controller = new KioskController({
    store,
    now: clock.now,
    rules: {
      idPattern: compileIdPattern(config.badge.idPattern),
      nameMinLength: config.badge.nameMinLength,
      nameMaxLength: config.badge.nameMaxLength,
      minConfidence: config.recognition.minConfidence,
      minAgreeingFrames: config.recognition.minAgreeingFrames,
      requireConfidence: caps.providesConfidence,
      requireFrames: caps.multiFrame,
    },
    policy: {
      cooldownMs: config.attendance.duplicateCooldownSeconds * 1000,
      maxShiftMs: config.attendance.maxShiftHours != null ? config.attendance.maxShiftHours * 3600000 : null,
    },
    timing: { confirmationMs: config.display.confirmationMs, errorMs: config.display.errorMs },
    capabilities: caps,
    render: (view, data) => {
      ui.render(view, data);
      admin.refresh();
    },
    onMetrics: (m) => {
      lastMetrics = m;
      onMetricsUpdate();
    },
  });

  admin = createAdmin({
    store,
    config,
    fmt,
    now: clock.now,
    pinGate: createPinGate(config.admin.pin),
    simulation,
    ui,
  });

  controller.probeStorage();

  scanner.start((event) => {
    if (event.type === 'status') ui.setScanner(event);
    // An employee presenting a badge always takes priority over the records panel.
    if ((event.type === 'presence' || event.type === 'result') && admin.isOpen()) admin.close();
    controller.handle(event);
  });

  ui.startClock(clock.now);

  if (simulation) {
    simModule.mountSimulationPanel({
      scanner,
      clock,
      faults,
      store,
      admin,
      getMetrics: () => lastMetrics,
      refreshMetrics: (fn) => {
        onMetricsUpdate = fn;
      },
    });
  }

  if (degradedLock) {
    $('footerMeta').textContent = 'Single-window protection unavailable in this browser';
  }
}

function main() {
  const fmt = createFormatter(config?.display ?? {});
  const ui = createUI({ fmt });

  const problems = checkConfig(config);
  if (problems.length) {
    ui.showOverlay({ icon: 'i-alert', title: 'Configuration error', text: problems.join(' '), error: true });
    return;
  }

  const simulation = config.mode === 'simulation';
  $('terminalName').textContent = config.terminal.name;
  $('terminalLocation').textContent = config.terminal.location;
  document.title = simulation ? `Simulation · ${config.terminal.name}` : config.terminal.name;
  $('simBanner').hidden = !simulation;
  $('footerMeta').textContent = simulation ? 'Simulation · separate storage' : 'Offline · stored locally';

  autoHideCursor();
  keepScreenAwake();

  acquireInstanceLock(`tks-kiosk-${config.mode}`, {
    onBlocked: () =>
      ui.showOverlay({
        icon: 'i-window',
        title: 'Terminal already open',
        text: 'The attendance terminal is running in another window or tab. This window will take over automatically if the other one is closed.',
      }),
    onAcquired: ({ degraded }) => {
      start({ ui, fmt, simulation, degradedLock: degraded }).catch((error) => {
        ui.showOverlay({ icon: 'i-alert', title: 'Unable to start', text: error.message, error: true });
      });
    },
  });
}

main();
