const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Pool } = require('pg');
const argon2 = require('argon2');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { DatabaseService } = require('../dist/database/database.service');
const { AuthService } = require('../dist/auth/auth.service');

test(
  'pre-OAuth migration preserves password user and enforces identity constraints',
  { timeout: 120000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_upgrade_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href });
    const sql = (name) =>
      readFileSync(
        join(__dirname, '../prisma/migrations', name, 'migration.sql'),
        'utf8',
      );
    let connection;
    let db;
    let created = false;
    const previousUrl = process.env.DATABASE_URL;
    try {
      connection = await pool.connect();
      assert.equal(
        (await connection.query('SELECT current_database() AS db')).rows[0].db,
        'frame_test',
      );
      await connection.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      await connection.query(`SET search_path TO "${schema}"`);
      await connection.query(sql('20261026000000_foundation'));
      await connection.query(sql('20261121000000_auth_sessions'));
      const id = randomUUID();
      const password = 'existing secure password';
      const hash = await argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      const before = {
        id,
        email: 'existing@example.com',
        displayName: 'Existing User',
        passwordHash: hash,
      };
      await connection.query(
        'INSERT INTO "User" (id, email, "displayName", "passwordHash", "updatedAt") VALUES ($1, $2, $3, $4, now())',
        [id, before.email, before.displayName, hash],
      );
      await connection.query(sql('20261203000000_oauth_identity'));
      await connection.query(sql('20261209000000_google_avatar'));
      await connection.query(sql('20261210000000_email_actions'));
      assert.deepEqual(
        (
          await connection.query(
            'SELECT "emailVerifiedAt", "emailVerificationRequired" FROM "User" WHERE id=$1',
            [id],
          )
        ).rows[0],
        { emailVerifiedAt: null, emailVerificationRequired: false },
      );
      const after = await connection.query(
        'SELECT id, email, "displayName", "passwordHash" FROM "User" WHERE id = $1',
        [id],
      );
      assert.deepEqual(after.rows[0], before);
      const url = new URL(target);
      url.searchParams.set('schema', schema);
      process.env.DATABASE_URL = url.href;
      db = new DatabaseService();
      const auth = new AuthService(db);
      const result = await auth.login({ email: before.email, password });
      assert.equal(result.user.id, id);
      assert.equal((await auth.current(result.token)).id, id);
      const oauth = await db.client.user.create({
        data: {
          email: 'oauth@example.com',
          displayName: 'OAuth',
          passwordHash: null,
        },
      });
      assert.equal(oauth.passwordHash, null);
      await assert.rejects(
        connection.query(
          'INSERT INTO "User" (id, email, "displayName", "updatedAt") VALUES ($1, $2, $3, now())',
          [randomUUID(), 'BAD@EXAMPLE.COM', 'Bad'],
        ),
        { code: '23514' },
      );
      await assert.rejects(
        connection.query(
          'INSERT INTO "User" (id, email, "displayName", "updatedAt") VALUES ($1, $2, $3, now())',
          [randomUUID(), before.email, 'Duplicate'],
        ),
        { code: '23505' },
      );
      await connection.query(
        'INSERT INTO "OAuthIdentity" (id, "userId", provider, subject) VALUES ($1, $2, $3, $4)',
        [randomUUID(), oauth.id, 'google', 'original'],
      );
      await assert.rejects(
        connection.query(
          'INSERT INTO "OAuthIdentity" (id, "userId", provider, subject) VALUES ($1, $2, $3, $4)',
          [randomUUID(), id, 'google', 'original'],
        ),
        { code: '23505' },
      );
      await assert.rejects(
        connection.query(
          'INSERT INTO "OAuthIdentity" (id, "userId", provider, subject) VALUES ($1, $2, $3, $4)',
          [randomUUID(), oauth.id, 'google', 'other'],
        ),
        { code: '23505' },
      );
      await assert.rejects(
        connection.query(
          'INSERT INTO "OAuthIdentity" (id, "userId", provider, subject) VALUES ($1, $2, $3, $4)',
          [randomUUID(), randomUUID(), 'google', 'missing'],
        ),
        { code: '23503' },
      );
    } finally {
      if (db) await db.onApplicationShutdown();
      if (previousUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousUrl;
      if (connection) {
        if (created) await connection.query(`DROP SCHEMA "${schema}" CASCADE`);
        connection.release();
      }
      await pool.end();
    }
  },
);
