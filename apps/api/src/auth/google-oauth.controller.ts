import {
  ConflictException,
  Controller,
  Get,
  Inject,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthConfig } from './auth.config';
import { AuthService } from './auth.service';
import { GoogleOAuthConfig } from './google-oauth.config';
import { GoogleOidcService } from './google-oidc.service';
import { IdentityService } from './identity.service';
import { OAuthTransactionService } from './oauth-transaction.service';
import { sessionCookie } from './session.guard';
import { setSessionCookie } from './session-cookie';
import { googleOAuthAvailabilitySchema } from '@frame/contracts';
import { randomUUID } from 'node:crypto';

@Controller('auth/google')
export class GoogleOAuthController {
  private readonly attempts = new Map<
    string,
    { count: number; until: number }
  >();
  constructor(
    @Inject(AuthConfig) private readonly authConfig: AuthConfig,
    @Inject(GoogleOAuthConfig) private readonly config: GoogleOAuthConfig,
    @Inject(GoogleOidcService) private readonly google: GoogleOidcService,
    @Inject(OAuthTransactionService)
    private readonly transactions: OAuthTransactionService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}
  private headers(response: Response) {
    response.set('Cache-Control', 'private, no-store');
    response.set('Referrer-Policy', 'no-referrer');
  }
  private allow(request: Request, kind: 'start' | 'callback') {
    const now = Date.now();
    for (const [key, item] of this.attempts)
      if (item.until <= now) this.attempts.delete(key);
    const key = `${request.socket.remoteAddress ?? 'unknown'}:${kind}`;
    let item = this.attempts.get(key);
    if (!item) {
      if (this.attempts.size >= 10000) return false;
      item = { count: 0, until: now + 60000 };
      this.attempts.set(key, item);
    }
    return ++item.count <= (kind === 'start' ? 10 : 20);
  }
  private async authenticated(request: Request) {
    try {
      await this.auth.current(sessionCookie(request, this.authConfig.cookie));
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) return false;
      throw error;
    }
  }
  private fail(
    response: Response,
    source: 'login' | 'register',
    error: string,
  ) {
    response.redirect(303, `/${source}?error=${error}`);
  }
  @Get('availability')
  availability(@Res() response: Response) {
    this.headers(response);
    return response.json(
      googleOAuthAvailabilitySchema.parse({
        available: this.config.status === 'available',
      }),
    );
  }
  @Get()
  async start(@Req() request: Request, @Res() response: Response) {
    this.headers(response);
    const params = new URL(request.originalUrl, 'http://internal.invalid')
      .searchParams;
    const values = params.getAll('source');
    const source =
      values.length === 1 && values[0] === 'register' ? 'register' : 'login';
    if (
      !this.allow(request, 'start') ||
      request.get('sec-fetch-site') === 'cross-site' ||
      values.length !== 1 ||
      !['login', 'register'].includes(values[0])
    )
      return this.fail(response, source, 'oauth_failed');
    if (this.config.status !== 'available')
      return this.fail(response, source, 'oauth_unavailable');
    let transaction:
      Awaited<ReturnType<OAuthTransactionService['create']>> | undefined;
    try {
      if (await this.authenticated(request)) return response.redirect(303, '/');
      transaction = await this.transactions.create(
        source,
        sessionCookie(request, this.transactions.cookieName),
      );
      const url = await this.google.authorizationUrl(transaction);
      this.transactions.setCookie(response, transaction.binding);
      return response.redirect(303, url.href);
    } catch {
      if (transaction) {
        try {
          await this.transactions.consume(
            transaction.state,
            transaction.binding,
          );
        } catch {
          /* expires naturally */
        }
      }
      return this.fail(response, source, 'oauth_unavailable');
    }
  }
  @Get('callback')
  async callback(@Req() request: Request, @Res() response: Response) {
    this.headers(response);
    if (!this.allow(request, 'callback'))
      return this.fail(response, 'login', 'oauth_failed');
    const query = request.originalUrl.split('?').slice(1).join('?');
    if (query.length > 4096)
      return this.fail(response, 'login', 'oauth_failed');
    const params = new URLSearchParams(query);
    for (const key of [
      'state',
      'code',
      'error',
      'iss',
      'error_description',
      'error_uri',
    ])
      if (params.getAll(key).length > 1)
        return this.fail(response, 'login', 'oauth_failed');
    const state = params.get('state');
    const code = params.get('code');
    const error = params.get('error');
    if (
      !state ||
      (code !== null && error !== null) ||
      (!code && !error) ||
      code === '' ||
      error === ''
    )
      return this.fail(response, 'login', 'oauth_failed');
    let transaction: Awaited<ReturnType<OAuthTransactionService['consume']>>;
    try {
      transaction = await this.transactions.consume(
        state,
        sessionCookie(request, this.transactions.cookieName),
      );
    } catch (failure) {
      const requestId = `req_${randomUUID()}`;
      response.set('X-Request-Id', requestId);
      console.warn(
        JSON.stringify({
          event: 'oauth_transaction_failure',
          requestId,
          operation: 'callback_consume',
          reason:
            failure instanceof UnauthorizedException
              ? 'invalid_or_expired'
              : 'unavailable',
        }),
      );
      return this.fail(
        response,
        'login',
        failure instanceof UnauthorizedException
          ? 'oauth_expired'
          : 'oauth_unavailable',
      );
    }
    const source = transaction.source === 'register' ? 'register' : 'login';
    try {
      if (await this.authenticated(request)) return response.redirect(303, '/');
      if (error)
        return this.fail(
          response,
          source,
          error === 'access_denied' ? 'oauth_cancelled' : 'oauth_failed',
        );
      if (this.config.status !== 'available')
        return this.fail(response, source, 'oauth_unavailable');
      const callback = new URL(this.config.callbackUri);
      callback.search = params.toString();
      const identity = await this.google.exchange(callback, {
        state,
        nonce: transaction.nonce,
        verifier: transaction.verifier,
      });
      const result = await this.identity.authenticateGoogle(
        identity,
        transaction.createdAt,
      );
      setSessionCookie(response, this.authConfig, result.token);
      return response.redirect(303, '/');
    } catch (failure) {
      return this.fail(
        response,
        source,
        failure instanceof ConflictException
          ? 'oauth_conflict'
          : failure instanceof UnauthorizedException
            ? 'oauth_failed'
            : 'oauth_unavailable',
      );
    }
  }
}
