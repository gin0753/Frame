const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseEnv } = require('node:util');

test(
  'isolated development schema permits real registration and private Library access',
  { timeout: 30000 },
  async () => {
    const values = parseEnv(
      readFileSync(resolve(__dirname, '../../../.env.library.local'), 'utf8'),
    );
    const previous = { ...process.env };
    Object.assign(process.env, values, {
      FRAME_EMAIL_DELIVERY: 'disabled',
      NODE_ENV: 'development',
      TMDB_ENABLED: 'false',
    });
    const { createApp } = require('../dist/main');
    const { DatabaseService } = require('../dist/database/database.service');
    let app;
    let id;
    try {
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const headers = {
        origin: 'http://localhost:3000',
        'x-frame-client': 'web',
        'content-type': 'application/json',
      };
      const register = await fetch(`${origin}/api/v1/auth/register`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: `${randomUUID()}@example.invalid`,
          displayName: 'Library test',
          password: 'safe-test-password-123',
        }),
      });
      assert.equal(register.status, 201);
      id = (await register.json()).user.id;
      const cookie = register.headers.get('set-cookie').split(';')[0];
      const patch = await fetch(`${origin}/api/v1/me/library/550`, {
        method: 'PATCH',
        headers: { ...headers, cookie, 'X-Frame-Expected-User-Id': id },
        body: JSON.stringify({ isFavorite: true, inWatchlist: true }),
      });
      assert.equal(patch.status, 200);
      assert.equal((await patch.json()).isFavorite, true);
      const request = () =>
        fetch(`${origin}/api/v1/me/library?collection=favorites`, {
          headers: { cookie, 'X-Frame-Expected-User-Id': id },
        });
      assert.equal((await (await request()).json()).total, 1);
      const attestation = process.env.FRAME_LIBRARY_DEV_ATTESTATION;
      process.env.FRAME_LIBRARY_DEV_ATTESTATION = '1:1';
      assert.equal((await request()).status, 503);
      process.env.FRAME_LIBRARY_DEV_ATTESTATION = attestation;
      const databaseUrl = process.env.DATABASE_URL;
      const unsafeUrl = new URL(databaseUrl);
      unsafeUrl.searchParams.set('schema', 'public');
      process.env.DATABASE_URL = unsafeUrl.href;
      assert.equal((await request()).status, 503);
      process.env.DATABASE_URL = databaseUrl;
      process.env.FRAME_LIBRARY_DEV_ENABLED = 'false';
      assert.equal((await request()).status, 503);
      process.env.FRAME_LIBRARY_DEV_ENABLED = 'true';
      process.env.NODE_ENV = 'production';
      assert.equal((await request()).status, 503);
    } finally {
      if (id)
        await app.get(DatabaseService).client.user.delete({ where: { id } });
      await app?.close();
      for (const key of Object.keys(process.env))
        if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
    }
  },
);
