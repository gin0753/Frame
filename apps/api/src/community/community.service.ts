import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CatalogService } from '../catalog/catalog.service';
import { lockActiveUser } from '../auth/user-lock';
import type { Prisma } from '../generated/prisma/client';

type ReviewInput = { rating: number; body: string; spoiler: boolean };
@Injectable()
export class CommunityService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}
  private client() {
    if (!this.db.client) throw new ServiceUnavailableException();
    return this.db.client;
  }
  async identity(userId: string) {
    const user = await this.client().user.findUniqueOrThrow({
      where: { id: userId },
      select: { communityDisplayName: true },
    });
    return user;
  }
  async setIdentity(userId: string, name: string) {
    return this.client().$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema ?? 'public');
      return tx.user.update({
        where: { id: userId },
        data: { communityDisplayName: name },
        select: { communityDisplayName: true },
      });
    });
  }
  private dto(
    row: {
      id: string;
      rating: number | null;
      body: string | null;
      spoiler: boolean;
      userId: string | null;
      user: { communityDisplayName: string | null } | null;
      createdAt: Date;
      updatedAt: Date;
    },
    viewerId?: string,
  ) {
    if (
      row.rating === null ||
      row.body === null ||
      !row.user?.communityDisplayName
    )
      throw new ServiceUnavailableException();
    return {
      id: row.id,
      rating: row.rating,
      body: row.body,
      spoiler: row.spoiler,
      authorName: row.user.communityDisplayName,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      likeCount: 0,
      isOwn: row.userId === viewerId,
    };
  }
  async list(
    movieId: number,
    offset: number,
    limit: number,
    viewerId?: string,
  ) {
    return this.client().$transaction(
      async (tx) => {
        const where = { tmdbMovieId: movieId, state: 'PUBLISHED' as const };
        const [rows, summary, own] = await Promise.all([
          tx.communityReview.findMany({
            where,
            include: { user: { select: { communityDisplayName: true } } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: offset,
            take: limit,
          }),
          tx.communityReview.aggregate({
            where,
            _avg: { rating: true },
            _count: { _all: true },
          }),
          viewerId
            ? tx.communityReview.findFirst({
                where: { ...where, userId: viewerId },
                include: { user: { select: { communityDisplayName: true } } },
              })
            : null,
        ]);
        return {
          items: rows.map((row) => this.dto(row, viewerId)),
          viewerReview: own ? this.dto(own, viewerId) : null,
          average:
            summary._avg.rating === null
              ? null
              : Math.round(summary._avg.rating * 10) / 10,
          reviewCount: summary._count._all,
          threadCount: summary._count._all,
          offset,
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async create(userId: string, movieId: number, input: ReviewInput) {
    await this.catalog.detail(movieId);
    try {
      return await this.client().$transaction(async (tx) => {
        await lockActiveUser(tx, userId, this.db.schema ?? 'public');
        const user = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { communityDisplayName: true },
        });
        if (!user.communityDisplayName) throw new ForbiddenException();
        const row = await tx.communityReview.create({
          data: { userId, tmdbMovieId: movieId, ...input },
          include: { user: { select: { communityDisplayName: true } } },
        });
        return this.dto(row, userId);
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      )
        throw new ConflictException();
      throw error;
    }
  }
  async change(userId: string, id: string, input?: ReviewInput) {
    return this.client().$transaction(async (tx: Prisma.TransactionClient) => {
      await lockActiveUser(tx, userId, this.db.schema ?? 'public');
      const row = await tx.communityReview.findFirst({
        where: { id, userId, state: 'PUBLISHED' },
      });
      if (!row) throw new NotFoundException();
      if (!input) {
        await tx.communityReview.delete({ where: { id } });
        return { deleted: true };
      }
      const updated = await tx.communityReview.update({
        where: { id },
        data: input,
        include: { user: { select: { communityDisplayName: true } } },
      });
      return this.dto(updated, userId);
    });
  }
}
