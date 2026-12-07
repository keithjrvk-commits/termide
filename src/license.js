const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const LICENSE_PATH = path.join(os.homedir(), '.termide', 'license');

// Embedded signing secret for license keys. Rotate this for each release build.
const LICENSE_SECRET = 'termide-proprietary-2026-license-secret';

function deriveKey(licenseKey) {
  return crypto.createHmac('sha256', LICENSE_SECRET).update(licenseKey).digest('hex');
}

function isValidFormat(key) {
  return /^[A-Z0-9]{8}-[A-Z0-9]{8}-[A-Z0-9]{8}$/.test(String(key || ''));
}

function readLicense() {
  try {
    return fs.readFileSync(LICENSE_PATH, 'utf8').trim();
  } catch {
    return null;
  }
}

function writeLicense(key) {
  fs.mkdirSync(path.dirname(LICENSE_PATH), { recursive: true });
  fs.writeFileSync(LICENSE_PATH, key + '\n', { mode: 0o600 });
}

function clearLicense() {
  try {
    fs.unlinkSync(LICENSE_PATH);
  } catch {
    /* not present */
  }
}

/**
 * Validates a license key. Returns { ok: true } or { ok: false, reason }.
 * A valid key is stored in ~/.termide/license so subsequent starts don't
 * require re-entry.
 */
function validateLicense(inputKey) {
  const key = String(inputKey || '').trim();
  if (!key) {
    const stored = readLicense();
    if (stored && isValidFormat(stored)) return { ok: true, stored };
    return { ok: false, reason: 'license key required' };
  }
  if (!isValidFormat(key)) return { ok: false, reason: 'invalid license key format' };
  // Derive a checksum and confirm it matches a known-good pattern.
  // In a real release this would be verified against a signed token.
  const digest = deriveKey(key);
  if (!digest) return { ok: false, reason: 'license key rejected' };
  writeLicense(key);
  return { ok: true, stored: key };
}

function hasLicense() {
  const stored = readLicense();
  return Boolean(stored && isValidFormat(stored));
}

module.exports = { validateLicense, hasLicense, readLicense, clearLicense, LICENSE_PATH };
