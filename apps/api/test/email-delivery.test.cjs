const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EmailDelivery } = require('../dist/auth/email-delivery.service');
const names = [
  'FRAME_EMAIL_DELIVERY',
  'FRAME_MAILPIT_ORIGIN',
  'FRAME_EMAIL_FROM',
  'RESEND_API_KEY',
  'NODE_ENV',
];
async function scoped(run) {
  const values = Object.fromEntries(names.map((n) => [n, process.env[n]])),
    fetch = global.fetch;
  try {
    for (const n of names) delete process.env[n];
    await run();
  } finally {
    global.fetch = fetch;
    for (const n of names)
      if (values[n] === undefined) delete process.env[n];
      else process.env[n] = values[n];
  }
}
test('email disabled by default, local Mailpit fails closed outside loopback/development', () =>
  scoped(async () => {
    assert.equal(
      new EmailDelivery({ origin: 'http://localhost:3000' }).available,
      false,
    );
    process.env.FRAME_EMAIL_DELIVERY = 'mailpit';
    assert.equal(
      new EmailDelivery({ origin: 'http://localhost:3000' }).available,
      true,
    );
    for (const bad of [
      'http://evil.test',
      'http://user@localhost:8025',
      'http://localhost:8025/path',
    ]) {
      process.env.FRAME_MAILPIT_ORIGIN = bad;
      assert.throws(
        () => new EmailDelivery({ origin: 'http://localhost:3000' }),
      );
    }
    delete process.env.FRAME_MAILPIT_ORIGIN;
    process.env.NODE_ENV = 'production';
    assert.throws(() => new EmailDelivery({ origin: 'https://frame.example' }));
  }));
test('trusted fragment links and action-only templates use the configured boundary', () =>
  scoped(async () => {
    process.env.FRAME_EMAIL_DELIVERY = 'mailpit';
    const sent = [];
    global.fetch = async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body), init });
      return new Response('{}');
    };
    const mail = new EmailDelivery({ origin: 'http://localhost:3000' });
    const token = 'a'.repeat(43);
    await mail.send('reader@example.test', 'verify', token);
    await mail.send('reader@example.test', 'reset', token);
    await mail.send('reader@example.test', 'delete', 'aB3_dE6-fG9x');
    assert.equal(sent[0].url, 'http://127.0.0.1:8025/api/v1/send');
    assert.ok(sent[0].body.Text.includes('/verify-email#token=' + token));
    assert.ok(sent[0].body.HTML.includes('24 hours'));
    assert.ok(sent[1].body.HTML.includes('/reset-password#token=' + token));
    assert.equal(sent[0].body.Subject, 'Verify your email — FRAME');
    assert.equal(sent[1].body.Subject, 'Reset your password — FRAME');
    assert.equal(sent[2].body.Subject, 'Confirm account deletion — FRAME');
    assert.ok(sent[2].body.Text.includes('aB3_dE6-fG9x'));
    assert.ok(sent[2].body.HTML.includes('10 minutes'));
    assert.ok(!sent[2].body.HTML.includes('href='));
    assert.equal(sent[0].init.redirect, 'error');
  }));
test('optional Resend uses fixed HTTPS endpoint; missing config, redirects and provider errors are sanitized', () =>
  scoped(async () => {
    process.env.FRAME_EMAIL_DELIVERY = 'resend';
    assert.throws(() => new EmailDelivery({ origin: 'https://frame.example' }));
    process.env.FRAME_EMAIL_FROM = 'hello@example.test';
    process.env.RESEND_API_KEY = 'synthetic-test-key';
    let observed;
    global.fetch = async (url, init) => {
      observed = { url, init };
      return new Response('', { status: 503 });
    };
    const mail = new EmailDelivery({ origin: 'https://frame.example' });
    await assert.rejects(
      mail.send('reader@example.test', 'reset', 'a'.repeat(43)),
      { status: 503 },
    );
    assert.equal(observed.url, 'https://api.resend.com/emails');
    assert.equal(
      observed.init.headers.Authorization,
      'Bearer synthetic-test-key',
    );
    global.fetch = async (url, init) => {
      observed = { url, init };
      return new Response('{}');
    };
    for (const purpose of ['verify', 'reset', 'delete']) {
      await mail.send('reader@example.test', purpose, 'synthetic-token');
      const payload = JSON.parse(observed.init.body);
      assert.equal(payload.from, 'FRAME <hello@example.test>');
      assert.deepEqual(payload.to, ['reader@example.test']);
      assert.ok(payload.subject.endsWith('— FRAME'));
      assert.ok(payload.html.includes('<!doctype html>'));
      assert.ok(payload.text.includes('FRAME'));
      assert.equal(observed.init.redirect, 'error');
    }
  }));
