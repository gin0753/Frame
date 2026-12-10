import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { loginRequestSchema } from '@frame/contracts';
import * as oidc from 'openid-client';
import { GoogleOAuthConfig } from './google-oauth.config';
import type { VerifiedGoogleIdentity } from './identity.service';

@Injectable()
export class GoogleOidcService {
  private pending?: Promise<oidc.Configuration>;
  constructor(
    @Inject(GoogleOAuthConfig) private readonly config: GoogleOAuthConfig,
  ) {}

  private configuration(): Promise<oidc.Configuration> {
    if (
      this.config.status !== 'available' ||
      !this.config.clientId ||
      !this.config.clientSecret
    )
      throw new ServiceUnavailableException();
    if (!this.pending) {
      const attempt = oidc
        .discovery(
          new URL('https://accounts.google.com'),
          this.config.clientId,
          undefined,
          oidc.ClientSecretPost(this.config.clientSecret),
          { timeout: 3, execute: [oidc.enableNonRepudiationChecks] },
        )
        .then((config) => {
          const metadata = config.serverMetadata();
          if (
            !metadata.jwks_uri ||
            new URL(metadata.jwks_uri).protocol !== 'https:'
          )
            throw new Error('Invalid provider metadata');
          return config;
        });
      this.pending = attempt;
      void attempt.catch(() => {
        if (this.pending === attempt) this.pending = undefined;
      });
    }
    return this.pending;
  }

  async authorizationUrl(input: {
    state: string;
    nonce: string;
    challenge: string;
  }): Promise<URL> {
    try {
      return oidc.buildAuthorizationUrl(await this.configuration(), {
        response_type: 'code',
        scope: 'openid email profile',
        redirect_uri: this.config.callbackUri,
        state: input.state,
        nonce: input.nonce,
        code_challenge: input.challenge,
        code_challenge_method: 'S256',
      });
    } catch {
      throw new ServiceUnavailableException();
    }
  }

  async exchange(
    callback: URL,
    checks: { state: string; nonce: string; verifier: string },
  ): Promise<VerifiedGoogleIdentity> {
    let provider: oidc.Configuration;
    try {
      provider = await this.configuration();
    } catch {
      throw new ServiceUnavailableException();
    }
    try {
      const tokens = await oidc.authorizationCodeGrant(
        provider,
        callback,
        {
          expectedState: checks.state,
          expectedNonce: checks.nonce,
          pkceCodeVerifier: checks.verifier,
          idTokenExpected: true,
        },
        { redirect_uri: this.config.callbackUri },
      );
      const claims = tokens.claims();
      if (
        !claims ||
        typeof claims.sub !== 'string' ||
        !/^[\x21-\x7e]{1,255}$/.test(claims.sub) ||
        claims.email_verified !== true ||
        !loginRequestSchema.shape.email.safeParse(claims.email).success ||
        (claims.azp !== undefined && claims.azp !== this.config.clientId) ||
        (Array.isArray(claims.aud) &&
          claims.aud.length > 1 &&
          claims.azp !== this.config.clientId)
      )
        throw new UnauthorizedException();
      return {
        subject: claims.sub,
        email: claims.email,
        emailVerified: true,
        displayName: claims.name,
        picture: claims.picture,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      if (
        error instanceof oidc.ClientError &&
        error.code &&
        [
          'OAUTH_INVALID_RESPONSE',
          'OAUTH_JWT_TIMESTAMP_CHECK_FAILED',
          'OAUTH_JWT_CLAIM_COMPARISON_FAILED',
        ].includes(error.code)
      )
        throw new UnauthorizedException();
      throw new ServiceUnavailableException();
    }
  }
}
