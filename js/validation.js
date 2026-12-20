/**
 * Validation of optically captured fields.
 *
 * Principles:
 *  - Badge IDs are strings. Leading zeros are significant and preserved.
 *  - Nothing is guessed or corrected (no O→0, no spelling fixes, no case changes).
 *  - Only harmless whitespace is tidied: trimmed and collapsed to single spaces.
 *  - Anything incomplete, unclear or out of format is rejected for a rescan.
 */

/** Rejection reasons understood by the interface. */
export const Reason = Object.freeze({
  INCOMPLETE: 'incomplete',
  INVALID_ID: 'invalid-id',
  INVALID_NAME: 'invalid-name',
  LOW_CONFIDENCE: 'low-confidence',
  INCONSISTENT: 'inconsistent',
  NAME_MISMATCH: 'name-mismatch',
});

/** Letters (any script), combining marks, spaces, apostrophes, hyphens, periods. */
const NAME_SHAPE = /^\p{L}[\p{L}\p{M} '’.\-]*[\p{L}\p{M}.]$/u;

/**
 * Compile the configured badge ID pattern, always anchored to the full value.
 * Throws on an invalid pattern so misconfiguration is caught at startup.
 */
export function compileIdPattern(source) {
  if (typeof source !== 'string' || source.length === 0) {
    throw new Error('badge.idPattern must be a non-empty string');
  }
  const body = source.replace(/^\^/, '').replace(/\$$/, '');
  return new RegExp(`^(?:${body})$`, 'u');
}

/** Collapse whitespace runs and trim. Does not alter any visible character. */
export function tidy(value) {
  return value.replace(/\s+/gu, ' ').trim();
}

/**
 * Comparison key for names: ignores case, spacing and punctuation only.
 * Used to detect a known badge ID appearing with a materially different name.
 */
export function nameKey(name) {
  return name
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[\s.\-'’]+/gu, ' ')
    .trim();
}

/**
 * Validate one recognition result.
 *
 * @param {{ name?: unknown, badgeId?: unknown, confidence?: number|null, agreeingFrames?: number|null }} result
 * @param {{ idPattern: RegExp, nameMinLength: number, nameMaxLength: number,
 *           minConfidence: number, minAgreeingFrames: number,
 *           requireConfidence?: boolean, requireFrames?: boolean }} rules
 * @returns {{ ok: true, name: string, badgeId: string } | { ok: false, reason: string }}
 */
export function validateScan(result, rules) {
  const rawName = typeof result?.name === 'string' ? tidy(result.name) : '';
  const rawId = typeof result?.badgeId === 'string' ? result.badgeId.trim() : '';

  if (!rawName || !rawId) return { ok: false, reason: Reason.INCOMPLETE };

  if (rules.requireConfidence || typeof result.confidence === 'number') {
    const c = result.confidence;
    if (typeof c !== 'number' || !Number.isFinite(c) || c < rules.minConfidence) {
      return { ok: false, reason: Reason.LOW_CONFIDENCE };
    }
  }

  if (rules.requireFrames || typeof result.agreeingFrames === 'number') {
    const f = result.agreeingFrames;
    if (typeof f !== 'number' || f < rules.minAgreeingFrames) {
      return { ok: false, reason: Reason.INCONSISTENT };
    }
  }

  if (!rules.idPattern.test(rawId)) return { ok: false, reason: Reason.INVALID_ID };

  const length = [...rawName].length;
  if (length < rules.nameMinLength || length > rules.nameMaxLength || !NAME_SHAPE.test(rawName)) {
    return { ok: false, reason: Reason.INVALID_NAME };
  }

  return { ok: true, name: rawName, badgeId: rawId };
}
