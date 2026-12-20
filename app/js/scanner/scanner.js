/**
 * Scanner adapter contract.
 *
 * The kiosk never talks to hardware directly. Each adapter turns its input
 * source into these normalised events, passed to `emit`:
 *
 *   { type: 'status', online: boolean, label: string, tone: 'ok'|'pending'|'sim'|'off' }
 *   { type: 'presence' }                              a badge has been placed (if detectable)
 *   { type: 'reading' }                               recognition in progress
 *   { type: 'result', name, badgeId, confidence?, agreeingFrames? }
 *   { type: 'unreadable', reason }                    a read failed; NOT the same as removal
 *   { type: 'removed' }                               the badge has left the reader (if detectable)
 *
 * Only two printed fields ever leave an adapter: name and badge ID. Images,
 * raw recognised text and every other printed field stay inside the adapter,
 * in memory, and are discarded immediately.
 *
 * This application never uses RFID, NFC, contactless chips or any electronic
 * credential. Adapters must read printed information optically only.
 *
 * Adapter shape:
 *   {
 *     id: string,
 *     simulated: boolean,
 *     capabilities: { reportsPresence, reportsRemoval, providesConfidence, multiFrame },
 *     start(emit): void,
 *     stop(): void,
 *   }
 */

import { createNoScanner } from './none.js';
import { createStructuredTextScanner } from './structured-text.js';
import { createCameraOcrScanner } from './camera-ocr.js';

/**
 * Build the adapter named in the configuration.
 * The simulator is loaded separately by app.js and only in simulation mode.
 */
export function createProductionScanner(config, deps) {
  switch (config.scanner.adapter) {
    case 'none':
      return createNoScanner();
    case 'structured-text':
      return createStructuredTextScanner(config.scanner.structuredText, deps);
    case 'camera-ocr':
      return createCameraOcrScanner();
    case 'simulator':
      throw new Error('The simulator adapter requires mode: "simulation" (see config/simulation.config.js).');
    default:
      throw new Error(`Unknown scanner adapter "${config.scanner.adapter}".`);
  }
}
