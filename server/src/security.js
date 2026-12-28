import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import db, { DATA_DIR } from './db/adapter.js';

const ENC_PREFIX = 'enc:v1:';
const KEY_FILE = path.join(DATA_DIR, '.secret.key');
let cachedKeyBuf = null;

/**
 * Resolves a 32-byte AES-256 key from MOONLIT_ENCRYPTION_KEY env or a persisted
 * DATA_DIR/.secret.key file (created with 0600 permissions on first use).
 */
export function getMasterEncryptionKey() {
  if (cachedKeyBuf) return cachedKeyBuf;
  const envKey = String(process.env.MOONLIT_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    cachedKeyBuf = crypto.createHash('sha256').update(envKey, 'utf8').digest();
    return cachedKeyBuf;
  }
  try {
    if (fs.existsSync(KEY_FILE)) {
      const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedKeyBuf = Buffer.from(hex, 'hex');
        return cachedKeyBuf;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
    cachedKeyBuf = generated;
    return cachedKeyBuf;
  } catch {
    // Fallback deterministic runtime key if filesystem is read-only
    cachedKeyBuf = crypto.createHash('sha256').update(`moonlit-fallback-${DATA_DIR}`).digest();
    return cachedKeyBuf;
  }
}

export function encryptSecret(plaintext, keyOverride = null) {
  const raw = String(plaintext ?? '');
  if (!raw) return '';
  if (raw.startsWith(ENC_PREFIX)) return raw;
  const key = keyOverride || getMasterEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored, keyOverride = null) {
  const raw = String(stored ?? '');
  if (!raw) return '';
  if (!raw.startsWith(ENC_PREFIX)) {
    // Backward compatibility for existing plaintext secrets prior to v6 encryption
    return raw;
  }
  const parts = raw.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) return '';
  try {
    const key = keyOverride || getMasterEncryptionKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const ciphertext = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function isEncryptedSecret(val) {
  return typeof val === 'string' && val.startsWith(ENC_PREFIX);
}

/**
 * Rotates the persisted encryption key and re-encrypts all integration secrets atomically.
 */
export async function rotateMasterEncryptionKey(secretKeySet) {
  if (process.env.MOONLIT_ENCRYPTION_KEY) {
    throw new Error('Cannot auto-rotate MOONLIT_ENCRYPTION_KEY set via environment variable.');
  }
  const oldKey = getMasterEncryptionKey();
  const newKey = crypto.randomBytes(32);
  let rotatedSettings = 0;
  let rotatedInstances = 0;

  await db.transaction(async (tx) => {
    const rows = await tx.all('SELECT key, value FROM integration_settings');
    for (const r of rows) {
      if (!secretKeySet.has(r.key) || !r.value) continue;
      const plain = decryptSecret(r.value, oldKey);
      if (!plain) continue;
      const reEncrypted = encryptSecret(plain, newKey);
      await tx.run(
        `UPDATE integration_settings SET value = ?, updated_at = datetime('now') WHERE key = ?`,
        reEncrypted,
        r.key
      );
      rotatedSettings += 1;
    }

    if (await tx.tableExists('integration_instances')) {
      const instRows = await tx.all('SELECT id, credentials_enc FROM integration_instances');
      for (const inst of instRows) {
        if (!inst.credentials_enc) continue;
        const plain = decryptSecret(inst.credentials_enc, oldKey);
        if (!plain) continue;
        const reEncrypted = encryptSecret(plain, newKey);
        await tx.run(
          `UPDATE integration_instances SET credentials_enc = ?, updated_at = datetime('now') WHERE id = ?`,
          reEncrypted,
          inst.id
        );
        rotatedInstances += 1;
      }
    }
  });

  fs.writeFileSync(KEY_FILE, newKey.toString('hex'), { mode: 0o600 });
  cachedKeyBuf = newKey;
  return { ok: true, rotatedSettings, rotatedInstances, rotatedAt: new Date().toISOString() };
}

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  '0.0.0.0',
  '[::]',
  '::',
]);

/**
 * Validates outbound integration URLs against SSRF vectors while permitting homelab LAN servers.
 * Blocks non-http(s) protocols, embedded URL credentials, cloud metadata IPs, and IPv4/IPv6 link-local addresses.
 */
export function validateOutboundUrl(rawUrl, fieldName = 'url') {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  if (/[\r\n\t\0]/.test(clean)) {
    throw new Error(`Invalid control characters in ${fieldName}.`);
  }
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error(`Invalid URL format for ${fieldName}. Use http:// or https://.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid URL protocol for ${fieldName}. Only http:// and https:// are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Embedded credentials in ${fieldName} are not allowed. Use the dedicated token/API key field.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    BLOCKED_METADATA_HOSTS.has(host) ||
    /^169\.254\./.test(host) ||
    /^fe80:/i.test(host) ||
    /^\[fe80:/i.test(host) ||
    /^fd00:ec2::254$/i.test(host) ||
    /^\[fd00:ec2::254\]$/i.test(host)
  ) {
    throw new Error(`Blocked restricted cloud metadata / link-local address in ${fieldName}.`);
  }
  return clean.replace(/\/+$/, '');
}

/**
 * Timing-safe constant-length string comparison for secrets and webhook tokens.
 */
export function timingSafeCompare(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Deduplicates webhook deliveries within a replay window (default 10 minutes).
 */
export async function checkAndRecordWebhookReplay(provider, eventPayload, ttlSec = 600) {
  const digest = crypto
    .createHash('sha256')
    .update(`${provider}:${typeof eventPayload === 'string' ? eventPayload : JSON.stringify(eventPayload || {})}`)
    .digest('hex');
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + ttlSec * 1000).toISOString();

  await db.run('DELETE FROM webhook_events WHERE expires_at < ?', nowIso).catch(() => {});
  const existing = await db.get(
    'SELECT fingerprint, received_at FROM webhook_events WHERE fingerprint = ? AND expires_at >= ?',
    digest,
    nowIso
  );
  if (existing) {
    return { replay: true, fingerprint: digest, firstSeenAt: existing.received_at };
  }
  await db.run(
    `INSERT INTO webhook_events (fingerprint, provider, received_at, expires_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(fingerprint) DO UPDATE SET received_at = excluded.received_at, expires_at = excluded.expires_at`,
    digest,
    provider,
    nowIso,
    expiresIso
  );
  return { replay: false, fingerprint: digest };
}

/**
 * Protects cookie-authenticated state-changing endpoints against cross-origin CSRF.
 */
export function createOriginGuardMiddleware(extraOrigins = new Set()) {
  const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  return function originGuard(req, res, next) {
    if (!MUTATING.has(req.method)) return next();
    if (!req.path.startsWith('/api/')) return next();
    // Webhooks authenticate via dedicated secret tokens rather than browser session cookies
    if (req.path.startsWith('/api/webhooks/')) return next();

    const origin = req.headers.origin;
    if (!origin) return next(); // Same-origin or non-browser client without Origin header

    try {
      const parsed = new URL(origin);
      const reqHost = String(req.headers.host || '').toLowerCase();
      const isSameHost = reqHost && parsed.host.toLowerCase() === reqHost;
      const isLocalDev =
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:');
      if (isSameHost || isLocalDev || extraOrigins.has(origin)) {
        return next();
      }
    } catch {
      // malformed Origin
    }
    return res.status(403).json({ error: 'Cross-origin state-changing request rejected.' });
  };
}

/**
 * Encrypts a JSON backup payload with a user-chosen passphrase using scrypt + AES-256-GCM.
 */
export function encryptBackupPayload(jsonText, passphrase) {
  const pass = String(passphrase || '');
  if (pass.length < 8) {
    throw new Error('Backup encryption passphrase must be at least 8 characters.');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(pass, salt, 32, { N: 16384, r: 8, p: 1 });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(jsonText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    format: 'moonlit-anime-encrypted-backup',
    schemaVersion: '6.0',
    algorithm: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Decrypts a passphrase-protected Moonlit encrypted backup envelope.
 */
export function decryptBackupPayload(envelope, passphrase) {
  if (!envelope || envelope.format !== 'moonlit-anime-encrypted-backup') {
    throw new Error('Not a valid Moonlit encrypted backup file.');
  }
  const pass = String(passphrase || '');
  if (!pass) {
    throw new Error('Passphrase is required to decrypt this backup.');
  }
  try {
    const salt = Buffer.from(envelope.salt, 'base64');
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const key = crypto.scryptSync(pass, salt, 32, { N: 16384, r: 8, p: 1 });
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Decryption failed — incorrect passphrase or corrupted backup file.');
  }
}
