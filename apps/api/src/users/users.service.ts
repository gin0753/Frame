import {
  Inject,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  UpdateProfileRequest,
  UpdateGenrePreferencesRequest,
} from '@frame/contracts';
import { Prisma } from '../generated/prisma/client';
import { DatabaseService } from '../database/database.service';
import { projectPublicUser, publicUserSelect } from '../common/public-user';
import { CatalogService } from '../catalog/catalog.service';

@Injectable()
export class UsersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  async getGenrePreferences(userId: string) {
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const user = await client.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { preferredGenreIds: true },
    });
    if (!user) throw new UnauthorizedException();
    return { genreIds: [...user.preferredGenreIds].sort((a, b) => a - b) };
  }

  async updateGenrePreferences(
    userId: string,
    input: UpdateGenrePreferencesRequest,
  ) {
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    // Clearing works even when the provider is unavailable. Do not catch and
    // misclassify catalog failures as invalid genre selections.
    if (input.genreIds.length) {
      const genres = await this.catalog.genres();
      const valid = new Set(genres.items.map((genre) => genre.id));
      if (input.genreIds.some((id) => !valid.has(id)))
        throw new BadRequestException();
    }
    const genreIds = [...input.genreIds].sort((a, b) => a - b);
    // The write rechecks active ownership after catalog I/O. An account removed
    // concurrently cannot be recreated or receive an orphaned preference record.
    const result = await client.user.updateMany({
      where: { id: userId, deletedAt: null },
      data: { preferredGenreIds: genreIds },
    });
    if (!result.count) throw new UnauthorizedException();
    return this.getGenrePreferences(userId);
  }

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
