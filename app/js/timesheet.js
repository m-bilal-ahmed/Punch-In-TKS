/**
 * Attendance timesheet (right-hand pane) and one-click Excel export.
 * Read-only: nothing here edits or deletes attendance.
 */

import { sessionStatus } from './attendance.js';
import { buildWorkbook, exportFilename } from './export-xlsx.js';

const $ = (id) => document.getElementById(id);
const MAX_ROWS = 500;

export function createTimesheet({ store, config, fmt, now, simulation, ui }) {
  const el = {
    exportBtn: $('exportBtn'),
    scroll: $('sheetScroll'),
    rows: $('sheetRows'),
    sub: $('sheetSub'),
    empty: $('sheetEmpty'),
    emptyTitle: $('sheetEmptyTitle'),
    emptyText: $('sheetEmptyText'),
    note: $('sheetNote'),
  };

  const maxShiftMs = config.attendance.maxShiftHours != null ? config.attendance.maxShiftHours * 3600000 : null;
  const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let exporting = false;

  function dateTime(iso) {
    const wrap = document.createElement('span');
    wrap.className = 'dt';
    const time = document.createElement('span');
    time.className = 'dt-time';
    time.textContent = fmt.time(iso);
    const date = document.createElement('span');
    date.className = 'dt-date';
    date.textContent = fmt.date(iso);
    wrap.append(date, time);
    return wrap;
  }

  function tag(text, kind) {
    const span = document.createElement('span');
    span.className = `tag tag-${kind}`;
    span.textContent = text;
    return span;
  }

  function cell(content, className) {
    const td = document.createElement('td');
    if (className) td.className = className;
    if (content instanceof Node) td.append(content);
    else td.textContent = content;
    return td;
  }

  function showEmpty(title, text) {
    el.rows.replaceChildren();
    el.emptyTitle.textContent = title;
    el.emptyText.textContent = text;
    el.empty.hidden = false;
    el.note.hidden = true;
  }

  /**
   * Re-render from storage.
   * @param {{ freshBadge?: string, freshTone?: 'in'|'out' }} [highlight] row to briefly highlight
   */
  function refresh({ freshBadge = null, freshTone = null } = {}) {
    let sessions;
    try {
      sessions = store.load();
    } catch {
      el.sub.textContent = '';
      showEmpty('Records unavailable', 'Stored attendance data could not be read. Nothing has been changed.');
      return;
    }

    const status = sessionStatus(sessions, now(), maxShiftMs);
    const onSite = status.filter((s) => s === 'open').length;
    const n = sessions.length;
    el.sub.textContent = `${n.toLocaleString()} session${n === 1 ? '' : 's'} · ${onSite.toLocaleString()} on site${simulation ? ' · simulation' : ''}`;

    if (n === 0) {
      showEmpty('No attendance yet', 'Sessions appear here as badges are presented.');
      return;
    }
    el.empty.hidden = true;

    let freshIndex = -1;
    if (freshBadge) {
      for (let i = n - 1; i >= 0; i--) if (sessions[i].badgeId === freshBadge) { freshIndex = i; break; }
    }

    const order = [];
    for (let i = n - 1; i >= 0 && order.length < MAX_ROWS; i--) order.push(i);

    el.rows.replaceChildren(
      ...order.map((i) => {
        const s = sessions[i];
        const tr = document.createElement('tr');
        if (i === freshIndex) tr.className = `is-fresh is-fresh-${freshTone ?? 'in'}`;
        let out;
        if (s.checkOut) out = dateTime(s.checkOut);
        else if (status[i] === 'missing') out = tag('No check-out recorded', 'missing');
        else out = tag('On site', 'open');
        tr.append(cell(s.name, 'col-name'), cell(s.badgeId, 'col-id'), cell(dateTime(s.checkIn)), cell(out));
        return tr;
      }),
    );

    el.note.hidden = n <= MAX_ROWS;
    el.note.textContent = `Showing the latest ${MAX_ROWS.toLocaleString()} of ${n.toLocaleString()} sessions. The Excel export includes all of them.`;

    // Bring the row that just changed into view (check-outs can update an older row).
    const fresh = el.rows.querySelector('.is-fresh');
    if (fresh && el.scroll.scrollHeight > el.scroll.clientHeight) {
      fresh.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }

  /** One click → immediate .xlsx download. Stored records are only read. */
  async function exportWorkbook() {
    if (exporting) return;
    exporting = true;
    try {
      const sessions = store.load();
      const XLSX = await import('../vendor/sheetjs/xlsx.mjs');
      const wb = buildWorkbook(XLSX, sessions, { sheetName: simulation ? 'Simulation' : 'Attendance' });
      const filename = exportFilename(new Date(now()), { simulation });
      XLSX.writeFile(wb, filename, { bookType: 'xlsx', compression: true });
      ui.toast(`Downloaded ${sessions.length.toLocaleString()} session${sessions.length === 1 ? '' : 's'} · ${filename}`);
    } catch {
      ui.toast('Export failed. Attendance records were not changed.', { error: true });
    } finally {
      exporting = false;
    }
  }

  el.exportBtn.addEventListener('click', exportWorkbook);

  // "On site" vs "No check-out recorded" depends on elapsed time when a maximum shift is set.
  if (maxShiftMs != null) setInterval(() => refresh(), 60000);

  return { refresh };
}
