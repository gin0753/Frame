import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { UpdateProfileRequest } from '@frame/contracts';
import { Prisma } from '../generated/prisma/client';
import { DatabaseService } from '../database/database.service';
import { projectPublicUser, publicUserSelect } from '../common/public-user';

@Injectable()
export class UsersService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async updateProfile(userId: string, input: UpdateProfileRequest) {
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    try {
      // Evaluate equality and eligibility at the write, not against a guard snapshot.
      await client.user.updateMany({
        where: {
          id: userId,
          deletedAt: null,
          displayName: { not: input.displayName },
        },
        data: { displayName: input.displayName },
      });
      // A concurrent edit may win before this read; return actual confirmed state.
      const user = await client.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: publicUserSelect,
      });
      if (!user) throw new UnauthorizedException();
      return projectPublicUser(user);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientInitializationError ||
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          [
            'P1000',
            'P1001',
            'P1002',
            'P1008',
            'P1017',
            'P2024',
            'P2037',
          ].includes(error.code))
      )
        throw new ServiceUnavailableException();
      // Unexpected faults retain the global filter's sanitized 500 policy.
      throw error;
    }
  }
}
