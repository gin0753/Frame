import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { emailAddressRequestSchema } from '@frame/contracts';
import type { AuthenticatedRequest } from './session.guard';
import { Reflector } from '@nestjs/core';
import { AuthConfig } from './auth.config';

export const AUTH_THROTTLE = 'frame:auth:throttle';
@Injectable()
export class MutationGuard implements CanActivate {
  private readonly attempts = new Map<
    string,
    { count: number; until: number }
  >();
  constructor(
    @Inject(AuthConfig) private readonly config: AuthConfig,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (
      request.get('origin') !== this.config.origin ||
      request.get('x-frame-client') !== 'web' ||
      !request.is('application/json')
    )
      throw new ForbiddenException();
    const policy = this.reflector.get<
      | 'login'
      | 'register'
      | 'profile'
      | 'library'
      | 'community-report'
      | 'community-moderation'
      | 'password-change'
      | 'email-verify'
      | 'email-reset'
      | 'email-consume'
      | 'email-status'
    >(AUTH_THROTTLE, context.getHandler());
    if (!policy) return true;
    const now = Date.now();
    for (const [key, item] of this.attempts)
      if (item.until <= now) this.attempts.delete(key);
    const address = request.socket.remoteAddress ?? 'unknown';
    if (
      (policy === 'profile' ||
        policy === 'password-change' ||
        policy === 'library' ||
        policy === 'community-report' ||
        policy === 'community-moderation') &&
      !request.frameUser
    )
      throw new UnauthorizedException();
    // Optional intent precondition for account UI requests. A different tab can
    // change the cookie without changing this page's displayed identity.
    const expectedUser = request.get('x-frame-user');
    if (
      (policy === 'profile' ||
        policy === 'password-change' ||
        policy === 'library' ||
        policy === 'community-report' ||
        policy === 'community-moderation') &&
      expectedUser !== undefined &&
      expectedUser !== request.frameUser!.id
    )
      throw new UnauthorizedException();
    const email = emailAddressRequestSchema.safeParse(
      policy === 'register' || policy === 'email-verify'
        ? { email: request.body?.email }
        : request.body,
    );
    const emailKey = email.success
      ? createHash('sha256').update(email.data.email).digest('hex')
      : undefined;
    const limits: Array<[string, number]> = policy.startsWith('email-')
      ? [
          [`${policy}:address:${address}`, policy === 'email-status' ? 60 : 10],
          ...(emailKey
            ? [[`${policy}:email:${emailKey}`, 3] as [string, number]]
            : []),
        ]
      : policy === 'password-change'
        ? [
            [`password-change:account:${request.frameUser!.id}`, 5],
            [`password-change:address:${address}`, 20],
          ]
        : policy === 'community-report' || policy === 'community-moderation'
          ? [
              [
                `${policy}:account:${request.frameUser!.id}`,
                policy === 'community-report' ? 5 : 30,
              ],
              [
                `${policy}:address:${address}`,
                policy === 'community-report' ? 20 : 90,
              ],
            ]
          : policy === 'library'
            ? [
                [`library:account:${request.frameUser!.id}`, 60],
                [`library:address:${address}`, 180],
              ]
            : policy === 'profile'
              ? [
                  [`profile:account:${request.frameUser!.id}`, 10],
                  [`profile:address:${address}`, 30],
                ]
              : [[`${address}:${policy}`, 5]];
    // Shared across registration and both action requests to prevent bypass by
    // switching endpoints. Existing individual limits remain in force.
    if (
      emailKey &&
      ['register', 'email-verify', 'email-reset'].includes(policy)
    )
      limits.push([`email-request:mailbox:${emailKey}`, 6]);
    const missing = limits.filter(([key]) => !this.attempts.has(key)).length;
    if (this.attempts.size + missing > 10000)
      throw new HttpException('Rate limited', 429);
    let exceeded = false;
    for (const [key, limit] of limits) {
      let item = this.attempts.get(key);
      if (!item) {
        item = { count: 0, until: now + 60000 };
        this.attempts.set(key, item);
      }
      if (++item.count > limit) exceeded = true;
    }
    if (exceeded) throw new HttpException('Rate limited', 429);
    return true;
  }
}
