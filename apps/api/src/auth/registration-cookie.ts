import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { AuthConfig } from './auth.config';
import { sessionCookie } from './session.guard';

export function registrationBrowser(request: Request, config: AuthConfig) {
  const value = sessionCookie(
    request,
    config.secure ? '__Host-frame_registration' : 'frame_registration',
  );
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}

// A browser secret is never returned to JavaScript or sent in notifications.
export function ensureRegistrationBrowser(
  request: Request,
  config: AuthConfig,
) {
  return (
    registrationBrowser(request, config) ??
    randomBytes(32).toString('base64url')
  );
}

export function setRegistrationBrowser(
  response: Response,
  config: AuthConfig,
  secret: string,
) {
  response.cookie(
    config.secure ? '__Host-frame_registration' : 'frame_registration',
    secret,
    {
      httpOnly: true,
      secure: config.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 86400000,
    },
  );
}
