import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { loginRequestSchema } from '@frame/contracts';
import { AuthConfig } from './auth.config';
import { createEmailTemplate } from './email-templates';
import type { EmailPurpose } from './email-policy';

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
  async send(to: string, purpose: EmailPurpose, token: string) {
    if (!this.available) throw new ServiceUnavailableException();
    const { subject, text, html } = createEmailTemplate(
      this.auth.origin,
      purpose,
      token,
    );
    const payload =
      this.mode === 'mailpit'
        ? {
            From: { Email: this.from, Name: 'FRAME' },
            To: [{ Email: to }],
            Subject: subject,
            Text: text,
            HTML: html,
          }
        : {
            from: `FRAME <${this.from}>`,
            to: [to],
            subject,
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
