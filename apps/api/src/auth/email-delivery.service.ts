import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { loginRequestSchema } from '@frame/contracts';
import { AuthConfig } from './auth.config';

// No SDK or SMTP dependency. Mailpit's send API is strictly local/development-only.
@Injectable()
export class EmailDelivery {
  readonly mode: 'disabled' | 'mailpit' | 'resend';
  readonly from: string;
  private readonly endpoint: string;
  constructor(@Inject(AuthConfig) private readonly auth: AuthConfig) {
    const mode = process.env.FRAME_EMAIL_DELIVERY ?? 'disabled';
    if (!['disabled', 'mailpit', 'resend'].includes(mode))
      throw new Error('Invalid email configuration');
    this.mode = mode as typeof this.mode;
    this.from = process.env.FRAME_EMAIL_FROM ?? 'hello@frame.test';
    if (!loginRequestSchema.shape.email.safeParse(this.from).success)
      throw new Error('Invalid email sender');
    this.endpoint = 'https://api.resend.com/emails';
    if (this.mode === 'mailpit') {
      const raw = process.env.FRAME_MAILPIT_ORIGIN ?? 'http://127.0.0.1:8025';
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        throw new Error('Invalid local mail configuration');
      }
      if (
        process.env.NODE_ENV === 'production' ||
        url.origin !== raw ||
        url.protocol !== 'http:' ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )
        throw new Error('Mailpit is local development only');
      this.endpoint = raw + '/api/v1/send';
    }
    if (
      this.mode === 'resend' &&
      (!process.env.FRAME_EMAIL_FROM ||
        !/^[\x21-\x7e]{1,1024}$/.test(process.env.RESEND_API_KEY ?? ''))
    )
      throw new Error('Incomplete email configuration');
  }
  get available() {
    return this.mode !== 'disabled';
  }
  async send(
    to: string,
    purpose: 'verify' | 'reset' | 'delete',
    token: string,
  ) {
    if (!this.available) throw new ServiceUnavailableException();
    const action =
      purpose === 'delete'
        ? 'Confirm account deletion'
        : purpose === 'verify'
          ? 'Verify your email'
          : 'Reset your password';
    const expiry =
      purpose === 'delete'
        ? '10 minutes'
        : purpose === 'verify'
          ? '24 hours'
          : '30 minutes';
    // Fragment is never transmitted in the HTTP request, Referer or server logs.
    const link = `${this.auth.origin}/${purpose === 'verify' ? 'verify-email' : 'reset-password'}#token=${token}`;
    const instruction =
      purpose === 'delete'
        ? `Enter this code in your open FRAME account settings: ${token}\nThis code expires in ${expiry}.`
        : `${action} and choose your password. This link expires in ${expiry}.\n${link}`;
    const text = `FRAME\n\n${instruction}\n\nIf you did not request this, you can ignore this email. ${purpose === 'delete' ? 'Your account is not deleted until you explicitly confirm.' : 'No password changes occur until you explicitly confirm.'}`;
    const html =
      purpose === 'delete'
        ? `<p>FRAME account deletion</p><p>Enter this code in your open account settings: <strong>${token}</strong></p><p>Expires in ${expiry}. If you did not request this, ignore this message.</p>`
        : `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"></head><body style="margin:0;background:#101113;color:#f4f2ee;font-family:Arial,sans-serif"><main style="max-width:520px;margin:auto;padding:48px 24px"><p style="color:#d99c67;letter-spacing:4px">FRAME</p><h1 style="font-family:Georgia,serif;font-weight:400;font-size:36px">${action}.</h1><p style="line-height:1.7">${`Choose a password to securely confirm this request. Your link expires in ${expiry}.`}</p>${`<a href="${link}" style="display:inline-block;background:#d99c67;color:#101113;padding:16px 24px;border-radius:6px;font-weight:bold;text-decoration:none">${action}</a>`}<p style="color:#a7a8ac;line-height:1.7;margin-top:32px">If you did not request this, you can ignore this email. Opening a link alone does not change your account.</p></main></body></html>`;
    const payload =
      this.mode === 'mailpit'
        ? {
            From: { Email: this.from, Name: 'FRAME' },
            To: [{ Email: to }],
            Subject: action + ' — FRAME',
            Text: text,
            HTML: html,
          }
        : {
            from: `FRAME <${this.from}>`,
            to: [to],
            subject: action + ' — FRAME',
            text,
            html,
          };
    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.mode === 'resend'
            ? { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }
            : {}),
        },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) throw new Error();
      // Do not log or retain provider bodies: they may contain private content.
      await response.body?.cancel();
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
