import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import fs from 'fs';
import path from 'path';
import db, { DATA_DIR } from './db/adapter.js';

const ENC_PREFIX = 'enc:v1:';
const KEY_FILE = path.join(DATA_DIR, '.secret.key');
const NEXT_KEY_FILE = path.join(DATA_DIR, '.secret.key.next');
const PREV_KEY_FILE = path.join(DATA_DIR, '.secret.key.prev');
let cachedKeyBuf = null;
let ephemeralKeyBuf = null;

function readHexKeyFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const hex = fs.readFileSync(filePath, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  } catch {
    // unreadable key file
  }
  return null;
}

function writeHexKeyFileAtomic(filePath, keyBuf) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, keyBuf.toString('hex'), 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

/**
 * Clears cached in-memory key material (useful after key rotation recovery or tests).
 */
export function resetCachedEncryptionKey() {
  cachedKeyBuf = null;
}

/**
 * Resolves a 32-byte AES-256 key from MOONLIT_ENCRYPTION_KEY env or a persisted
 * DATA_DIR/.secret.key file (created with 0600 permissions on first use).
 * NEVER derives a predictable key from filesystem paths in production.
 */
export function getMasterEncryptionKey({ keyFile = KEY_FILE, allowEphemeral = false } = {}) {
  if (keyFile === KEY_FILE && cachedKeyBuf) return cachedKeyBuf;
  const envKey = String(process.env.MOONLIT_ENCRYPTION_KEY || '').trim();
  if (envKey && keyFile === KEY_FILE) {
    cachedKeyBuf = crypto.createHash('sha256').update(envKey, 'utf8').digest();
    return cachedKeyBuf;
  }

  const existing = readHexKeyFile(keyFile);
  if (existing) {
    if (keyFile === KEY_FILE) cachedKeyBuf = existing;
    return existing;
  }

  try {
    const generated = crypto.randomBytes(32);
    writeHexKeyFileAtomic(keyFile, generated);
    if (keyFile === KEY_FILE) cachedKeyBuf = generated;
    return generated;
  } catch (err) {
    const isProd = process.env.NODE_ENV === 'production';
    const explicitEphemeral = allowEphemeral || process.env.MOONLIT_ALLOW_EPHEMERAL_KEY === 'true';
    if (isProd || !explicitEphemeral) {
      throw new Error(
        `Failed to persist master encryption key at ${keyFile}: ${err.message}. ` +
          `Provide MOONLIT_ENCRYPTION_KEY via environment variable or ensure DATA_DIR is writable.`
      );
    }
    if (!ephemeralKeyBuf) {
      ephemeralKeyBuf = crypto.randomBytes(32);
    }
    return ephemeralKeyBuf;
  }
}

function getCandidateDecryptionKeys(keyOverride = null) {
  if (keyOverride) return [keyOverride];
  const keys = [];
  const seen = new Set();
  const push = (buf) => {
    if (!buf) return;
    const hex = buf.toString('hex');
    if (seen.has(hex)) return;
    seen.add(hex);
    keys.push(buf);
  };
  try {
    push(getMasterEncryptionKey());
  } catch {
    // continue checking staged recovery files
  }
  push(readHexKeyFile(NEXT_KEY_FILE));
  push(readHexKeyFile(PREV_KEY_FILE));
  return keys;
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

function decryptWithSingleKey(parts, key) {
  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  const ciphertext = Buffer.from(parts[2], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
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
  const candidates = getCandidateDecryptionKeys(keyOverride);
  for (const key of candidates) {
    try {
      return decryptWithSingleKey(parts, key);
    } catch {
      // try next key in keyring (e.g. during crash recovery)
    }
  }
  return '';
}

export function isEncryptedSecret(val) {
  return typeof val === 'string' && val.startsWith(ENC_PREFIX);
}

/**
 * Recovers any interrupted key rotation left behind by a crash between staging, DB commit,
 * and atomic file promotion. Ensures credentials remain 100% decryptable and cleans up staging files.
 */
export async function recoverPendingKeyRotation(secretKeySet = null) {
  if (process.env.MOONLIT_ENCRYPTION_KEY) return { recovered: false, reason: 'env_key' };
  const nextKey = readHexKeyFile(NEXT_KEY_FILE);
  const prevKey = readHexKeyFile(PREV_KEY_FILE);
  const currentKey = readHexKeyFile(KEY_FILE);

  if (!nextKey && !prevKey) return { recovered: false, reason: 'clean' };

  // Inspect sample encrypted secret in DB to determine whether the DB transaction committed
  let sampleEnc = null;
  try {
    if (await db.tableExists('integration_settings')) {
      const rows = await db.all('SELECT key, value FROM integration_settings');
      for (const r of rows) {
        if (secretKeySet && !secretKeySet.has(r.key)) continue;
        if (isEncryptedSecret(r.value)) {
          sampleEnc = r.value;
          break;
        }
      }
    }
    if (!sampleEnc && (await db.tableExists('integration_instances'))) {
      const inst = await db.get(
        `SELECT credentials_enc FROM integration_instances WHERE credentials_enc LIKE 'enc:v1:%' LIMIT 1`
      );
      if (inst?.credentials_enc) sampleEnc = inst.credentials_enc;
    }
  } catch {
    // DB not initialized yet; leave staging files intact so keyring decryption continues to work
    return { recovered: false, reason: 'db_unavailable' };
  }

  let promoted = false;
  if (nextKey) {
    const dbUsesNext = sampleEnc ? Boolean(decryptSecret(sampleEnc, nextKey)) : !currentKey;
    const dbUsesCurrent = sampleEnc && currentKey ? Boolean(decryptSecret(sampleEnc, currentKey)) : false;

    if (dbUsesNext && !dbUsesCurrent) {
      // DB commit succeeded before crash -> finalize promotion of .secret.key.next -> .secret.key
      fs.renameSync(NEXT_KEY_FILE, KEY_FILE);
      cachedKeyBuf = nextKey;
      promoted = true;
    } else {
      // DB transaction rolled back or never committed -> discard unused .secret.key.next
      fs.rmSync(NEXT_KEY_FILE, { force: true });
      if (!currentKey && prevKey) {
        fs.renameSync(PREV_KEY_FILE, KEY_FILE);
        cachedKeyBuf = prevKey;
      }
    }
  }

  // Only remove .secret.key.prev once active .secret.key is verified
  if (fs.existsSync(PREV_KEY_FILE) && fs.existsSync(KEY_FILE)) {
    const active = readHexKeyFile(KEY_FILE);
    const activeCanDecrypt = !sampleEnc || (active && Boolean(decryptSecret(sampleEnc, active)));
    if (activeCanDecrypt) {
      fs.rmSync(PREV_KEY_FILE, { force: true });
      if (active) cachedKeyBuf = active;
    }
  }

  return { recovered: true, promoted };
}

/**
 * Crash-safe, recoverable master encryption key rotation.
 * Stages new key (.secret.key.next) + backup of old key (.secret.key.prev) BEFORE mutating DB,
 * verifies every re-encrypted secret decrypts accurately with the new key before commit,
 * then atomically promotes .secret.key.next -> .secret.key and cleans up .secret.key.prev.
 */
export async function rotateMasterEncryptionKey(secretKeySet, { injectCrashStage = null } = {}) {
  if (process.env.MOONLIT_ENCRYPTION_KEY) {
    throw new Error('Cannot auto-rotate MOONLIT_ENCRYPTION_KEY set via environment variable.');
  }

  // Recover any prior incomplete rotation first
  await recoverPendingKeyRotation(secretKeySet);

  const oldKey = getMasterEncryptionKey();
  const newKey = crypto.randomBytes(32);

  // Stage 1: Persist backup of old key and candidate new key to disk BEFORE touching DB
  writeHexKeyFileAtomic(PREV_KEY_FILE, oldKey);
  writeHexKeyFileAtomic(NEXT_KEY_FILE, newKey);

  if (injectCrashStage === 'after_stage_files') {
    throw new Error('Simulated crash after staging key files');
  }

  let rotatedSettings = 0;
  let rotatedInstances = 0;

  try {
    await db.transaction(async (tx) => {
      const rows = await tx.all('SELECT key, value FROM integration_settings');
      for (const r of rows) {
        if (!secretKeySet.has(r.key) || !r.value) continue;
        const plain = decryptSecret(r.value, oldKey);
        if (!plain) {
          throw new Error(`Unable to decrypt integration setting "${r.key}" during key rotation.`);
        }
        const reEncrypted = encryptSecret(plain, newKey);
        // Verification before commit: prove new key decrypts cleanly to identical plaintext
        if (decryptSecret(reEncrypted, newKey) !== plain) {
          throw new Error(`Verification failed for re-encrypted setting "${r.key}".`);
        }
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
          if (!plain) {
            throw new Error(`Unable to decrypt credentials for integration instance #${inst.id}.`);
          }
          const reEncrypted = encryptSecret(plain, newKey);
          if (decryptSecret(reEncrypted, newKey) !== plain) {
            throw new Error(`Verification failed for re-encrypted instance #${inst.id}.`);
          }
          await tx.run(
            `UPDATE integration_instances SET credentials_enc = ?, updated_at = datetime('now') WHERE id = ?`,
            reEncrypted,
            inst.id
          );
          rotatedInstances += 1;
        }
      }

      if (injectCrashStage === 'before_db_commit') {
        throw new Error('Simulated crash before DB commit');
      }
    });
  } catch (err) {
    // DB transaction rolled back -> remove unused .secret.key.next while keeping active .secret.key intact
    if (injectCrashStage !== 'after_stage_files' && injectCrashStage !== 'before_db_commit') {
      fs.rmSync(NEXT_KEY_FILE, { force: true });
      fs.rmSync(PREV_KEY_FILE, { force: true });
    }
    throw err;
  }

  if (injectCrashStage === 'after_db_commit_before_swap') {
    throw new Error('Simulated crash after DB commit before key file promotion');
  }

  // Stage 3: Atomically promote .secret.key.next -> .secret.key, then remove .secret.key.prev
  fs.renameSync(NEXT_KEY_FILE, KEY_FILE);
  cachedKeyBuf = newKey;
  fs.rmSync(PREV_KEY_FILE, { force: true });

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

function normalizeIpForCheck(ip) {
  const clean = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  // Unwrap IPv4-mapped IPv6 addresses (e.g. ::ffff:169.254.169.254 or ::ffff:127.0.0.1)
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice(7);
    if (net.isIPv4(mapped)) return mapped;
  }
  return clean;
}

/**
 * Classifies an IPv4/IPv6 address and rejects cloud metadata, link-local, unspecified,
 * loopback (unless ALLOW_LOCAL_INTEGRATIONS=true), and private LAN (unless ALLOW_PRIVATE_LAN!==false).
 */
export function assertSafeResolvedIp(rawIp, fieldName = 'url', options = {}) {
  const ip = normalizeIpForCheck(rawIp);
  const allowLoopback =
    options.allowLoopback !== undefined
      ? Boolean(options.allowLoopback)
      : process.env.ALLOW_LOCAL_INTEGRATIONS !== undefined
      ? process.env.ALLOW_LOCAL_INTEGRATIONS === 'true'
      : process.env.NODE_ENV !== 'production';
  const allowPrivateLan =
    options.allowPrivateLan !== undefined
      ? Boolean(options.allowPrivateLan)
      : process.env.ALLOW_PRIVATE_LAN !== 'false';

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    // Unspecified 0.0.0.0/8
    if (a === 0) throw new Error(`Blocked unspecified IP address (${ip}) in ${fieldName}.`);
    // Link-local & AWS/Azure/GCP metadata 169.254.0.0/16 & Alibaba metadata 100.100.100.200
    if ((a === 169 && b === 254) || ip === '100.100.100.200') {
      throw new Error(`Blocked cloud metadata / link-local IP address (${ip}) in ${fieldName}.`);
    }
    // Loopback 127.0.0.0/8
    if (a === 127) {
      if (!allowLoopback) {
        throw new Error(`Blocked loopback address (${ip}) in ${fieldName}. Set ALLOW_LOCAL_INTEGRATIONS=true to permit loopback services.`);
      }
      return ip;
    }
    // Multicast / reserved 224.0.0.0+
    if (a >= 224) {
      throw new Error(`Blocked multicast/reserved IP address (${ip}) in ${fieldName}.`);
    }
    // RFC1918 private LAN & CGNAT (homelab local network)
    const isPrivate =
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127);
    if (isPrivate && !allowPrivateLan) {
      throw new Error(`Blocked private LAN address (${ip}) in ${fieldName} (ALLOW_PRIVATE_LAN=false).`);
    }
    return ip;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '0:0:0:0:0:0:0:0') {
      throw new Error(`Blocked unspecified IPv6 address in ${fieldName}.`);
    }
    if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') {
      if (!allowLoopback) {
        throw new Error(`Blocked IPv6 loopback address in ${fieldName}.`);
      }
      return ip;
    }
    if (/^fe[89ab][0-9a-f]:/i.test(ip) || ip === 'fd00:ec2::254') {
      throw new Error(`Blocked IPv6 link-local / cloud metadata address (${ip}) in ${fieldName}.`);
    }
    if (/^ff/i.test(ip)) {
      throw new Error(`Blocked IPv6 multicast address (${ip}) in ${fieldName}.`);
    }
    // Unique local IPv6 (fc00::/7)
    if (/^f[cd]/i.test(ip) && !allowPrivateLan) {
      throw new Error(`Blocked IPv6 private ULA address (${ip}) in ${fieldName}.`);
    }
    return ip;
  }

  throw new Error(`Invalid resolved IP address in ${fieldName}.`);
}

/**
 * Validates outbound integration URLs synchronously against syntactic SSRF vectors.
 */
export function validateOutboundUrl(rawUrl, fieldName = 'url', options = {}) {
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
  const bareHost = host.replace(/^\[|\]$/g, '');
  if (
    BLOCKED_METADATA_HOSTS.has(host) ||
    BLOCKED_METADATA_HOSTS.has(bareHost) ||
    /^169\.254\./.test(bareHost) ||
    /^fe[89ab][0-9a-f]:/i.test(bareHost) ||
    /^fd00:ec2::254$/i.test(bareHost)
  ) {
    throw new Error(`Blocked restricted cloud metadata / link-local address in ${fieldName}.`);
  }
  if (net.isIP(bareHost)) {
    assertSafeResolvedIp(bareHost, fieldName, options);
  } else if ((bareHost === 'localhost' || bareHost.endsWith('.localhost')) && options.allowLoopback === false) {
    throw new Error(`Blocked loopback host (${bareHost}) in ${fieldName}.`);
  }
  return clean.replace(/\/+$/, '');
}

/**
 * Performs DNS-resolving SSRF validation (defending against DNS rebinding and hostname-to-metadata tricks).
 * Returns the validated URL and list of verified resolved IPs.
 */
export async function validateOutboundUrlWithDns(rawUrl, fieldName = 'url', options = {}) {
  const validated = validateOutboundUrl(rawUrl, fieldName, options);
  if (!validated) return { url: '', resolvedIps: [] };
  const parsed = new URL(validated);
  const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(bareHost)) {
    const checked = assertSafeResolvedIp(bareHost, fieldName, options);
    return { url: validated, resolvedIps: [checked] };
  }

  let records;
  try {
    records = await dns.lookup(bareHost, { all: true, verbatim: true });
  } catch (err) {
    // Allow explicit DNS lookup error to bubble clearly without falling back to unverified fetches
    throw new Error(`DNS resolution failed for ${fieldName} (${bareHost}): ${err.code || err.message}`);
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`No DNS records resolved for ${fieldName} (${bareHost}).`);
  }
  const resolvedIps = [];
  for (const rec of records) {
    resolvedIps.push(assertSafeResolvedIp(rec.address, fieldName, options));
  }
  return { url: validated, resolvedIps };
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
 * Atomically deduplicates webhook deliveries within a replay window (default 10 minutes).
 * Uses a single transactional upsert guarded by `WHERE webhook_events.expires_at < excluded.received_at`
 * so concurrent duplicate requests can NEVER race and both execute.
 */
export async function checkAndRecordWebhookReplay(provider, eventPayload, ttlSec = 600, { instanceId = null } = {}) {
  const scopePrefix = instanceId !== null && instanceId !== undefined ? `${provider}:${instanceId}` : `${provider}`;
  const digest = crypto
    .createHash('sha256')
    .update(`${scopePrefix}:${typeof eventPayload === 'string' ? eventPayload : JSON.stringify(eventPayload || {})}`)
    .digest('hex');
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + Math.max(1, Number(ttlSec) || 600) * 1000).toISOString();

  return db.transaction(async (tx) => {
    // Opportunistic expired-row cleanup (bounded, safe under concurrency)
    await tx.run('DELETE FROM webhook_events WHERE expires_at < ?', nowIso).catch(() => {});

    // Atomic single-statement claim: succeeds ONLY if row did not exist OR existing row already expired
    const claim = await tx.run(
      `INSERT INTO webhook_events (fingerprint, provider, received_at, expires_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(fingerprint) DO UPDATE SET
         provider = excluded.provider,
         received_at = excluded.received_at,
         expires_at = excluded.expires_at
       WHERE webhook_events.expires_at < excluded.received_at`,
      digest,
      scopePrefix,
      nowIso,
      expiresIso
    );

    if (Number(claim?.changes || 0) === 0) {
      const existing = await tx.get(
        'SELECT fingerprint, received_at FROM webhook_events WHERE fingerprint = ?',
        digest
      );
      return { replay: true, fingerprint: digest, firstSeenAt: existing?.received_at || nowIso };
    }

    return { replay: false, fingerprint: digest };
  });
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
