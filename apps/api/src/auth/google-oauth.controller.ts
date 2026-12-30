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
import { GoogleOAuthConfig } from './google-oauth.config';
import { GoogleOidcService } from './google-oidc.service';
import { IdentityService } from './identity.service';
import { OAuthTransactionService } from './oauth-transaction.service';
import { sessionCookie } from './session.guard';
import { setSessionCookie } from './session-cookie';
import {
  googleOAuthAvailabilitySchema,
  validatedAuthDestination,
} from '@frame/contracts';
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
  private canonical(request: Request) {
    const origin = new URL(this.authConfig.origin);
    // Ingress supplies the browser host/protocol. These values only determine
    // equality; redirect targets always come from trusted configuration.
    return (
      (request.get('x-forwarded-host') ?? request.get('host')) ===
        origin.host &&
      (request.get('x-forwarded-proto') ?? request.protocol) ===
        origin.protocol.slice(0, -1)
    );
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
    const destinations = params.getAll('next');
    const destination =
      destinations.length === 0
        ? '/'
        : destinations.length === 1
          ? validatedAuthDestination(destinations[0])
          : null;
    if (!this.canonical(request)) {
      // A cross-host redirect chain retains cross-site Fetch Metadata. Re-enter
      // the canonical auth page before a new, same-origin user activation.
      const target = new URL(`/${source}`, this.authConfig.origin);
      if (destination && destination !== '/')
        target.searchParams.set('next', destination);
      return response.redirect(303, target.href);
    }
    if (
      !this.allow(request, 'start') ||
      request.get('sec-fetch-site') === 'cross-site' ||
      values.length !== 1 ||
      !['login', 'register'].includes(values[0]) ||
      destination === null
    )
      return this.fail(response, source, 'oauth_failed');
    if (this.config.status !== 'available')
      return this.fail(response, source, 'oauth_unavailable');
    let transaction:
      Awaited<ReturnType<OAuthTransactionService['create']>> | undefined;
    try {
      transaction = await this.transactions.create(
        source,
        sessionCookie(request, this.transactions.cookieName),
        destination,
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
    if (!this.canonical(request)) {
      const target = new URL(
        '/api/v1/auth/google/callback',
        this.authConfig.origin,
      );
      target.search = new URL(
        request.originalUrl,
        this.authConfig.origin,
      ).search;
      return response.redirect(303, target.href);
    }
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
      return response.redirect(303, transaction.destination);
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
