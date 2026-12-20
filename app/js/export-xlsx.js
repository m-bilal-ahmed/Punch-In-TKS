/**
 * Excel export: one row per attendance session, exactly four columns.
 *
 *   Employee Name | Badge ID | Check-In | Check-Out
 *
 *  - Name and badge ID are text cells (badge IDs keep leading zeros and use the
 *    "@" text format so later editing in Excel keeps them as text).
 *  - Check-In / Check-Out are genuine Excel date-time serial numbers in the
 *    terminal's local time, formatted with seconds. Empty when not recorded.
 *  - Cells are never written as formulas. As defence in depth, text that
 *    begins with a formula trigger character is prefixed with an apostrophe.
 *  - The workbook is generated in memory by SheetJS (bundled locally);
 *    stored records are only read, never changed.
 */

export const COLUMNS = Object.freeze(['Employee Name', 'Badge ID', 'Check-In', 'Check-Out']);
export const DATETIME_FORMAT = 'mm/dd/yyyy hh:mm:ss AM/PM';

const FORMULA_TRIGGER = /^[=+\-@\t\r\n]/u;

export function safeText(value) {
  const text = String(value);
  return FORMULA_TRIGGER.test(text) ? `'${text}` : text;
}

/** Excel serial date (1900 date system) representing the local wall-clock time of `iso`. */
export function excelSerial(iso) {
  const d = new Date(iso);
  const wallClockAsUtc = Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  );
  return wallClockAsUtc / 86400000 + 25569;
}

/**
 * @param {object} XLSX     the SheetJS module
 * @param {Array} sessions  stored sessions (not modified)
 * @param {{ sheetName?: string }} [options]
 */
export function buildWorkbook(XLSX, sessions, { sheetName = 'Attendance' } = {}) {
  const rows = [...sessions].sort((a, b) => Date.parse(a.checkIn) - Date.parse(b.checkIn));
  const ws = {};

  COLUMNS.forEach((title, c) => {
    ws[XLSX.utils.encode_cell({ r: 0, c })] = { t: 's', v: title };
  });

  let longestName = COLUMNS[0].length;
  rows.forEach((s, i) => {
    const r = i + 1;
    const name = safeText(s.name);
    longestName = Math.max(longestName, [...name].length);
    ws[XLSX.utils.encode_cell({ r, c: 0 })] = { t: 's', v: name };
    ws[XLSX.utils.encode_cell({ r, c: 1 })] = { t: 's', v: safeText(s.badgeId), z: '@' };
    ws[XLSX.utils.encode_cell({ r, c: 2 })] = { t: 'n', v: excelSerial(s.checkIn), z: DATETIME_FORMAT };
    if (s.checkOut) {
      ws[XLSX.utils.encode_cell({ r, c: 3 })] = { t: 'n', v: excelSerial(s.checkOut), z: DATETIME_FORMAT };
    }
  });

  const lastRow = rows.length; // zero-based index of last data row (header is row 0)
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: COLUMNS.length - 1 } });
  ws['!cols'] = [
    { wch: Math.min(Math.max(longestName + 2, 18), 48) },
    { wch: 12 },
    { wch: 24 },
    { wch: 24 },
  ];
  ws['!autofilter'] = { ref: `A1:D${lastRow + 1}` };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  wb.Props = { Title: 'Attendance' };
  return wb;
}

/** e.g. attendance_2026-12-19_1542.xlsx (local date and time of export). */
export function exportFilename(date = new Date(), { simulation = false } = {}) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}`;
  return `${simulation ? 'SIMULATION_' : ''}attendance_${stamp}.xlsx`;
}
