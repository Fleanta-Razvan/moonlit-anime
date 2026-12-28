import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import db, { DATA_DIR, DB_DIALECT } from './db.js';
import { buildLosslessExportJson } from './exporters.js';
import { executeImport } from './importers/index.js';
import { encryptBackupPayload, decryptBackupPayload } from './security.js';

const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

// Prevents simultaneous backup & restore corruption
let backupRestoreLock = false;

export async function runDatabaseIntegrityCheck() {
  if (DB_DIALECT === 'sqlite') {
    const integrityRows = await db.all('PRAGMA integrity_check');
    const integrityMessages = integrityRows.map((r) => r.integrity_check || Object.values(r)[0]);
    const integrityOk = integrityMessages.length === 1 && integrityMessages[0] === 'ok';

    const fkRows = await db.all('PRAGMA foreign_key_check');
    const walRow = await db.get('PRAGMA journal_mode');
    const counts = await db.get(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users,
         (SELECT COUNT(*) FROM anime) AS anime,
         (SELECT COUNT(*) FROM watch_history) AS watch_history,
         (SELECT COUNT(*) FROM watch_sessions) AS watch_sessions,
         (SELECT COUNT(*) FROM schema_migrations) AS migrations`
    );

    return {
      ok: integrityOk && fkRows.length === 0,
      dialect: 'sqlite',
      journalMode: walRow?.journal_mode || 'wal',
      integrityMessages,
      foreignKeyViolations: fkRows.length,
      counts: {
        users: Number(counts?.users || 0),
        anime: Number(counts?.anime || 0),
        watch_history: Number(counts?.watch_history || 0),
        watch_sessions: Number(counts?.watch_sessions || 0),
        migrations: Number(counts?.migrations || 0),
      },
      checkedAt: new Date().toISOString(),
    };
  }

  const ok = await db.healthCheck();
  const counts = await db.get(
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM anime) AS anime,
       (SELECT COUNT(*) FROM watch_history) AS watch_history,
       (SELECT COUNT(*) FROM watch_sessions) AS watch_sessions,
       (SELECT COUNT(*) FROM schema_migrations) AS migrations`
  );
  return {
    ok,
    dialect: 'postgres',
    integrityMessages: [ok ? 'ok' : 'failed'],
    foreignKeyViolations: 0,
    counts: {
      users: Number(counts?.users || 0),
      anime: Number(counts?.anime || 0),
      watch_history: Number(counts?.watch_history || 0),
      watch_sessions: Number(counts?.watch_sessions || 0),
      migrations: Number(counts?.migrations || 0),
    },
    checkedAt: new Date().toISOString(),
  };
}

export async function createBackupSnapshot(
  userOrId,
  { passphrase = '', triggerType = 'manual', createdBy = null, retentionCount = 15, keepCount = null } = {}
) {
  if (backupRestoreLock) {
    throw new Error('Another backup or restore operation is already in progress. Try again shortly.');
  }
  backupRestoreLock = true;
  try {
    const user =
      typeof userOrId === 'object' && userOrId !== null
        ? userOrId
        : await db.get('SELECT * FROM users WHERE id = ?', Number(userOrId));
    if (!user?.id) throw new Error('User not found for backup.');
    const effectiveTrigger = createdBy || triggerType || 'manual';
    const effectiveKeep = keepCount ?? retentionCount ?? 15;
    const lossless = await buildLosslessExportJson(user);
    const plainJson = JSON.stringify(lossless, null, 2);
    const encrypted = Boolean(passphrase && String(passphrase).trim().length > 0);
    const finalContent = encrypted
      ? JSON.stringify(encryptBackupPayload(plainJson, passphrase), null, 2)
      : plainJson;

    const checksum = crypto.createHash('sha256').update(finalContent, 'utf8').digest('hex');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const slug = String(user.username || `u${user.id}`).replace(/[^a-z0-9_-]/gi, '');
    const filename = `moonlit-backup-${slug}-${stamp}${encrypted ? '.enc.json' : '.json'}`;
    const fullPath = path.join(BACKUPS_DIR, filename);
    const tmpPath = `${fullPath}.tmp`;

    // Atomic write-then-rename prevents partial backup files on crash
    fs.writeFileSync(tmpPath, finalContent, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, fullPath);

    // Immediate read-back checksum verification
    const written = fs.readFileSync(fullPath, 'utf8');
    const verified = crypto.createHash('sha256').update(written, 'utf8').digest('hex') === checksum;
    const sizeBytes = Buffer.byteLength(written, 'utf8');

    const id = await db.insertReturningId(
      `INSERT INTO backup_snapshots (
         user_id, filename, encrypted, size_bytes, checksum_sha256, anime_count, verified, trigger_type, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      user.id,
      filename,
      encrypted ? 1 : 0,
      sizeBytes,
      checksum,
      Array.isArray(lossless.anime) ? lossless.anime.length : 0,
      verified ? 1 : 0,
      effectiveTrigger,
      new Date().toISOString()
    );

    // Enforce retention policy per user
    const maxKeep = Math.max(3, Math.min(100, Number(effectiveKeep) || 15));
    const oldSnapshots = await db.all(
      `SELECT id, filename FROM backup_snapshots
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 200 OFFSET ?`,
      user.id,
      maxKeep
    );
    for (const old of oldSnapshots) {
      const oldPath = path.join(BACKUPS_DIR, path.basename(old.filename));
      if (fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {}
      }
      await db.run('DELETE FROM backup_snapshots WHERE id = ?', old.id);
    }

    const row = await db.get('SELECT * FROM backup_snapshots WHERE id = ?', id);
    return {
      ...row,
      id: Number(row.id),
      encrypted: Boolean(row.encrypted),
      verified: Boolean(row.verified),
      size_bytes: Number(row.size_bytes || 0),
      anime_count: Number(row.anime_count || 0),
      exists_on_disk: true,
    };
  } finally {
    backupRestoreLock = false;
  }
}

export async function listBackupSnapshots(userId) {
  const rows = await db.all(
    'SELECT * FROM backup_snapshots WHERE user_id = ? ORDER BY id DESC LIMIT 50',
    userId
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    encrypted: Boolean(r.encrypted),
    verified: Boolean(r.verified),
    size_bytes: Number(r.size_bytes || 0),
    anime_count: Number(r.anime_count || 0),
    exists_on_disk: fs.existsSync(path.join(BACKUPS_DIR, path.basename(r.filename))),
  }));
}

export async function verifyBackupSnapshot(userId, snapshotId) {
  const row = await db.get(
    'SELECT * FROM backup_snapshots WHERE id = ? AND user_id = ?',
    snapshotId,
    userId
  );
  if (!row) return null;
  const fullPath = path.join(BACKUPS_DIR, path.basename(row.filename));
  if (!fs.existsSync(fullPath)) {
    await db.run('UPDATE backup_snapshots SET verified = 0 WHERE id = ?', row.id);
    return { ok: false, error: 'Backup file missing from disk.' };
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  const actualSha = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
  const matches = actualSha === row.checksum_sha256;
  await db.run('UPDATE backup_snapshots SET verified = ? WHERE id = ?', matches ? 1 : 0, row.id);
  return {
    ok: matches,
    valid: matches,
    checksum: actualSha,
    expectedSha256: row.checksum_sha256,
    actualSha256: actualSha,
    sizeBytes: content.length,
  };
}

export async function readBackupSnapshotFile(userId, snapshotId) {
  const row = await db.get(
    'SELECT * FROM backup_snapshots WHERE id = ? AND user_id = ?',
    snapshotId,
    userId
  );
  if (!row) throw new Error('Backup snapshot not found.');
  const fullPath = path.join(BACKUPS_DIR, path.basename(row.filename));
  if (!fs.existsSync(fullPath)) throw new Error('Backup file missing from disk.');
  const buffer = fs.readFileSync(fullPath);
  return {
    filename: path.basename(row.filename),
    encrypted: Boolean(row.encrypted),
    buffer,
    content: buffer.toString('utf8'),
  };
}

export async function restoreFromBackupContent(
  userId,
  rawInput,
  { passphrase = '', conflictStrategy = 'merge_safe', filename = 'backup.json' } = {}
) {
  if (backupRestoreLock) {
    throw new Error('Another backup or restore operation is already in progress.');
  }
  backupRestoreLock = true;
  try {
    const rawText = Buffer.isBuffer(rawInput) ? rawInput.toString('utf8') : String(rawInput || '');
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('Backup file is not valid JSON.');
    }

    let plainJsonText = rawText;
    let decrypted = false;
    if (parsed?.format === 'moonlit-anime-encrypted-backup') {
      plainJsonText = decryptBackupPayload(parsed, passphrase);
      decrypted = true;
    }

    const res = await executeImport({
      userId,
      contentBuffer: Buffer.from(plainJsonText, 'utf8'),
      filename,
      formatOverride: 'moonlit_json',
      conflictStrategy,
    });
    return { ...res, decrypted };
  } finally {
    backupRestoreLock = false;
  }
}

export async function deleteBackupSnapshot(userId, snapshotId) {
  const row = await db.get(
    'SELECT * FROM backup_snapshots WHERE id = ? AND user_id = ?',
    snapshotId,
    userId
  );
  if (!row) return false;
  const fullPath = path.join(BACKUPS_DIR, path.basename(row.filename));
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {}
  }
  await db.run('DELETE FROM backup_snapshots WHERE id = ? AND user_id = ?', row.id, userId);
  return true;
}
