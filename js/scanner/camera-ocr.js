/**
 * Camera-based local OCR adapter — NOT YET IMPLEMENTED.
 *
 * Intended design (for when a camera-based reader is chosen):
 *  - Tesseract.js with its worker, WebAssembly core and English language data
 *    bundled under app/vendor/ and referenced by explicit local paths
 *    (workerPath, corePath, langPath). No network access.
 *  - Frames are captured into an in-memory canvas, cropped to the configured
 *    name and badge-ID regions immediately, recognised, then discarded.
 *    Nothing is stored, logged or displayed. No live preview unless a setup
 *    option explicitly enables it.
 *  - Emits presence when the badge region becomes non-empty, 'result' only
 *    after `recognition.minAgreeingFrames` consecutive identical readings with
 *    confidence ≥ `recognition.minConfidence`, and 'removed' only after the
 *    badge region has been empty for several consecutive frames. A frame that
 *    fails to read is reported as 'unreadable' — never as removal.
 *  - capabilities: { reportsPresence: true, reportsRemoval: true,
 *                    providesConfidence: true, multiFrame: true }
 *  - The server's Permissions-Policy must then allow camera=(self).
 */
export function createCameraOcrScanner() {
  return {
    id: 'camera-ocr',
    simulated: false,
    capabilities: { reportsPresence: true, reportsRemoval: true, providesConfidence: true, multiFrame: true },
    start(emit) {
      emit({ type: 'status', online: false, label: 'Camera OCR not installed', tone: 'off' });
    },
    stop() {},
  };
}
