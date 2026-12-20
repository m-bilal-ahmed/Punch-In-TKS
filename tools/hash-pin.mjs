#!/usr/bin/env node
/**
 * Generate the `admin.pin` value for config/kiosk.config.js.
 *
 *   npm run hash-pin -- 4826
 *
 * Prints an object to paste into the config. The PIN itself is not stored.
 * Reminder: a client-side PIN only discourages casual access.
 */
import { randomBytes } from 'node:crypto';
import { hashPin } from '../app/js/pin.js';

const pin = process.argv[2];
if (!pin || !/^\d{4,12}$/.test(pin)) {
  console.error('Usage: npm run hash-pin -- <4 to 12 digit PIN>');
  process.exit(1);
}
const salt = randomBytes(12).toString('base64url');
const hash = await hashPin(salt, pin);
console.log(`pin: { salt: '${salt}', hash: '${hash}' },`);
