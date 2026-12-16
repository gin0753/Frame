const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { AuthService } = require('../dist/auth/auth.service');
const { IdentityService } = require('../dist/auth/identity.service');
const { EmailActionService } = require('../dist/auth/email-action.service');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const argon2 = require('argon2');

test(
  'password deletion rechecks credentials and revokes owned records in isolation',
  { timeout: 60000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new Pool({ connectionString: target.href, max: 1 });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let client;
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      const migration = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: resolve(__dirname, '..'),
          env: { ...process.env, DATABASE_URL: url.href },
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(
        migration.status,
        0,
        'Isolated migration failed; diagnostics withheld',
      );
      client = new PrismaClient({
        adapter: new PrismaPg({ connectionString: url.href }, { schema }),
      });
      const user = await client.user.create({
        data: {
          email: `${randomUUID()}@example.invalid`,
          displayName: 'Temporary',
          passwordHash: await argon2.hash('secure-password-123'),
        },
      });
      const session = await client.session.create({
        data: {
          userId: user.id,
          tokenHash: randomBytes(32).toString('hex'),
          expiresAt: new Date(Date.now() + 60000),
        },
      });
      await client.libraryEntry.create({
        data: { userId: user.id, tmdbMovieId: 550, isFavorite: true },
      });
      const subject = randomUUID();
      await client.oAuthIdentity.create({
        data: { userId: user.id, provider: 'google', subject },
      });
      const staleStart = new Date(Date.now() - 10000);
      const auth = new AuthService({ client, schema });
      await assert.rejects(() =>
        auth.deletePasswordAccount(user.id, session.id, 'wrong-password'),
      );
      await assert.rejects(() =>
        auth.deletePasswordAccount(
          user.id,
          randomUUID(),
          'secure-password-123',
        ),
      );
      assert.equal(await client.user.count({ where: { id: user.id } }), 1);
      await admin.query(
        `CREATE FUNCTION "${schema}".block_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test rollback'; END $$`,
      );
      await admin.query(
        `CREATE TRIGGER test_block_delete BEFORE DELETE ON "${schema}"."User" FOR EACH ROW EXECUTE FUNCTION "${schema}".block_delete()`,
      );
      await assert.rejects(() =>
        auth.deletePasswordAccount(user.id, session.id, 'secure-password-123'),
      );
      assert.equal(await client.user.count({ where: { id: user.id } }), 1);
      assert.equal(
        await client.session.count({ where: { userId: user.id } }),
        1,
      );
      assert.equal(
        await client.libraryEntry.count({ where: { userId: user.id } }),
        1,
      );
      await admin.query(`DROP TRIGGER test_block_delete ON "${schema}"."User"`);
      await auth.deletePasswordAccount(
        user.id,
        session.id,
        'secure-password-123',
      );
      assert.equal(await client.user.count({ where: { id: user.id } }), 0);
      assert.equal(
        await client.session.count({ where: { userId: user.id } }),
        0,
      );
      assert.equal(
        await client.libraryEntry.count({ where: { userId: user.id } }),
        0,
      );
      const identity = new IdentityService({ client, schema });
      await assert.rejects(() =>
        identity.authenticateGoogle(
          { subject, email: user.email, emailVerified: true },
          staleStart,
        ),
      );
      assert.equal(
        await client.user.count({ where: { email: user.email } }),
        0,
      );
      const googleUser = await client.user.create({
        data: {
          email: `${randomUUID()}@example.invalid`,
          displayName: 'Google test',
          emailVerifiedAt: new Date(),
          identities: { create: { provider: 'google', subject: randomUUID() } },
        },
        include: { identities: true },
      });
      const googleSession = await client.session.create({
        data: {
          userId: googleUser.id,
          tokenHash: randomBytes(32).toString('hex'),
          expiresAt: new Date(Date.now() + 60000),
        },
      });
      let code;
      const delivery = {
        available: true,
        mode: 'mailpit',
        send: async (to, purpose, value) => {
          assert.equal(to, googleUser.email);
          assert.equal(purpose, 'delete');
          code = value;
        },
      };
      const emailService = new EmailActionService(
        { client, schema },
        auth,
        delivery,
      );
      await emailService.requestDeletion(googleUser.id, googleSession.id);
      await client.user.update({
        where: { id: googleUser.id },
        data: { email: randomUUID() + '@example.invalid' },
      });
      await assert.rejects(
        () => auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
        { status: 403 },
      );
      await client.user.update({
        where: { id: googleUser.id },
        data: { email: googleUser.email },
      });
      await assert.rejects(
        () => auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
        { status: 403 },
      );
      await emailService.requestDeletion(googleUser.id, googleSession.id);
      await assert.rejects(
        () =>
          auth.deleteEmailAccount(
            googleUser.id,
            googleSession.id,
            'xxxxxxxxxxxx',
          ),
        { status: 403 },
      );
      await assert.rejects(
        () => auth.deleteEmailAccount(googleUser.id, randomUUID(), code),
        { status: 403 },
      );
      await client.emailActionToken.updateMany({
        where: { userId: googleUser.id, purpose: 'delete' },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await assert.rejects(
        () => auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
        { status: 403 },
      );
      await emailService.requestDeletion(googleUser.id, googleSession.id);
      for (let i = 0; i < 5; i++)
        await assert.rejects(
          () =>
            auth.deleteEmailAccount(
              googleUser.id,
              googleSession.id,
              'xxxxxxxxxxxx',
            ),
          { status: 403 },
        );
      await assert.rejects(
        () => auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
        { status: 403 },
      );
      await emailService.requestDeletion(googleUser.id, googleSession.id);
      await admin.query(
        `CREATE TRIGGER test_block_delete BEFORE DELETE ON "${schema}"."User" FOR EACH ROW EXECUTE FUNCTION "${schema}".block_delete()`,
      );
      await assert.rejects(() =>
        auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
      );
      assert.equal(
        await client.emailActionToken.count({
          where: { userId: googleUser.id, purpose: 'delete' },
        }),
        1,
      );
      assert.equal(
        await client.user.count({ where: { id: googleUser.id } }),
        1,
      );
      await admin.query(`DROP TRIGGER test_block_delete ON "${schema}"."User"`);
      const concurrent = await Promise.allSettled([
        auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
        auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
      ]);
      assert.equal(
        concurrent.filter((result) => result.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        concurrent.filter((result) => result.status === 'rejected').length,
        1,
      );
      await assert.rejects(() =>
        auth.deleteEmailAccount(googleUser.id, googleSession.id, code),
      );
      assert.equal(
        await client.user.count({ where: { id: googleUser.id } }),
        0,
      );
      const racingSubject = randomUUID();
      const racingUser = await client.user.create({
        data: {
          email: `${randomUUID()}@example.invalid`,
          displayName: 'Race test',
          passwordHash: await argon2.hash('safe-race-password'),
          identities: {
            create: { provider: 'google', subject: racingSubject },
          },
        },
      });
      const racingSession = await client.session.create({
        data: {
          userId: racingUser.id,
          tokenHash: randomBytes(32).toString('hex'),
          expiresAt: new Date(Date.now() + 60000),
        },
      });
      const race = await Promise.allSettled([
        identity.authenticateGoogle(
          {
            subject: racingSubject,
            email: racingUser.email,
            emailVerified: true,
          },
          new Date(Date.now() - 1000),
        ),
        auth.deletePasswordAccount(
          racingUser.id,
          racingSession.id,
          'safe-race-password',
        ),
      ]);
      assert.equal(race[1].status, 'fulfilled');
      assert.equal(
        await client.user.count({ where: { id: racingUser.id } }),
        0,
      );
      assert.equal(
        await client.session.count({ where: { userId: racingUser.id } }),
        0,
      );
    } finally {
      await client?.$disconnect();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
