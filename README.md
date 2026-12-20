# Punch-In-TKS — Local Optical Attendance Terminal

A local-only attendance terminal for a control room.

**Present badge → check in → present badge again → check out.**

The terminal records the **printed** employee name and badge ID, plus check-in and check-out timestamps. It can export those records to Excel. It does nothing else.

- No roster, registration, identity verification or employee directory. Badges the terminal has never seen are accepted.
- No RFID, NFC, contactless chips, electronic credentials or access-control integration. The terminal reads printed information only.
- No cloud, no external requests, no analytics. It runs entirely offline from `127.0.0.1`.

> **This is an attendance log, not an identity or access-control system.** Optical recognition cannot guarantee who presented a badge, and it cannot eliminate every misread.

---

## Status at a glance

| Area | Status |
|---|---|
| Kiosk interface, all states, responsive layout, reduced motion | **Implemented**, visually checked in Chromium |
| Attendance logic (sessions, overnight shifts, duplicates, missed check-outs) | **Implemented**, automated tests |
| Storage (localStorage, verified writes, failure handling, single window) | **Implemented**, automated and browser tests |
| Excel export (SheetJS 0.20.3, bundled) | **Implemented**, verified with an independent reader (openpyxl) |
| Live attendance timesheet on the dashboard | **Implemented**, updates after every check-in and check-out |
| Simulated scanner and development tools | **Simulated**: fictional data only, development use |
| Structured-text scanner adapter (keyboard-style output) | **Implemented, NOT verified with real hardware** |
| Camera OCR adapter (Tesseract.js) | **Pending**: interface designed, not implemented |
| Physical optical scanner | **Pending**: model not yet chosen, nothing integrated or tested |

---

## Requirements

- **Node.js 18 or later.** It is used only to serve static files and needs no `npm install`. The project has no npm dependencies.
- **A Chromium-based browser** (Chrome or Edge), recommended for the kiosk.

## Start

```bash
npm start
```

Open **http://127.0.0.1:8765/**.

Always use exactly this address. Browser storage belongs to an *origin* (scheme + host + port). `localhost:8765` or a different port would show an empty history, so the server redirects `localhost` to `127.0.0.1`.

### Full-screen kiosk (optional)

```bash
# macOS
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --kiosk --app=http://127.0.0.1:8765/
# Windows
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --app=http://127.0.0.1:8765/
```

Use the same browser profile every time, because records live in that profile.

### Simulation mode (development only)

```bash
npm run simulate        # http://127.0.0.1:8766/
```

Simulation needs this dedicated command and the dedicated `config/simulation.config.js`. A URL parameter cannot turn it on.

It runs on a **different port**, which is a different browser origin, and uses a **different storage key**. Simulated records therefore can never mix with real ones. A violet "Simulation" banner is always shown, and exported files are prefixed `SIMULATION_`.

The **Simulator** button in the banner opens these tools:
- Present a fictional badge.
- Leave a badge on the reader; glare during reading; present twice.
- Blurry, dim or tilted outcomes; unreadable name; misread ID; different name for a known ID; badge removed too soon.
- Connect or disconnect the scanner.
- Shift the clock (+1 h, +8 h, +15 h) to test overnight shifts. To test maximum shifts, set `attendance.maxShiftHours` in `config/simulation.config.js`; it is `null` (off) by default.
- Inject storage faults (full, unverifiable write, unavailable).
- Clear simulation records; view timing readouts.

**Public demo:** https://m-bilal-ahmed.github.io/Punch-In-TKS/ (simulation only).
- `.github/workflows/deploy-demo.yml` rebuilds and republishes it on every push to `main`, using `npm run build:demo`.
- It requires Settings → Pages → Source → **GitHub Actions**.
- Each visitor's records stay in their own browser.

---

## How it works

### Dashboard

- **Left, about a quarter of the width:** the scanning terminal. It holds the scanner status, live clock, date, scan prompt and every scanning and feedback state.
- **Right:** the attendance timesheet, permanently visible. It has one row per session, the most recent first, and the same four columns as the Excel export.
  - It updates the moment a check-in or check-out is saved, and the changed row glows briefly in green (in) or blue (out).
  - It scrolls on its own, with the column headers pinned.
  - It shows up to 500 rows. The export always includes everything.
- **Below about 960 px wide** (tablets in portrait, phones), the terminal stacks above the timesheet.

> **Privacy trade-off (deliberate choice):** anyone standing at the terminal can see the names, badge IDs and times of recent sessions. Position the screen accordingly.

### Employee flow

The employee needs no mouse, keyboard or touch.

1. Ready: *"Present your badge"*.
2. Badge detected, then reading. These appear only if the scanner can report them.
3. The name and badge ID are validated.
4. The terminal decides between check-in and check-out from **its own history only**.
5. The record is saved **and read back**. A confirmation appears only after that succeeds.
6. The confirmation shows name, badge ID, Checked in / Checked out and the local time with seconds.
7. After about 3 seconds, the screen returns to ready on its own.

Error states:
- **Unable to read badge**: the scan was incomplete, the wrong format or unclear. Nothing is recorded.
- **Please scan again**: the badge ID is known, but the name differs from the earlier record.
- **Scanner unavailable**
- **Unable to save attendance**

Every state uses **text and an icon**, not colour alone. Movement is subtle and is switched off when the system asks for reduced motion.

### Attendance rules

Each record is one **session**:

```json
{ "name": "Alex Morgan", "badgeId": "001284", "checkIn": "2026-12-19T13:00:24.000Z", "checkOut": null }
```

- If the badge has no open session, a new session starts with a check-in timestamp.
- If the badge has an open session, that session receives its check-out timestamp.
- Completed sessions are never modified. Every later scan starts and completes new sessions.
- Sessions are keyed only by badge ID, never by date, so **shifts crossing midnight close normally**.
- Timestamps are stored in UTC (ISO 8601, whole seconds) and shown in local time with seconds.
- Badge IDs are strings, so leading zeros are preserved: `001284` ≠ `1284`.

### Duplicate protection

One physical presentation produces exactly one event.

- **Scanners that report badge removal** (simulator; future camera OCR): after a recorded scan, the terminal accepts nothing more until the badge has been removed. A failed read is **never** treated as removal, so glare on a badge left in place cannot cause a second event.
- **Every scanner**: a per-badge cooldown, `attendance.duplicateCooldownSeconds` (default 15 s). A repeat within this window shows *"Already checked in/out"* and writes nothing.

### Missed check-outs

`attendance.maxShiftHours` is **`null` (disabled) by default**, because the company's shift policy is not yet confirmed. With it disabled, the next scan always completes an open session, however long ago it started.

When it is set (for example to `14`) and an open session is older than the limit:
- The open session is **kept unchanged, with no check-out**.
- The scan **starts a new session** (check-in). The employee sees *"Your previous check-in has no check-out recorded."*
- The timesheet marks the old session **"No check-out recorded"**, and its Check-Out cell in Excel stays **empty**.
- **A check-out time is never invented, estimated or backdated.**

### Validation

There is no roster, so these checks reduce misreads instead:
- A name and a badge ID are both required.
- The badge ID must match `badge.idPattern` (always matched against the whole value).
- Names may contain letters (any script), spaces, apostrophes, hyphens and periods. Digits and symbols are rejected.
- The OCR confidence must be at least `recognition.minConfidence` when the adapter reports confidence.
- With continuous camera input, `recognition.minAgreeingFrames` identical frames are required.
- **Nothing is guessed or corrected.** `0O1284` is rejected, not "fixed". Only surrounding and repeated spaces are tidied.
- A known badge ID with a **materially different name** asks for a rescan. Case, spacing and punctuation differences are not material. Legitimate name changes need a manual correction (see *Storage*).

---

## Configuration

`config/kiosk.config.js` is the production configuration, served as `/config.js`. Edit it, then reload the page.

| Setting | Default | Notes |
|---|---|---|
| `scanner.adapter` | `'none'` | `'none'`, `'structured-text'`, or `'camera-ocr'` (pending) |
| `scanner.structuredText.pattern` | `name\|badgeId` | Regex with named groups `name` and `badgeId` |
| `badge.idPattern` | `^\d{6}$` | **Fictional development placeholder.** Replace with the real printed format |
| `recognition.minConfidence` | `0.8` | For adapters that report confidence |
| `recognition.minAgreeingFrames` | `3` | For continuous camera input |
| `attendance.duplicateCooldownSeconds` | `15` | |
| `attendance.maxShiftHours` | `null` | Disabled until the policy is confirmed |
| `display.confirmationMs` | `3000` | |
| `display.locale`, `display.hour12` | `null` | System defaults |

An invalid configuration shows a "Configuration error" screen explaining what is wrong.

With `adapter: 'none'` the terminal shows **Scanner unavailable**. It never claims to be ready without a scanner.

---

## Connecting a physical optical scanner (when chosen)

Nothing below has been verified with hardware.

**First, confirm these:**
1. **Model and interface**: keyboard-style USB output, serial, vendor SDK, or a camera.
2. **Output**: recognised text, or images.
3. Whether it can report **badge placed and badge removed**.
4. The real **badge ID format** (length, characters, leading zeros) and the **name layout** on the badge.
5. That it reads **printed text only**: no RFID/NFC or credential reading.

**If the scanner outputs recognised text as keyboard input**, use the `structured-text` adapter:
1. Configure the scanner to output only the name and badge ID on one line, followed by Enter, for example `Alex Morgan|001284` or with a Tab between the fields.
2. Set `scanner.adapter: 'structured-text'` and adjust `structuredText.pattern` and `badge.idPattern`.
3. Reload. The status shows **"Awaiting scanner input"** and changes to **"Scanner active"** after the first well-formed line.
4. Test with fictional printed badges only.

How this adapter protects input:
- Input slower than `maxKeyIntervalMs` per character counts as human typing and is discarded.
- The raw line is discarded straight after parsing.
- This kind of scanner cannot report removal, so duplicates are blocked by the cooldown.

**If the scanner provides images, or a camera is used:** implement `app/js/scanner/camera-ocr.js` as described in that file.
- Use Tesseract.js, with the worker, WebAssembly core and language data **bundled under `app/vendor/`** and referenced by explicit local paths.
- Crop to the name and ID regions immediately. Process frames in memory and discard them.
- Show no preview unless a setup option explicitly enables one.
- Change `camera=()` to `camera=(self)` in `serve.mjs`.

**If the scanner uses an SDK or serial connection:** write an adapter that emits the events in `app/js/scanner/scanner.js`. A tiny local bridge may be needed. It must stay on `127.0.0.1` and send only name and badge ID.

Only tested hardware counts as integrated.

---

## Excel export

Click the **Excel icon** in the top-right corner. The `.xlsx` file downloads immediately, with no dialog or PIN, and a short notice confirms it.

| Employee Name | Badge ID | Check-In | Check-Out |
|---|---|---|---|
| Alex Morgan | 001284 | 12/19/2026 08:00:24 AM | 12/19/2026 04:00:38 PM |
| Jordan Lee | 002156 | 12/19/2026 09:15:12 AM | |

*(Fictional example.)*

- There are exactly these four columns, with one row per **session**, in chronological order.
- Names and badge IDs are **text cells**, and badge IDs also use Excel's `@` text format, so leading zeros survive.
- Check-In and Check-Out are **real Excel date-time values**: local time, `mm/dd/yyyy hh:mm:ss AM/PM`. A missing check-out is an **empty** cell.
- No cell is ever written as a formula. Text starting with `= + - @` is prefixed with `'` as extra protection.
- The column widths are set and the header row has an autofilter.
  - *Bold header styling is not possible with the free SheetJS Community Edition.*
- The filename looks like `attendance_2026-12-19_1542.xlsx` (export date and time). Exporting **never changes or deletes** records.
- The workbook is generated in the browser by **SheetJS 0.20.3**, from the official distribution (`cdn.sheetjs.com`) and bundled at `app/vendor/sheetjs/xlsx.mjs`. Its SHA-256 is `1a0fb062ee9781b13f6687371b202aaefc53b6ce55b530c027e01f9c087b77db`. 0.20.3 includes the fixes for CVE-2023-30533 and CVE-2024-22363. The outdated npm-registry package is not used.

## Access to records

There is no PIN or login. The timesheet is on screen and the export is one click. Anyone with access to the terminal, or to the machine and its browser developer tools, can view and export the records. Control physical access to the terminal accordingly.

---

## Storage — limitations you must know

Records are stored in the browser's **localStorage**, under `tks.production.sessions.v1` on origin `http://127.0.0.1:8765`.

- They **survive** page refreshes, browser restarts and reboots, **if you use the same browser profile and the same origin**.
- They are **lost** if the browser's site data is cleared, the profile is deleted or reset, a different browser or profile is used, or a private or guest window is used.
- They are **not encrypted, not tamper-resistant and not backed up.** Anyone with access to the machine can read or change them.
- **localStorage is not suitable as the sole authoritative record** of critical corporate attendance. **Export to Excel regularly** and keep the exports somewhere managed.
- **Capacity.** Chromium allows roughly 5 million characters per origin, and one session takes about 120. That is roughly **40,000 sessions**; in testing, 20,000 sessions fit comfortably. When storage is full, the terminal shows **"Unable to save attendance"** and never confirms falsely. There is no automatic archiving: export, then clear old data manually (below).
- **Every write is verified.** The terminal re-reads the latest data, applies the change, writes it, reads it back and compares. Stored data it cannot understand is **never overwritten**.
- **Single window.** Only one window or tab per profile runs as the terminal (Web Locks API). Others show *"Terminal already open"* and take over if the first window closes.
- **Manual correction** (for example, a legitimate name change): only someone with machine access should do this, with an Excel export taken first.
  1. Open the browser's developer tools on the terminal (Application → Local Storage → `http://127.0.0.1:8765`).
  2. Edit or remove the `tks.production.sessions.v1` value.

  The application deliberately has no editing interface, and it never rewrites history on its own.

The storage module (`app/js/storage.js`) exposes only `load()` and `commit()`. A sturdier store can replace it later without changing the rest of the application.

## Privacy

- **Stored:** printed name, badge ID, check-in time, check-out time. **Nothing else.**
- **Never stored or logged:** badge images, camera frames, raw OCR or scanner text, and any other printed badge information.
- **No** cloud OCR, external APIs, CDNs, remote fonts, analytics, telemetry, facial recognition or biometrics.
- **No** RFID, NFC, USB, HID, serial or Bluetooth APIs are used; a test enforces this. The server's `Permissions-Policy` also denies camera, microphone, USB, HID, serial and Bluetooth.
- **Strict Content-Security-Policy** (`default-src 'self'`): the page *cannot* contact any other host.
- The server binds only to `127.0.0.1`, refuses other `Host` headers, and serves only files in `app/` plus the selected config. `.git`, `reference/`, `tests/`, `config/` and `tools/` are never reachable.
- Development and tests use **fictional names and IDs only**. Do not put real employee information in this repository, test fixtures or logs.
- The only font, Inter 4.1 (SIL OFL), is bundled at `app/fonts/`.

---

## Tests

```bash
npm test                          # 67 automated tests (Node's built-in test runner)
python3 tests/verify_xlsx.py      # independent workbook check with openpyxl (pip install openpyxl)
```

The tests cover:
- Attendance rules: first-time badges, alternating check-in/out, independent employees, repeat sessions, overnight shifts, maximum shift, duplicates, name mismatches, leading zeros, clock errors.
- Validation and the end-to-end kiosk state machine.
- Removal gating: a failed read is not treated as removal.
- Storage: persistence, full, unavailable, unverifiable and corrupt data.
- The structured-text adapter.
- Excel structure, types, formats and formula injection.
- Server isolation and headers.
- Static privacy guarantees.

Browser checks were run during development with headless Chromium and a fresh profile. They are not part of `npm test`. They covered:
- Every kiosk state.
- Responsive layouts from 390 px phones to a 1080×1920 portrait kiosk.
- Reduced motion.
- Restarting the browser with the same profile.
- Single-window takeover.
- Running offline with every non-localhost request blocked: no request was even attempted.
- Downloading the export from the browser and reading it back.

**Not tested:** any physical scanner; image-based OCR on tilted, blurry, dim or glare-affected badges. The simulator only reproduces the *outcomes* of those conditions. Image tests need the camera OCR adapter.

**Timing (measured, simulation only):** validate + save + read-back verify took **0–6 ms** with an empty store and **20–34 ms** with 20,000 stored sessions (headless Chromium on Apple silicon). From presentation to confirmation is about 0.7 s, and that is almost entirely the simulator's scripted delay. **These are not physical scanner measurements.**

---

## Repository structure

```
app/                       ← the only directory the server exposes
  index.html               kiosk page (inline SVG icon set)
  icon.svg
  css/kiosk.css
  fonts/                   Inter 4.1 variable font + licence
  vendor/sheetjs/          SheetJS 0.20.3 (xlsx.mjs) + licence
  js/
    app.js                 startup, configuration checks, wiring
    kiosk-controller.js    state machine (no DOM; tested in Node)
    attendance.js          session rules
    validation.js          field validation
    storage.js             localStorage store (load / commit)
    export-xlsx.js         four-column workbook
    timesheet.js           live timesheet pane, one-click Excel export
    ui.js  format.js  instance-lock.js  boot-check.js
    sim-panel.js           simulation tools (simulation mode only)
    scanner/
      scanner.js           adapter contract
      none.js              no scanner configured
      structured-text.js   keyboard-style text scanners (unverified)
      camera-ocr.js        pending
      simulator.js         simulated scanner (simulation mode only)
config/
  kiosk.config.js          production configuration
  simulation.config.js     development simulation configuration
reference/Attendance.html  sanitised original prototype (design history; not served)
tests/                     automated tests + openpyxl check
tools/build-demo.mjs       builds the public simulation demo
serve.mjs                  local static server (Node built-ins only)
```
