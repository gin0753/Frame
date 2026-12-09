import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { PublicUser } from '@frame/contracts';
import type { Request } from 'express';
import { AuthConfig } from './auth.config';
import { AuthService } from './auth.service';

export type AuthenticatedRequest = Request & {
  frameUser?: PublicUser;
  frameSessionId?: string;
};
export function sessionCookie(
  request: Request,
  name: string,
): string | undefined {
  const matches = (request.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : undefined;
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthConfig) private readonly config: AuthConfig,
  ) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const session = await this.auth.currentSession(
      sessionCookie(request, this.config.cookie),
    );
    request.frameUser = session.user;
    request.frameSessionId = session.sessionId;
    return true;
  }
}
