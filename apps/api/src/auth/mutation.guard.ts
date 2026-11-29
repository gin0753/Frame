import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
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
    const request = context.switchToHttp().getRequest<Request>();
    if (
      request.get('origin') !== this.config.origin ||
      request.get('x-frame-client') !== 'web' ||
      !request.is('application/json')
    )
      throw new ForbiddenException();
    const policy = this.reflector.get<'login' | 'register'>(
      AUTH_THROTTLE,
      context.getHandler(),
    );
    if (!policy) return true;
    const now = Date.now();
    for (const [key, item] of this.attempts)
      if (item.until <= now) this.attempts.delete(key);
    const key = `${request.socket.remoteAddress ?? 'unknown'}:${policy}`;
    let item = this.attempts.get(key);
    if (!item) {
      if (this.attempts.size >= 10000)
        throw new HttpException('Rate limited', 429);
      item = { count: 0, until: now + 60000 };
      this.attempts.set(key, item);
    }
    if (++item.count > 5) throw new HttpException('Rate limited', 429);
    return true;
  }
}
