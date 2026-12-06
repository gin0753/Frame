import { Inject, Injectable } from '@nestjs/common';
import { AuthConfig } from './auth.config';

@Injectable()
export class GoogleOAuthConfig {
  readonly status: 'disabled' | 'misconfigured' | 'available';
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly callbackUri: string;
  constructor(@Inject(AuthConfig) auth: AuthConfig) {
    const id = process.env.GOOGLE_CLIENT_ID;
    const secret = process.env.GOOGLE_CLIENT_SECRET;
    this.status = id === undefined && secret === undefined ? 'disabled' :
      id && secret && id.trim() === id && secret.trim() === secret ? 'available' : 'misconfigured';
    if (this.status === 'available') {
      this.clientId = id;
      this.clientSecret = secret;
    }
    this.callbackUri = `${auth.origin}/api/v1/auth/google/callback`;
  }
}
