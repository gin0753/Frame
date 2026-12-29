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
import {
  lockCommunityReview,
  removeReviewContent,
} from './community-lifecycle';
import type { Prisma } from '../generated/prisma/client';

type ReviewInput = { rating: number; body: string; spoiler: boolean };
type ReplyInput = { body: string; spoiler: boolean };
const author = { select: { communityDisplayName: true } };
const viewerReports = (viewerId?: string) => ({
  where: { reporterId: { in: viewerId ? [viewerId] : [] } },
  select: { id: true },
});
const replyInclude = (viewerId?: string) => ({
  user: author,
  reports: viewerReports(viewerId),
});
const reviewInclude = (viewerId?: string) => ({
  user: author,
  reports: viewerReports(viewerId),
  likes: {
    where: { userId: { in: viewerId ? [viewerId] : [] } },
    select: { userId: true },
  },
});
type ReviewRow = Prisma.CommunityReviewGetPayload<{
  include: ReturnType<typeof reviewInclude>;
}>;
type ReplyRow = Prisma.CommunityReplyGetPayload<{
  include: ReturnType<typeof replyInclude>;
}>;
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
    return this.client().user.findUniqueOrThrow({
      where: { id: userId },
      select: { communityDisplayName: true },
    });
  }
  async setIdentity(userId: string, name: string) {
    return this.client().$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema);
      return tx.user.update({
        where: { id: userId },
        data: { communityDisplayName: name },
        select: { communityDisplayName: true },
      });
    });
  }
  private dto(
    row: ReviewRow,
    viewerId?: string,
    counts = { likes: 0, replies: 0 },
  ) {
    const common = {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      replyCount: counts.replies,
    };
    if (row.state === 'DELETED')
      return {
        ...common,
        state: 'DELETED' as const,
        rating: null,
        body: null,
        authorName: null,
        spoiler: false as const,
        likeCount: 0,
        isLiked: false,
        isOwn: false,
        hasReported: false,
      };
    if (
      row.rating === null ||
      row.body === null ||
      !row.user?.communityDisplayName
    )
      throw new ServiceUnavailableException();
    return {
      ...common,
      state: 'PUBLISHED' as const,
      rating: row.rating,
      body: row.body,
      spoiler: row.spoiler,
      authorName: row.user.communityDisplayName,
      likeCount: counts.likes,
      isLiked: !!row.likes.length,
      isOwn: row.userId === viewerId,
      hasReported: !!row.reports.length,
    };
  }
  private async reviewDtos(
    tx: Prisma.TransactionClient,
    rows: ReviewRow[],
    viewerId?: string,
  ) {
    const ids = [...new Set(rows.map((row) => row.id))];
    if (!ids.length) return [];
    // Restrict aggregates to the page/own review. Prisma relation _count groups
    // entire like/reply tables, even when fetching one author's own review.
    const likes = await tx.communityReviewLike.groupBy({
      by: ['reviewId'],
      where: { reviewId: { in: ids } },
      _count: { _all: true },
    });
    const replies = await tx.communityReply.groupBy({
      by: ['reviewId'],
      where: { reviewId: { in: ids }, state: 'PUBLISHED' },
      _count: { _all: true },
    });
    const likeCounts = new Map(
      likes.map((row) => [row.reviewId, row._count._all]),
    );
    const replyCounts = new Map(
      replies.map((row) => [row.reviewId, row._count._all]),
    );
    return rows.map((row) =>
      this.dto(row, viewerId, {
        likes: likeCounts.get(row.id) ?? 0,
        replies: replyCounts.get(row.id) ?? 0,
      }),
    );
  }
  private replyDto(row: ReplyRow, viewerId?: string) {
    if (!row.user.communityDisplayName) throw new ServiceUnavailableException();
    return {
      id: row.id,
      reviewId: row.reviewId,
      body: row.body,
      spoiler: row.spoiler,
      authorName: row.user.communityDisplayName,
      isOwn: row.userId === viewerId,
      hasReported: !!row.reports.length,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  async list(
    movieId: number,
    offset: number,
    limit: number,
    viewerId?: string,
    sort: 'top' | 'latest' = 'top',
  ) {
    return this.client().$transaction(
      async (tx) => {
        const published = { tmdbMovieId: movieId, state: 'PUBLISHED' as const };
        const visible: Prisma.CommunityReviewWhereInput = {
          tmdbMovieId: movieId,
          OR: [
            { state: 'PUBLISHED' },
            { state: 'DELETED', replies: { some: { state: 'PUBLISHED' } } },
          ],
        };
        const rows = await tx.communityReview.findMany({
          where: visible,
          include: reviewInclude(viewerId),
          orderBy: [
            ...(sort === 'top' ? [{ likes: { _count: 'desc' as const } }] : []),
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          skip: offset,
          take: limit,
        });
        const summary = await tx.communityReview.aggregate({
          where: published,
          _avg: { rating: true },
          _count: { _all: true },
        });
        const threadCount = await tx.communityReview.count({ where: visible });
        const own = viewerId
          ? (rows.find((row) => row.userId === viewerId) ??
            (await tx.communityReview.findFirst({
              where: {
                tmdbMovieId: movieId,
                userId: viewerId,
                state: { in: ['PUBLISHED', 'HIDDEN'] },
              },
              include: reviewInclude(viewerId),
            })))
          : null;
        const ownPublished = own?.state === 'PUBLISHED' ? own : null;
        const mapped = await this.reviewDtos(
          tx,
          ownPublished ? [...rows, ownPublished] : rows,
          viewerId,
        );
        return {
          items: mapped.slice(0, rows.length),
          viewerReview: ownPublished ? mapped[rows.length] : null,
          viewerReviewHidden: own?.state === 'HIDDEN',
          average:
            summary._avg.rating === null
              ? null
              : Math.round(summary._avg.rating * 10) / 10,
          reviewCount: summary._count._all,
          threadCount,
          offset,
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  private async requireName(tx: Prisma.TransactionClient, userId: string) {
    const user = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { communityDisplayName: true },
    });
    if (!user.communityDisplayName) throw new ForbiddenException();
  }
  async create(userId: string, movieId: number, input: ReviewInput) {
    await this.catalog.detail(movieId);
    try {
      return await this.client().$transaction(async (tx) => {
        await lockActiveUser(tx, userId, this.db.schema);
        await this.requireName(tx, userId);
        return this.dto(
          await tx.communityReview.create({
            data: { userId, tmdbMovieId: movieId, ...input },
            include: reviewInclude(userId),
          }),
          userId,
        );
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
    return this.client().$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema);
      const row = await lockCommunityReview(tx, id);
      if (row.userId !== userId || row.state !== 'PUBLISHED')
        throw new NotFoundException();
      if (!input) {
        await removeReviewContent(tx, id);
        return { deleted: true };
      }
      const updated = await tx.communityReview.update({
        where: { id },
        data: input,
        include: reviewInclude(userId),
      });
      return (await this.reviewDtos(tx, [updated], userId))[0];
    });
  }
  async like(userId: string, id: string, liked: boolean) {
    return this.client().$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema);
      const row = await lockCommunityReview(tx, id);
      if (row.state !== 'PUBLISHED') throw new NotFoundException();
      if (row.userId === userId) throw new ForbiddenException();
      if (liked)
        await tx.communityReviewLike.upsert({
          where: { reviewId_userId: { reviewId: id, userId } },
          create: { reviewId: id, userId },
          update: {},
        });
      else
        await tx.communityReviewLike.deleteMany({
          where: { reviewId: id, userId },
        });
      return {
        reviewId: id,
        isLiked: liked,
        likeCount: await tx.communityReviewLike.count({
          where: { reviewId: id },
        }),
      };
    });
  }
  async replies(id: string, offset: number, limit: number, viewerId?: string) {
    return this.client().$transaction(
      async (tx) => {
        const parent = await tx.communityReview.findFirst({
          where: { id, state: { not: 'HIDDEN' } },
        });
        if (!parent) throw new NotFoundException();
        const where = { reviewId: id, state: 'PUBLISHED' as const };
        const rows = await tx.communityReply.findMany({
          where,
          include: replyInclude(viewerId),
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          skip: offset,
          take: limit,
        });
        const total = await tx.communityReply.count({ where });
        return {
          items: rows.map((row) => this.replyDto(row, viewerId)),
          total,
          offset,
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async createReply(userId: string, id: string, input: ReplyInput) {
    return this.client().$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema);
      const parent = await lockCommunityReview(tx, id);
      if (parent.state !== 'PUBLISHED') throw new NotFoundException();
      await this.requireName(tx, userId);
      const row = await tx.communityReply.create({
        data: { reviewId: id, userId, ...input },
        include: replyInclude(userId),
      });
      return {
        reply: this.replyDto(row, userId),
        reviewId: id,
        replyCount: await tx.communityReply.count({
          where: { reviewId: id, state: 'PUBLISHED' },
        }),
        threadDeleted: false,
      };
    });
  }
  async changeReply(userId: string, id: string, input?: ReplyInput) {
    return this.client().$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema);
      const before = await tx.communityReply.findFirst({
        where: { id, userId },
      });
      if (!before) throw new NotFoundException();
      const parent = await lockCommunityReview(tx, before.reviewId);
      const row = await tx.communityReply.findFirst({ where: { id, userId } });
      if (!row) throw new NotFoundException();
      if (input && (parent.state !== 'PUBLISHED' || row.state !== 'PUBLISHED'))
        throw new NotFoundException();
      const updated = input
        ? await tx.communityReply.update({
            where: { id },
            data: input,
            include: replyInclude(userId),
          })
        : null;
      if (!input) await tx.communityReply.delete({ where: { id } });
      const threadDeleted =
        parent.state === 'DELETED' &&
        !(await tx.communityReply.count({ where: { reviewId: parent.id } }));
      if (threadDeleted)
        await tx.communityReview.delete({ where: { id: parent.id } });
      return {
        reply: updated ? this.replyDto(updated, userId) : null,
        reviewId: parent.id,
        replyCount: await tx.communityReply.count({
          where: { reviewId: parent.id, state: 'PUBLISHED' },
        }),
        threadDeleted,
      };
    });
  }
}
