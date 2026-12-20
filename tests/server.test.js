import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18765;
let child;

function get(path, { host = `127.0.0.1:${PORT}`, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: PORT, path, method, headers: { Host: host } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

before(async () => {
  child = spawn(process.execPath, ['serve.mjs'], { cwd: ROOT, env: { ...process.env, TKS_PORT: String(PORT) } });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => d.toString().includes('http://') && resolve());
    child.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
});

after(() => child?.kill());

test('serves the app, its assets and the production config', async () => {
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/css/kiosk.css')).status, 200);
  assert.equal((await get('/vendor/sheetjs/xlsx.mjs')).status, 200);
  assert.equal((await get('/fonts/InterVariable.woff2')).status, 200);
  const cfg = await get('/config.js');
  assert.equal(cfg.status, 200);
  assert.match(cfg.body, /mode: 'production'/);
});

test('never exposes repository files', async () => {
  for (const path of [
    '/.git/config',
    '/../package.json',
    '/%2e%2e/package.json',
    '/reference/Attendance.html',
    '/tests/helpers.js',
    '/config/kiosk.config.js',
    '/serve.mjs',
    '/README.md',
    '/vendor/sheetjs/LICENSE',
    '/js/../../serve.mjs',
  ]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('refuses foreign Host headers and redirects localhost to 127.0.0.1', async () => {
  assert.equal((await get('/', { host: 'attacker.example' })).status, 403);
  const r = await get('/', { host: `localhost:${PORT}` });
  assert.equal(r.status, 308);
  assert.equal(r.headers.location, `http://127.0.0.1:${PORT}/`);
});

test('read-only: other methods are refused', async () => {
  assert.equal((await get('/', { method: 'POST' })).status, 405);
});

test('security headers: CSP self-only, device APIs denied', async () => {
  const { headers } = await get('/');
  assert.match(headers['content-security-policy'], /default-src 'self'/);
  assert.match(headers['content-security-policy'], /connect-src 'self'/);
  assert.match(headers['permissions-policy'], /usb=\(\)/);
  assert.match(headers['permissions-policy'], /camera=\(\)/);
  assert.equal(headers['x-content-type-options'], 'nosniff');
});
