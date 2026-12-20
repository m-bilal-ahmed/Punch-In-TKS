/**
 * Records panel and Excel export, behind the optional PIN gate.
 * Read-only: nothing here edits or deletes attendance.
 */

import { sessionStatus } from './attendance.js';
import { buildWorkbook, exportFilename } from './export-xlsx.js';

const $ = (id) => document.getElementById(id);
const MAX_ROWS = 300;

export function createAdmin({ store, config, fmt, now, pinGate, simulation, ui }) {
  const el = {
    openBtn: $('exportBtn'),
    pinDialog: $('pinDialog'),
    pinForm: $('pinForm'),
    pinInput: $('pinInput'),
    pinError: $('pinError'),
    pinCancel: $('pinCancel'),
    dialog: $('recordsDialog'),
    close: $('recordsClose'),
    sub: $('recordsSub'),
    rows: $('recordsRows'),
    empty: $('recordsEmpty'),
    note: $('recordsNote'),
    exportBtn: $('exportXlsx'),
  };

  const maxShiftMs = config.attendance.maxShiftHours != null ? config.attendance.maxShiftHours * 3600000 : null;
  let idleTimer = null;
  let sessionCount = 0;

  const isOpen = () => el.dialog.open || el.pinDialog.open;

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(closeAll, config.admin.idleCloseSeconds * 1000);
  }

  function closeAll() {
    clearTimeout(idleTimer);
    if (el.pinDialog.open) el.pinDialog.close();
    if (el.dialog.open) el.dialog.close();
  }

  function cell(text, className) {
    const td = document.createElement('td');
    if (className) td.className = className;
    if (text instanceof Node) td.append(text);
    else td.textContent = text;
    return td;
  }

  function tag(text, kind) {
    const span = document.createElement('span');
    span.className = `tag tag-${kind}`;
    span.textContent = text;
    return span;
  }

  function renderRecords() {
    let sessions;
    try {
      sessions = store.load();
    } catch (error) {
      el.rows.replaceChildren();
      el.empty.hidden = false;
      el.empty.textContent = 'Stored attendance data could not be read. Nothing has been changed.';
      el.sub.textContent = '';
      el.exportBtn.disabled = true;
      sessionCount = 0;
      return;
    }

    sessionCount = sessions.length;
    const status = sessionStatus(sessions, now(), maxShiftMs);
    const open = status.filter((s) => s === 'open').length;

    const order = sessions.map((_, i) => i).reverse().slice(0, MAX_ROWS);
    el.rows.replaceChildren(
      ...order.map((i) => {
        const s = sessions[i];
        const tr = document.createElement('tr');
        let out;
        if (s.checkOut) out = fmt.dateTime(s.checkOut);
        else if (status[i] === 'missing') out = tag('No check-out recorded', 'missing');
        else out = tag('On site', 'open');
        tr.append(cell(s.name, 'col-name'), cell(s.badgeId, 'col-id'), cell(fmt.dateTime(s.checkIn)), cell(out));
        return tr;
      }),
    );

    el.empty.hidden = sessions.length > 0;
    el.empty.textContent = 'No attendance has been recorded yet.';
    const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
    el.sub.textContent = `${plural(sessions.length, 'session')} · ${open.toLocaleString()} on site · Stored on this terminal${
      simulation ? ' (simulation)' : ''
    }`;
    el.note.textContent =
      sessions.length > MAX_ROWS
        ? `Showing the latest ${MAX_ROWS}. The export includes all ${sessions.length.toLocaleString()} sessions.`
        : 'Exporting never changes stored records.';
    el.exportBtn.disabled = sessions.length === 0;
  }

  function showRecords() {
    renderRecords();
    if (!el.dialog.open) el.dialog.showModal();
    el.close.focus();
    resetIdle();
  }

  function showPin() {
    el.pinInput.value = '';
    el.pinError.textContent = '';
    el.pinInput.removeAttribute('aria-invalid');
    el.pinDialog.showModal();
    el.pinInput.focus();
    resetIdle();
  }

  function open() {
    if (pinGate.enabled && !pinGate.isUnlocked()) showPin();
    else showRecords();
  }

  async function exportWorkbook() {
    el.exportBtn.disabled = true;
    try {
      const sessions = store.load();
      const XLSX = await import('../vendor/sheetjs/xlsx.mjs');
      const wb = buildWorkbook(XLSX, sessions, { sheetName: simulation ? 'Simulation' : 'Attendance' });
      const filename = exportFilename(new Date(now()), { simulation });
      XLSX.writeFile(wb, filename, { bookType: 'xlsx', compression: true });
      ui.toast(`Exported ${sessions.length.toLocaleString()} session${sessions.length === 1 ? '' : 's'} · ${filename}`);
    } catch (error) {
      ui.toast('Export failed. Attendance records were not changed.', { error: true });
    } finally {
      el.exportBtn.disabled = sessionCount === 0;
      resetIdle();
    }
  }

  el.openBtn.addEventListener('click', open);
  el.close.addEventListener('click', closeAll);
  el.exportBtn.addEventListener('click', exportWorkbook);
  el.pinCancel.addEventListener('click', closeAll);
  el.dialog.addEventListener('close', () => {
    clearTimeout(idleTimer);
    pinGate.touch();
  });
  el.dialog.addEventListener('click', (event) => {
    if (event.target === el.dialog) closeAll(); // backdrop click
  });
  for (const d of [el.dialog, el.pinDialog]) {
    d.addEventListener('pointerdown', resetIdle);
    d.addEventListener('keydown', resetIdle);
  }

  el.pinInput.addEventListener('input', () => {
    el.pinInput.value = el.pinInput.value.replace(/\D/g, '');
    el.pinInput.removeAttribute('aria-invalid');
    el.pinError.textContent = '';
  });

  el.pinForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = el.pinInput.value;
    if (!value) return;
    const result = await pinGate.verify(value);
    el.pinInput.value = '';
    if (result === 'ok') {
      el.pinDialog.close();
      showRecords();
      return;
    }
    el.pinInput.setAttribute('aria-invalid', 'true');
    el.pinError.textContent =
      result === 'locked'
        ? `Too many attempts. Try again in ${Math.ceil(pinGate.lockedForMs() / 1000)} seconds.`
        : 'Incorrect PIN.';
    el.pinInput.focus();
  });

  return { open, close: closeAll, isOpen, refresh: () => el.dialog.open && renderRecords() };
}
