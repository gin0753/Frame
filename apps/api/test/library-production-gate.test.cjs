const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LibraryIsolationGuard } = require('../dist/library/library.controller');

test('production Library requires explicit, consistent fresh-population configuration', async () => {
  const previous = { ...process.env };
  try {
    for (const key of [
      'FRAME_LIBRARY_DEV_ENABLED',
      'FRAME_LIBRARY_DEV_ATTESTATION',
      'FRAME_LIBRARY_ISOLATED_TEST_MODE',
      'FRAME_LIBRARY_PRODUCTION_ENABLED',
      'FRAME_LIBRARY_PRODUCTION_DATASET',
    ])
      delete process.env[key];
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://release_user@db.invalid/frame';
    const guard = new LibraryIsolationGuard({ client: {}, schema: 'public' });
    await assert.rejects(() => guard.canActivate());
    process.env.FRAME_LIBRARY_PRODUCTION_ENABLED = 'true';
    await assert.rejects(() => guard.canActivate());
    process.env.FRAME_LIBRARY_PRODUCTION_DATASET = 'fresh';
    assert.equal(await guard.canActivate(), true);
    process.env.FRAME_LIBRARY_DEV_ENABLED = 'true';
    await assert.rejects(() => guard.canActivate());
    delete process.env.FRAME_LIBRARY_DEV_ENABLED;
    process.env.DATABASE_URL = 'postgresql://frame_dev@127.0.0.1/frame_dev';
    await assert.rejects(() => guard.canActivate());
  } finally {
    for (const key of Object.keys(process.env))
      if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});
