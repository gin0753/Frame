const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { Pool } = require('pg');
const argon2 = require('argon2');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { DatabaseService } = require('../dist/database/database.service');
const { IdentityService } = require('../dist/auth/identity.service');
const { AuthService } = require('../dist/auth/auth.service');
const { UsersService } = require('../dist/users/users.service');
const { publicUserSchema } = require('@frame/contracts');

test(
  'avatar additive upgrade, canonical projections and atomic refresh on isolated PostgreSQL',
  { timeout: 120000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_avatar_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href });
    const previous = process.env.DATABASE_URL;
    let connection,
      db,
      created = false;
    try {
      connection = await pool.connect();
      assert.equal(
        (await connection.query('SELECT current_database() AS db')).rows[0].db,
        'frame_test',
      );
      await connection.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      await connection.query(`SET search_path TO "${schema}"`);
      const directory = join(__dirname, '../prisma/migrations');
      const migration = '20261209000000_google_avatar';
      const prior = readdirSync(directory)
        .filter((name) => /^\d/.test(name) && name < migration)
        .sort();
      assert.equal(prior.length, 4);
      for (const name of prior)
        await connection.query(
          readFileSync(join(directory, name, 'migration.sql'), 'utf8'),
        );
      const id = randomUUID(),
        identityId = randomUUID();
      const hash = await argon2.hash('existing password value');
      await connection.query(
        'INSERT INTO "User" (id,email,"displayName","passwordHash","updatedAt") VALUES ($1,$2,$3,$4,now())',
        [id, 'existing@example.com', 'Existing', hash],
      );
      await connection.query(
        'INSERT INTO "OAuthIdentity" (id,"userId",provider,subject) VALUES ($1,$2,$3,$4)',
        [identityId, id, 'google', 'existing-subject'],
      );
      const before = (
        await connection.query('SELECT * FROM "User" WHERE id=$1', [id])
      ).rows[0];
      const beforeIdentity = (
        await connection.query('SELECT * FROM "OAuthIdentity" WHERE id=$1', [
          identityId,
        ])
      ).rows[0];
      await connection.query(
        readFileSync(join(directory, migration, 'migration.sql'), 'utf8'),
      );
      assert.deepEqual(
        (await connection.query('SELECT * FROM "User" WHERE id=$1', [id]))
          .rows[0],
        before,
      );
      assert.deepEqual(
        (
          await connection.query('SELECT * FROM "OAuthIdentity" WHERE id=$1', [
            identityId,
          ])
        ).rows[0],
        { ...beforeIdentity, avatarUrl: null },
      );
      await connection.query(
        readFileSync(
          join(directory, '20261210000000_email_actions', 'migration.sql'),
          'utf8',
        ),
      );
      const url = new URL(target);
      url.searchParams.set('schema', schema);
      process.env.DATABASE_URL = url.href;
      db = new DatabaseService();
      const identities = new IdentityService(db),
        auth = new AuthService(db),
        users = new UsersService(db);
      assert.equal(
        (
          await auth.login({
            email: before.email,
            password: 'existing password value',
          })
        ).user.avatarUrl,
        null,
      );
      const picture = 'https://lh3.googleusercontent.com/a-/opaque=s96-c';
      const replacement = 'https://lh4.googleusercontent.com/opaque?sz=96';
      const claim = {
        subject: 'new-subject',
        email: 'new@example.com',
        emailVerified: true,
        displayName: 'Original',
        picture,
      };
      const first = await identities.authenticateGoogle(claim);
      assert.equal(first.user.avatarUrl, picture);
      assert.deepEqual(publicUserSchema.parse(first.user), first.user);
      assert.equal((await auth.current(first.token)).avatarUrl, picture);
      assert.equal(
        (
          await users.updateProfile(first.user.id, {
            displayName: 'FRAME Name',
          })
        ).avatarUrl,
        picture,
      );
      const again = await identities.authenticateGoogle({
        ...claim,
        displayName: 'Changed Provider Name',
        picture: replacement,
      });
      assert.equal(again.user.avatarUrl, replacement);
      assert.equal(again.user.displayName, 'FRAME Name');
      assert.equal((await auth.current(first.token)).avatarUrl, replacement);
      for (const invalid of [
        undefined,
        null,
        {},
        'https://evil.example/a',
        'http://lh3.googleusercontent.com/a',
      ]) {
        const cleared = await identities.authenticateGoogle({
          ...claim,
          picture: invalid,
        });
        assert.equal(cleared.user.avatarUrl, null);
        assert.equal(
          (
            await db.client.oAuthIdentity.findUnique({
              where: {
                provider_subject: {
                  provider: 'google',
                  subject: claim.subject,
                },
              },
            })
          ).avatarUrl,
          null,
        );
      }
      await identities.authenticateGoogle(claim);
      const count = await db.client.session.count({
        where: { userId: first.user.id },
      });
      await connection.query(
        `CREATE FUNCTION "${schema}".reject_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test-only session failure'; END $$`,
      );
      await connection.query(
        `CREATE TRIGGER reject_session BEFORE INSERT ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_session()`,
      );
      await assert.rejects(
        identities.authenticateGoogle({ ...claim, picture: replacement }),
        { status: 503 },
      );
      assert.equal((await auth.current(first.token)).avatarUrl, picture);
      assert.equal(
        await db.client.session.count({ where: { userId: first.user.id } }),
        count,
      );
      await connection.query(
        `DROP TRIGGER reject_session ON "${schema}"."Session"`,
      );
      const resolved = await identities.resolveGoogle({
        ...claim,
        picture: replacement,
      });
      assert.equal(resolved.avatarUrl, replacement);
      assert.equal(resolved.displayName, 'FRAME Name');
      assert.equal(
        (await identities.resolveGoogle({ ...claim, picture: null })).avatarUrl,
        null,
      );
      await assert.rejects(
        identities.authenticateGoogle({
          ...claim,
          subject: 'other-subject',
          picture,
        }),
        { status: 409 },
      );
      assert.equal(
        await db.client.oAuthIdentity.count({
          where: { userId: first.user.id },
        }),
        1,
      );
      const passwordOnly = await auth.register({
        email: 'password@example.com',
        password: 'password only value',
        displayName: 'Password',
      });
      assert.equal(passwordOnly.user.avatarUrl, null);
      await db.client.user.update({
        where: { id: first.user.id },
        data: { deletedAt: new Date() },
      });
      await assert.rejects(identities.authenticateGoogle(claim), {
        status: 401,
      });
      assert.equal(
        (
          await db.client.oAuthIdentity.findFirst({
            where: { userId: first.user.id },
          })
        ).avatarUrl,
        null,
      );
    } finally {
      try {
        if (db) await db.onApplicationShutdown();
      } finally {
        if (previous === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previous;
        if (connection) {
          try {
            if (created)
              await connection.query(`DROP SCHEMA "${schema}" CASCADE`);
          } finally {
            connection.release();
          }
        }
        await pool.end();
      }
    }
  },
);
