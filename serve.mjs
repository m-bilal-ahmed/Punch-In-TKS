#!/usr/bin/env node
/**
 * Minimal local static server for the attendance terminal.
 *
 *   npm start           → http://127.0.0.1:8765  (production configuration)
 *   npm run simulate    → http://127.0.0.1:8766  (development simulation; separate origin and storage)
 *
 * - Binds to 127.0.0.1 only. Requests for any other Host are refused (DNS-rebinding
 *   protection); "localhost" is redirected to 127.0.0.1 so the origin, and therefore
 *   the stored records, stay the same.
 * - Serves only files inside ./app with an allowlisted extension, plus the selected
 *   configuration at /config.js. Repository files (.git, reference/, tests/, config
 *   backups, etc.) are never reachable.
 * - No business logic, no APIs, no logging of request contents.
 * - Uses Node.js built-ins only.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, 'app');
const SIMULATION = process.argv.includes('--simulation');
const HOST = '127.0.0.1';
const DEFAULT_PORT = SIMULATION ? 8766 : 8765;
// The port is fixed in normal use. TKS_PORT exists only so automated tests can run in parallel.
const PORT = Number(process.env.TKS_PORT) || DEFAULT_PORT;
const CONFIG_FILE = join(HERE, 'config', SIMULATION ? 'simulation.config.js' : 'kiosk.config.js');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  // Deny every device API the kiosk does not need — USB, HID, serial and Bluetooth.
  // When a camera-based reader is adopted, change camera=() to camera=(self).
  // Web NFC has no Permissions-Policy token in Chromium; NFC is excluded by never using the API (see tests/privacy.test.js).
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), usb=(), hid=(), serial=(), bluetooth=(), payment=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store',
};

function send(res, status, body = '', headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

async function resolveFile(pathname) {
  if (pathname === '/' || pathname === '/index.html') return join(APP_ROOT, 'index.html');
  if (pathname === '/config.js') return CONFIG_FILE;

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.split('/').some((part) => part.startsWith('.'))) return null;
  if (!TYPES[extname(decoded).toLowerCase()]) return null;

  const full = normalize(join(APP_ROOT, decoded));
  if (!full.startsWith(APP_ROOT + sep)) return null;
  try {
    return (await stat(full)).isFile() ? full : null;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  const host = (req.headers.host ?? '').toLowerCase();
  if (host === `localhost:${PORT}`) {
    return send(res, 308, '', { Location: `http://${HOST}:${PORT}${req.url}` });
  }
  if (host !== `${HOST}:${PORT}`) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });

  let pathname;
  try {
    pathname = new URL(req.url, `http://${HOST}`).pathname;
  } catch {
    return send(res, 400, 'Bad request');
  }

  const file = await resolveFile(pathname);
  if (!file) return send(res, 404, 'Not found');

  try {
    const body = await readFile(file);
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': TYPES[extname(file).toLowerCase()] });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    send(res, 500, 'Server error');
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Is the terminal already running?`);
  } else {
    console.error(error.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const label = SIMULATION ? 'SIMULATION MODE (fictional data only)' : 'Attendance terminal';
  console.log(`${label} → http://${HOST}:${PORT}/`);
  console.log('Press Ctrl+C to stop.');
});
