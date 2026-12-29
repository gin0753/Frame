import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { DatabaseService } from '../database/database.service';
import type { Prisma } from '../generated/prisma/client';

export function communityAdministrator(userId: string) {
  const values = (process.env.FRAME_COMMUNITY_ADMIN_USER_IDS ?? '')
    .split(',')
    .map((value) => value.trim());
  return (
    values.length > 0 &&
    values.every((value) => z.uuid().safeParse(value).success) &&
    values.includes(userId)
  );
}

export async function requireVerifiedCommunityActor(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const actor = await tx.user.findUnique({
    where: { id: userId },
    select: {
      emailVerifiedAt: true,
      emailVerificationRequired: true,
      deletedAt: true,
    },
  });
  if (
    !actor ||
    actor.deletedAt ||
    !actor.emailVerifiedAt ||
    actor.emailVerificationRequired
  )
    throw new ForbiddenException();
}

@Injectable()
export class CommunityAdministratorGuard implements CanActivate {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  async canActivate(context: ExecutionContext) {
    const id = context.switchToHttp().getRequest<AuthenticatedRequest>()
      .frameUser?.id;
    if (!id || !communityAdministrator(id) || !this.db.client)
      throw new ForbiddenException();
    await requireVerifiedCommunityActor(this.db.client, id);
    return true;
  }
}
