const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createEmailTemplate } = require('../dist/auth/email-templates');
const { EMAIL_ACTION_LIFETIME_MS } = require('../dist/auth/email-policy');

const origin = 'https://frame.example';
const token = 'a'.repeat(43);
const cases = [
  ['verify', 'Verify your email — FRAME', 'Verify your email.', '24 hours'],
  [
    'reset',
    'Reset your password — FRAME',
    'Reset your password.',
    '30 minutes',
  ],
  [
    'delete',
    'Confirm account deletion — FRAME',
    'Confirm account deletion.',
    '10 minutes',
  ],
];

for (const [purpose, subject, heading, expiry] of cases) {
  test(`${purpose}: distinct subject, shared accessible layout, expiry and plain text`, () => {
    const message = createEmailTemplate(origin, purpose, token);
    assert.equal(message.subject, subject);
    for (const body of [message.html, message.text]) {
      assert.ok(body.includes(heading));
      assert.ok(body.includes(expiry));
      assert.match(body, /ignore this email/);
    }
    assert.match(message.html, /<html lang="en">/);
    assert.match(message.html, /name="viewport"/);
    assert.match(message.html, /max-width:560px/);
    assert.match(message.html, /role="presentation"/);
    assert.match(message.html, /#101113/);
    assert.match(message.html, /#d7af89/);
    assert.doesNotMatch(message.html, /<script|<img|<link|@import|url\(/i);
    assert.doesNotMatch(message.text, /<html|<table|<a /);
  });
}

test('verification explains explicit proof, original-tab setup and independent continuation', () => {
  const message = createEmailTemplate(origin, 'verify', token);
  for (const body of [message.text, message.html]) {
    assert.match(body, /Select Verify email on the confirmation page/);
    assert.match(body, /original registration tab/);
    assert.match(body, /Continue here instead on the verification page/);
    assert.ok(body.includes(`${origin}/verify-email#token=${token}`));
    assert.doesNotMatch(body, /reset-password/);
  }
});

test('password recovery explains saving a new password and session revocation', () => {
  const message = createEmailTemplate(origin, 'reset', token);
  for (const body of [message.text, message.html]) {
    assert.ok(body.includes(`${origin}/reset-password#token=${token}`));
    assert.match(body, /signs you out on every device/);
    assert.match(body, /unchanged until you save a new one/);
    assert.doesNotMatch(body, /registration tab|verify-email/);
  }
});

test('deletion has a prominent exact code, explicit confirmation guidance and no token link', () => {
  const code = 'aB3_dE6-fG9x';
  const message = createEmailTemplate(origin, 'delete', code);
  for (const body of [message.text, message.html]) {
    assert.ok(body.includes(code));
    assert.match(body, /open FRAME account settings/);
    assert.match(body, /explicitly confirm deletion/);
    assert.match(body, /Entering the code alone does not delete/);
  }
  assert.match(message.html, /Verification code/);
  assert.match(message.html, /font-family:'Courier New',Courier,monospace/);
  assert.doesNotMatch(
    message.html,
    /href=|#token=|reset-password|verify-email/,
  );
});

test('proof is URL-encoded inside a fragment; deletion code is HTML-escaped', () => {
  const unsafe = `a&<img src=x onerror="bad">'#+?`;
  for (const purpose of ['verify', 'reset']) {
    const message = createEmailTemplate(origin, purpose, unsafe);
    assert.ok(
      message.html.includes(
        `#token=${encodeURIComponent(unsafe).replace(/'/g, '&#39;')}`,
      ),
    );
    assert.ok(message.text.includes(`#token=${encodeURIComponent(unsafe)}`));
    assert.doesNotMatch(message.html, /<img|onerror="/);
  }
  const deletion = createEmailTemplate(origin, 'delete', unsafe);
  assert.ok(
    deletion.html.includes(
      'a&amp;&lt;img src=x onerror=&quot;bad&quot;&gt;&#39;#+?',
    ),
  );
  assert.doesNotMatch(deletion.html, /<img/);
  assert.ok(deletion.text.includes(unsafe));
});

test('canonical origin is retained and escaped in HTML attributes', () => {
  const message = createEmailTemplate('http://127.0.0.1:3000', 'verify', token);
  const href = message.html.match(/href="([^"]+)"/)[1];
  assert.equal(new URL(href).origin, 'http://127.0.0.1:3000');
  assert.equal(new URL(href).search, '');
  assert.equal(new URL(href).hash, '#token=' + token);
  const escaped = createEmailTemplate(
    `https://frame.example/?x="&y='<`,
    'verify',
    token,
  );
  assert.match(escaped.html, /x=&quot;&amp;y=&#39;&lt;/);
});

test('shared expiry policy retains every existing token lifetime', () => {
  assert.deepEqual(EMAIL_ACTION_LIFETIME_MS, {
    verify: 86400000,
    reset: 1800000,
    delete: 600000,
  });
  assert.equal(Object.isFrozen(EMAIL_ACTION_LIFETIME_MS), true);
});
