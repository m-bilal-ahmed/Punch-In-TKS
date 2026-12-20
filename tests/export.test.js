/**
 * Excel export, generated with the bundled SheetJS build and read back.
 * An independent check with Python/openpyxl lives in tests/verify_xlsx.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as XLSX from '../app/vendor/sheetjs/xlsx.mjs';
import { COLUMNS, buildWorkbook, excelSerial, exportFilename, safeText } from '../app/js/export-xlsx.js';

export const FIXTURE = [
  { name: 'Jordan Lee', badgeId: '002156', checkIn: '2026-12-19T14:15:12.000Z', checkOut: null },
  { name: 'Alex Morgan', badgeId: '001284', checkIn: '2026-12-19T13:00:24.000Z', checkOut: '2026-12-19T21:00:38.000Z' },
  { name: 'Priya Natarajan', badgeId: '000417', checkIn: '2026-12-19T22:45:10.000Z', checkOut: '2026-12-20T07:15:42.000Z' },
];

function roundTrip(sessions) {
  const wb = buildWorkbook(XLSX, sessions);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  return { buf, ws: XLSX.read(buf, { type: 'buffer', cellNF: true, cellText: false }).Sheets.Attendance };
}

test('exactly four columns with the specified headers, one row per session', () => {
  const { ws } = roundTrip(FIXTURE);
  assert.deepEqual([ws.A1.v, ws.B1.v, ws.C1.v, ws.D1.v], COLUMNS);
  assert.equal(ws['!ref'], 'A1:D4');
  assert.equal(ws.E1, undefined);
});

test('rows are chronological; names and IDs are text; leading zeros preserved', () => {
  const { ws } = roundTrip(FIXTURE);
  assert.equal(ws.A2.v, 'Alex Morgan');
  assert.equal(ws.B2.t, 's');
  assert.equal(ws.B2.v, '001284');
  assert.equal(ws.B4.v, '000417');
  assert.equal(ws.B4.z, '@');
});

test('check-in/out are numeric Excel date-times with seconds; missing check-out is empty', () => {
  const { ws } = roundTrip(FIXTURE);
  assert.equal(ws.C2.t, 'n');
  assert.match(ws.C2.z, /ss/);
  assert.equal(ws.C2.v, excelSerial(FIXTURE[1].checkIn));
  assert.equal(ws.D3, undefined, 'Jordan has no check-out');
  // Overnight: check-out serial is on the next local day when local time crosses midnight.
  assert.ok(ws.D4.v > ws.C4.v);
});

test('excelSerial represents local wall-clock time', () => {
  const iso = '2026-12-19T13:00:24.000Z';
  const d = new Date(iso);
  const serial = excelSerial(iso);
  const days = Math.floor(serial);
  const secs = Math.round((serial - days) * 86400);
  assert.equal(Math.floor(secs / 3600), d.getHours());
  assert.equal(Math.floor((secs % 3600) / 60), d.getMinutes());
  assert.equal(secs % 60, d.getSeconds());
});

test('formula injection is neutralised and nothing is written as a formula', () => {
  assert.equal(safeText('=1+1'), "'=1+1");
  assert.equal(safeText('-2'), "'-2");
  assert.equal(safeText('@SUM'), "'@SUM");
  assert.equal(safeText('Alex Morgan'), 'Alex Morgan');
  const { ws } = roundTrip([{ name: '=HYPERLINK("http://example.invalid")', badgeId: '+123', checkIn: FIXTURE[0].checkIn, checkOut: null }]);
  assert.equal(ws.A2.f, undefined);
  assert.equal(ws.A2.t, 's');
  assert.ok(ws.A2.v.startsWith("'="));
  assert.ok(ws.B2.v.startsWith("'+"));
});

test('column widths and autofilter are set', () => {
  const wb = buildWorkbook(XLSX, FIXTURE);
  const ws = wb.Sheets.Attendance;
  assert.equal(ws['!cols'].length, 4);
  assert.equal(ws['!autofilter'].ref, 'A1:D4');
});

test('export does not modify the input sessions', () => {
  const copy = structuredClone(FIXTURE);
  buildWorkbook(XLSX, FIXTURE);
  assert.deepEqual(FIXTURE, copy);
});

test('filename includes the export date; simulation exports are labelled', () => {
  const d = new Date(2026, 11, 19, 15, 42);
  assert.equal(exportFilename(d), 'attendance_2026-12-19_1542.xlsx');
  assert.equal(exportFilename(d, { simulation: true }), 'SIMULATION_attendance_2026-12-19_1542.xlsx');
});

test('writes a sample workbook for the independent reader check', () => {
  const dir = process.env.TKS_XLSX_OUT ?? join(tmpdir(), 'tks-export-check');
  mkdirSync(dir, { recursive: true });
  const { buf } = roundTrip(FIXTURE);
  writeFileSync(join(dir, 'sample.xlsx'), buf);
  writeFileSync(
    join(dir, 'expected.json'),
    JSON.stringify(
      FIXTURE.map((s) => ({ ...s, localIn: localParts(s.checkIn), localOut: s.checkOut && localParts(s.checkOut) })).sort((a, b) =>
        a.checkIn.localeCompare(b.checkIn),
      ),
    ),
  );
  assert.ok(buf.length > 1000);
});

function localParts(iso) {
  const d = new Date(iso);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
}
