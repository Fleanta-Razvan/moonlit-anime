/**
 * Runs the dialect-independent suites against PostgreSQL, one fresh database each.
 * Set POSTGRES_ADMIN_URL to a role that may CREATE DATABASE.
 *
 * Not included: v6-evolution and repair-and-hardening read the SQLite file directly,
 * and v5-platform deliberately forces SQLite mode.
 */
import { spawnSync } from 'child_process';
import pg from 'pg';

const adminUrl = process.env.POSTGRES_ADMIN_URL;
if (!adminUrl) {
  console.error('Set POSTGRES_ADMIN_URL, e.g. postgres://postgres:postgres@127.0.0.1:5432/postgres');
  process.exit(1);
}

const suites = ['engine-unit-tests', 'visibility-tests', 'media-integration-tests', 'smoke-test'];
const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
let failed = 0;
try {
  for (const suite of suites) {
    const database = `moonlit_test_${suite.replace(/-/g, '_')}`;
    await admin.query(`DROP DATABASE IF EXISTS ${database}`);
    await admin.query(`CREATE DATABASE ${database}`);
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    console.log(`\n### ${suite} (PostgreSQL)`);
    const run = spawnSync(process.execPath, [`scripts/${suite}.mjs`], {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: url.toString() },
      timeout: 180_000,
    });
    if (run.status !== 0) failed += 1;
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  }
} finally {
  await admin.end();
}
console.log(failed ? `\n${failed} PostgreSQL suite(s) FAILED` : `\nALL ${suites.length} PostgreSQL suites passed`);
process.exit(failed ? 1 : 0);
