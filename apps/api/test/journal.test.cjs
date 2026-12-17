const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  JournalProductionGuard,
} = require('../dist/journal/journal-production.guard');
test('Journal remains disabled in production even if Library is enabled', () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.throws(() => new JournalProductionGuard().canActivate(), {
      status: 503,
    });
    process.env.NODE_ENV = 'test';
    assert.equal(new JournalProductionGuard().canActivate(), true);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
