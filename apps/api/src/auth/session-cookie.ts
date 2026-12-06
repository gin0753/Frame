import type { Response } from 'express';
import type { AuthConfig } from './auth.config';

export function setSessionCookie(response: Response, config: AuthConfig, token: string) {
  response.cookie(config.cookie, token, { httpOnly: true, secure: config.secure, sameSite: 'lax', path: '/', maxAge: 7 * 24 * 60 * 60 * 1000 });
}
