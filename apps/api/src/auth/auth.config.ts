import { Injectable } from '@nestjs/common';
import { runtimeConfig } from '../config/runtime-config';

@Injectable()
export class AuthConfig {
  readonly origin: string;
  readonly secure: boolean;
  readonly cookie: string;
  constructor() {
    const config = runtimeConfig();
    const raw =
      process.env.FRAME_WEB_ORIGIN ??
      (config.nodeEnv === 'production' ? '' : 'http://localhost:3000');
    let origin: URL;
    try {
      origin = new URL(raw);
    } catch {
      throw new Error('Invalid FRAME_WEB_ORIGIN');
    }
    if (
      origin.origin !== raw ||
      !['http:', 'https:'].includes(origin.protocol) ||
      (config.nodeEnv === 'production' && origin.protocol !== 'https:')
    )
      throw new Error('Invalid FRAME_WEB_ORIGIN');
    const mode =
      process.env.FRAME_AUTH_COOKIE_MODE ??
      (config.nodeEnv === 'production' ? '' : 'local');
    if (
      !['secure', 'local'].includes(mode) ||
      (config.nodeEnv === 'production' && mode !== 'secure') ||
      (mode === 'secure' && origin.protocol !== 'https:') ||
      (mode === 'local' &&
        (config.nodeEnv === 'production' ||
          origin.protocol !== 'http:' ||
          !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))
    )
      throw new Error('Invalid FRAME_AUTH_COOKIE_MODE');
    if (config.nodeEnv === 'production' && !process.env.DATABASE_URL)
      throw new Error('Database required for authentication');
    this.origin = raw;
    this.secure = mode === 'secure';
    this.cookie = this.secure ? '__Host-frame_session' : 'frame_session';
  }
}
