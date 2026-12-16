// Creates a new schema only; never adopts existing personal content.
const { randomBytes } = require('node:crypto');
const { existsSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment } = require('./database.cjs');

async function main() {
  const target = resolve(__dirname, '../../../.env.library.local');
  if (existsSync(target))
    throw new Error(
      'Library development configuration already exists; preserved.',
    );
  localEnvironment();
  const url = new URL(process.env.DATABASE_URL);
  if (
    url.hostname !== '127.0.0.1' ||
    url.username !== 'frame_dev' ||
    url.pathname !== '/frame_dev' ||
    url.search
  )
    throw new Error('Invalid local development database.');
  const schema = `frame_library_dev_${randomBytes(16).toString('hex')}`;
  const pool = new Pool({
    connectionString: url.href,
    connectionTimeoutMillis: 2000,
  });
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`);
    url.searchParams.set('schema', schema);
    const migration = spawnSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
      {
        cwd: resolve(__dirname, '..'),
        env: { ...process.env, DATABASE_URL: url.href },
        stdio: 'pipe',
        timeout: 30000,
      },
    );
    if (migration.status !== 0)
      throw new Error(
        'Isolated schema migration failed; no configuration was written.',
      );
    const proof = await pool.query(
      `SELECT (SELECT oid::int FROM pg_database WHERE datname=current_database()) AS database_oid, (SELECT oid::int FROM pg_namespace WHERE nspname=$1) AS schema_oid, (SELECT count(*)::int FROM "${schema}"."LibraryEntry") AS library_count, (SELECT count(*)::int FROM "${schema}"."Rating") AS rating_count, (SELECT count(*)::int FROM "${schema}"."User") AS user_count`,
      [schema],
    );
    const row = proof.rows[0];
    if (
      !row.database_oid ||
      !row.schema_oid ||
      row.library_count ||
      row.rating_count ||
      row.user_count
    )
      throw new Error('Fresh schema verification failed.');
    writeFileSync(
      target,
      `DATABASE_URL=${url.href}\nNODE_ENV=development\nFRAME_LIBRARY_DEV_ENABLED=true\nFRAME_LIBRARY_DEV_ATTESTATION=${row.database_oid}:${row.schema_oid}\n`,
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      'Created and verified an isolated, empty Library development schema.',
    );
  } finally {
    await pool.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
