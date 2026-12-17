import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { JournalHistoryQuery, ReviewHistoryQuery } from '@frame/contracts';
import { DatabaseService } from '../database/database.service';
import { lockActiveUser } from '../auth/user-lock';
import { CatalogService } from '../catalog/catalog.service';
import { LibraryCollectionService } from '../library/library-collection.service';

@Injectable()
export class JournalService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(LibraryCollectionService)
    private readonly enrichment: LibraryCollectionService,
  ) {}
  private client() {
    if (!this.db.client) throw new ServiceUnavailableException();
    return this.db.client;
  }
  private dto<
    T extends { createdAt: Date; updatedAt: Date; tmdbMovieId: number },
  >(row: T) {
    return {
      tmdbMovieId: row.tmdbMovieId,
      ...('score' in row
        ? { score: row.score }
        : { body: (row as T & { body: string }).body }),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  async read(userId: string, tmdbMovieId: number) {
    const client = this.client();
    const where = { userId_tmdbMovieId: { userId, tmdbMovieId } };
    const [rating, review] = await client.$transaction([
      client.rating.findUnique({ where }),
      client.review.findUnique({ where }),
    ]);
    return {
      rating: rating ? this.dto(rating) : null,
      review: review ? this.dto(review) : null,
    };
  }
  async putRating(userId: string, tmdbMovieId: number, score: number) {
    const client = this.client();
    const where = { userId_tmdbMovieId: { userId, tmdbMovieId } };
    if (!(await client.rating.findUnique({ where, select: { id: true } })))
      await this.catalog.detail(tmdbMovieId);
    return this.dto(
      await client.$transaction(async (tx) => {
        await lockActiveUser(tx, userId, this.db.schema ?? 'public');
        return tx.rating.upsert({
          where,
          create: { userId, tmdbMovieId, score },
          update: { score },
        });
      }),
    );
  }
  async putReview(userId: string, tmdbMovieId: number, body: string) {
    const client = this.client();
    const where = { userId_tmdbMovieId: { userId, tmdbMovieId } };
    if (!(await client.review.findUnique({ where, select: { id: true } })))
      await this.catalog.detail(tmdbMovieId);
    return this.dto(
      await client.$transaction(async (tx) => {
        await lockActiveUser(tx, userId, this.db.schema ?? 'public');
        return tx.review.upsert({
          where,
          create: { userId, tmdbMovieId, body },
          update: { body },
        });
      }),
    );
  }
  async delete(userId: string, tmdbMovieId: number, kind: 'rating' | 'review') {
    const client = this.client();
    const result =
      kind === 'rating'
        ? await client.rating.deleteMany({ where: { userId, tmdbMovieId } })
        : await client.review.deleteMany({ where: { userId, tmdbMovieId } });
    return { deleted: result.count > 0 };
  }
  async ratings(userId: string, query: JournalHistoryQuery) {
    const client = this.client();
    const page = Number(query.page);
    const result = await client.$transaction(
      async (tx) => {
        const total = await tx.rating.count({ where: { userId } });
        const rows = await tx.rating.findMany({
          where: { userId },
          orderBy:
            query.sort === 'score'
              ? [{ score: 'desc' }, { updatedAt: 'desc' }, { id: 'desc' }]
              : [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * 20,
          take: 20,
        });
        return { total, rows };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    const metadata = await this.enrichment.enrich(
      result.rows.map((row) => row.tmdbMovieId),
    );
    return {
      page,
      pageSize: 20,
      totalPages: Math.ceil(result.total / 20),
      totalResults: result.total,
      items: result.rows.map((row, i) => ({
        ...this.dto(row),
        ...metadata[i],
      })),
    };
  }
  async reviews(userId: string, query: ReviewHistoryQuery) {
    const client = this.client();
    const page = Number(query.page);
    const result = await client.$transaction(
      async (tx) => {
        const total = await tx.review.count({ where: { userId } });
        const rows = await tx.review.findMany({
          where: { userId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * 20,
          take: 20,
        });
        const ratings = await tx.rating.findMany({
          where: {
            userId,
            tmdbMovieId: { in: rows.map((row) => row.tmdbMovieId) },
          },
        });
        return { total, rows, ratings };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    const metadata = await this.enrichment.enrich(
      result.rows.map((row) => row.tmdbMovieId),
    );
    const ratings = new Map(
      result.ratings.map((row) => [row.tmdbMovieId, row]),
    );
    return {
      page,
      pageSize: 20,
      totalPages: Math.ceil(result.total / 20),
      totalResults: result.total,
      items: result.rows.map((row, i) => {
        const rating = ratings.get(row.tmdbMovieId);
        return {
          ...this.dto(row),
          ...metadata[i],
          rating: rating ? this.dto(rating) : null,
        };
      }),
    };
  }
}
