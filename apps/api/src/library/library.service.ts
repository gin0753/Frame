import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  libraryPatchSchema,
  libraryRemovalSchema,
  type LibraryPatch,
  type LibraryRemoval,
} from '@frame/contracts';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class LibraryService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async collection(
    userId: string,
    collection: 'watchlist' | 'favorites' | 'watched',
    page: number,
    sort: 'updated' | 'viewed' = 'updated',
  ) {
    if (
      !['watchlist', 'favorites', 'watched'].includes(collection) ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 500
    )
      throw new BadRequestException();
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const flag = {
      watchlist: 'inWatchlist',
      favorites: 'isFavorite',
      watched: 'isWatched',
    } as const;
    const where = { userId, [flag[collection]]: true };
    return client.$transaction(
      async (tx) => {
        const total = await tx.libraryEntry.count({ where });
        const entries = await tx.libraryEntry.findMany({
          where,
          orderBy:
            sort === 'viewed'
              ? [{ viewedOn: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }]
              : [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * 20,
          take: 20,
        });
        return { entries, page, pageSize: 20, total };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async candidates(
    userId: string,
    collection: 'watchlist' | 'favorites' | 'watched',
  ) {
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const flag = {
      watchlist: 'inWatchlist',
      favorites: 'isFavorite',
      watched: 'isWatched',
    } as const;
    return client.libraryEntry.findMany({
      where: { userId, [flag[collection]]: true },
      orderBy: { id: 'asc' },
      take: 101,
    });
  }

  async memberships(userId: string, ids: number[]) {
    const unique = [...new Set(ids)];
    if (
      ids.length < 1 ||
      ids.length > 100 ||
      ids.some((id) => !Number.isInteger(id) || id < 1 || id > 2147483647)
    )
      throw new BadRequestException();
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const rows = await client.libraryEntry.findMany({
      where: { userId, tmdbMovieId: { in: unique } },
    });
    const byId = new Map(rows.map((row) => [row.tmdbMovieId, row]));
    return {
      items: unique.map((tmdbMovieId) => {
        const row = byId.get(tmdbMovieId);
        return {
          tmdbMovieId,
          inWatchlist: row?.inWatchlist ?? false,
          isFavorite: row?.isFavorite ?? false,
          isWatched: row?.isWatched ?? false,
          viewedOn: row?.viewedOn?.toISOString().slice(0, 10) ?? null,
        };
      }),
    };
  }

  async patch(userId: string, tmdbMovieId: number, input: LibraryPatch) {
    const parsed = libraryPatchSchema.safeParse(input);
    if (
      !parsed.success ||
      !Number.isInteger(tmdbMovieId) ||
      tmdbMovieId < 1 ||
      tmdbMovieId > 2147483647
    )
      throw new BadRequestException();
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const patch = parsed.data;
    return client.$transaction(async (tx) => {
      // Order all Library writes for this owner, including first inserts, with
      // a transaction-scoped lock independent of the isolated schema search path.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
      // The unique index serializes simultaneous first inserts. PostgreSQL waits
      // for the competing insert before proceeding with the conditional update.
      await tx.libraryEntry.createMany({
        data: [{ userId, tmdbMovieId }],
        skipDuplicates: true,
      });
      const result = await tx.libraryEntry.updateMany({
        where: {
          userId,
          tmdbMovieId,
          ...(patch.viewedOn != null && patch.isWatched !== true
            ? { isWatched: true }
            : {}),
        },
        data: {
          ...(patch.inWatchlist !== undefined
            ? { inWatchlist: patch.inWatchlist }
            : {}),
          ...(patch.isFavorite !== undefined
            ? { isFavorite: patch.isFavorite }
            : {}),
          ...(patch.isWatched !== undefined
            ? { isWatched: patch.isWatched }
            : {}),
          ...(patch.isWatched === false
            ? { viewedOn: null }
            : patch.viewedOn !== undefined
              ? {
                  viewedOn:
                    patch.viewedOn === null
                      ? null
                      : new Date(`${patch.viewedOn}T00:00:00.000Z`),
                }
              : {}),
        },
      });
      // Throwing rolls back even the first-time insert on an invalid transition.
      if (result.count !== 1) throw new BadRequestException();
      return tx.libraryEntry.findUniqueOrThrow({
        where: { userId_tmdbMovieId: { userId, tmdbMovieId } },
      });
    });
  }

  async remove(userId: string, input: LibraryRemoval) {
    const parsed = libraryRemovalSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException();
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const removal = parsed.data;
    const field = {
      watchlist: 'inWatchlist',
      favorites: 'isFavorite',
      watched: 'isWatched',
    } as const;
    return client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
      const result = await tx.libraryEntry.updateMany({
        where: {
          userId,
          [field[removal.collection]]: true,
          ...(removal.scope === 'selected'
            ? { tmdbMovieId: { in: [...new Set(removal.movieIds)] } }
            : {}),
        },
        data: {
          [field[removal.collection]]: false,
          ...(removal.collection === 'watched' ? { viewedOn: null } : {}),
        },
      });
      // Like PATCH, retain all-false rows; collection predicates exclude them.
      return { removedCount: result.count };
    });
  }
}
