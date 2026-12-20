/** Static privacy guarantees over the application source. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'app');

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else out.push(p);
  }
  return out;
}

const ownSource = files(APP)
  .filter((f) => /\.(js|html|css|svg)$/.test(f) && !f.includes(`${join('app', 'vendor')}`))
  .concat([join(ROOT, 'config', 'kiosk.config.js'), join(ROOT, 'config', 'simulation.config.js')]);

test('application source contains no external URLs (only the SVG XML namespace)', () => {
  for (const f of ownSource) {
    const text = readFileSync(f, 'utf8').replaceAll('http://www.w3.org/2000/svg', '');
    const hits = text.match(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
    assert.deepEqual(hits, [], relative(ROOT, f));
  }
});

test('no RFID/NFC, USB, HID, serial or Bluetooth APIs are used', () => {
  for (const f of ownSource) {
    const text = readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /NDEFReader|navigator\.(usb|hid|serial|bluetooth|nfc)\b/, relative(ROOT, f));
  }
});

test('no network, telemetry or logging calls in application code', () => {
  for (const f of ownSource.filter((p) => p.endsWith('.js'))) {
    const text = readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|console\.(log|info|debug|warn|error)/, relative(ROOT, f));
  }
});

test('bundled SheetJS makes no network requests', () => {
  const text = readFileSync(join(APP, 'vendor', 'sheetjs', 'xlsx.mjs'), 'utf8');
  assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
});

test('stored sessions contain only name, badge ID and timestamps', () => {
  const src = readFileSync(join(APP, 'js', 'attendance.js'), 'utf8');
  assert.match(src, /\{ name: scan\.name, badgeId: scan\.badgeId, checkIn: at, checkOut: null \}/);
});
