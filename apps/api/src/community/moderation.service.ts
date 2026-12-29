import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { lockActiveUser } from '../auth/user-lock';
import { lockCommunityReview } from './community-lifecycle';
import {
  communityAdministrator,
  requireVerifiedCommunityActor,
} from './moderation.guard';
import type { Prisma } from '../generated/prisma/client';

type Kind = 'REVIEW' | 'REPLY';
type Reason = 'SPAM' | 'HARASSMENT' | 'INAPPROPRIATE' | 'SPOILERS' | 'OTHER';
const author = { select: { communityDisplayName: true } };
const replyInclude = { user: author, review: true };
type Review = Prisma.CommunityReviewGetPayload<{
  include: { user: typeof author };
}>;
type Reply = Prisma.CommunityReplyGetPayload<{ include: typeof replyInclude }>;
const targetWhere = (kind: Kind, id: string) =>
  kind === 'REVIEW' ? { reviewId: id } : { replyId: id };

@Injectable()
export class ModerationService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  private client() {
    if (!this.db.client) throw new ServiceUnavailableException();
    return this.db.client;
  }
  private async actor(
    tx: Prisma.TransactionClient,
    userId: string,
    administrator = false,
  ) {
    await lockActiveUser(tx, userId, this.db.schema);
    await requireVerifiedCommunityActor(tx, userId);
    if (administrator && !communityAdministrator(userId))
      throw new ForbiddenException();
  }
  private async target(tx: Prisma.TransactionClient, kind: Kind, id: string) {
    const before =
      kind === 'REPLY'
        ? await tx.communityReply.findUnique({ where: { id } })
        : null;
    if (kind === 'REPLY' && !before) throw new NotFoundException();
    const parent = await lockCommunityReview(tx, before?.reviewId ?? id);
    const reply =
      kind === 'REPLY'
        ? await tx.communityReply.findUnique({ where: { id } })
        : null;
    if (kind === 'REPLY' && !reply) throw new NotFoundException();
    return { parent, row: reply ?? parent };
  }
  async report(
    userId: string,
    kind: Kind,
    id: string,
    input: { reason: Reason; details?: string },
  ) {
    try {
      return await this.client().$transaction(async (tx) => {
        await this.actor(tx, userId);
        const { parent, row } = await this.target(tx, kind, id);
        if (parent.state !== 'PUBLISHED' || row.state !== 'PUBLISHED')
          throw new NotFoundException();
        if (row.userId === userId) throw new ForbiddenException();
        await tx.communityReport.create({
          data: {
            reporterId: userId,
            ...targetWhere(kind, id),
            reason: input.reason,
            details: input.details || null,
          },
        });
        return { submitted: true as const };
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error &&
        'code' in error &&
        error.code === 'P2002'
      )
        throw new ConflictException();
      throw error;
    }
  }
  private reviewDto(row: Review) {
    if (
      row.state === 'DELETED' ||
      row.body === null ||
      !row.user?.communityDisplayName
    )
      throw new NotFoundException();
    return {
      id: row.id,
      kind: 'REVIEW' as const,
      reviewId: row.id,
      movieId: row.tmdbMovieId,
      parentState: row.state,
      state: row.state,
      body: row.body,
      authorName: row.user.communityDisplayName,
      rating: row.rating,
      spoiler: row.spoiler,
    };
  }
  private replyDto(row: Reply) {
    return {
      id: row.id,
      kind: 'REPLY' as const,
      reviewId: row.reviewId,
      movieId: row.review.tmdbMovieId,
      parentState: row.review.state,
      state: row.state,
      body: row.body,
      authorName: row.user.communityDisplayName!,
      rating: null,
      spoiler: row.spoiler,
    };
  }
  async reports(offset: number, limit: number) {
    return this.client().$transaction(
      async (tx) => {
        const where = { status: 'PENDING' as const };
        const [rows, total] = await Promise.all([
          tx.communityReport.findMany({
            where,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            skip: offset,
            take: limit,
            include: {
              review: { include: { user: author } },
              reply: { include: replyInclude },
            },
          }),
          tx.communityReport.count({ where }),
        ]);
        return {
          items: rows.map((row) => ({
            id: row.id,
            reason: row.reason,
            details: row.details,
            createdAt: row.createdAt.toISOString(),
            target: row.review
              ? this.reviewDto(row.review)
              : this.replyDto(row.reply!),
          })),
          total,
          offset,
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async hidden(kind: Kind, offset: number, limit: number) {
    return this.client().$transaction(
      async (tx) => {
        const where = { state: 'HIDDEN' as const };
        if (kind === 'REVIEW') {
          const [rows, total] = await Promise.all([
            tx.communityReview.findMany({
              where,
              include: { user: author },
              orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
              skip: offset,
              take: limit,
            }),
            tx.communityReview.count({ where }),
          ]);
          return {
            items: rows.map((row) => this.reviewDto(row)),
            total,
            offset,
            limit,
          };
        }
        const [rows, total] = await Promise.all([
          tx.communityReply.findMany({
            where,
            include: replyInclude,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            skip: offset,
            take: limit,
          }),
          tx.communityReply.count({ where }),
        ]);
        return {
          items: rows.map((row) => this.replyDto(row)),
          total,
          offset,
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async history(offset: number, limit: number) {
    return this.client().$transaction(
      async (tx) => {
        const [rows, total] = await Promise.all([
          tx.communityModerationAudit.findMany({
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: offset,
            take: limit,
          }),
          tx.communityModerationAudit.count(),
        ]);
        return {
          items: rows.map((row) => ({
            id: row.id,
            action: row.action,
            kind: row.targetKind,
            targetId: row.reviewId ?? row.replyId,
            administratorPresent: !!row.actorId,
            reason: row.reason,
            createdAt: row.createdAt.toISOString(),
          })),
          total,
          offset,
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async moderate(
    userId: string,
    kind: Kind,
    id: string,
    state: 'PUBLISHED' | 'HIDDEN',
  ) {
    return this.client().$transaction(async (tx) => {
      await this.actor(tx, userId, true);
      const { parent, row } = await this.target(tx, kind, id);
      if (row.state === 'DELETED') throw new NotFoundException();
      if (row.state !== state) {
        if (kind === 'REVIEW')
          await tx.communityReview.update({ where: { id }, data: { state } });
        else await tx.communityReply.update({ where: { id }, data: { state } });
        if (state === 'HIDDEN')
          await tx.communityReport.updateMany({
            where: { ...targetWhere(kind, id), status: 'PENDING' },
            data: { status: 'RESOLVED', details: null },
          });
        await tx.communityModerationAudit.create({
          data: {
            actorId: userId,
            targetKind: kind,
            ...targetWhere(kind, id),
            action: state === 'HIDDEN' ? 'HIDE' : 'RESTORE',
          },
        });
      }
      return { reviewId: parent.id, movieId: parent.tmdbMovieId };
    });
  }
  async dismiss(userId: string, reportId: string) {
    return this.client().$transaction(async (tx) => {
      await this.actor(tx, userId, true);
      const before = await tx.communityReport.findUnique({
        where: { id: reportId },
      });
      if (!before) throw new NotFoundException();
      const kind = before.reviewId ? 'REVIEW' : 'REPLY';
      const { parent } = await this.target(
        tx,
        kind,
        before.reviewId ?? before.replyId!,
      );
      const report = await tx.communityReport.findUnique({
        where: { id: reportId },
      });
      if (!report) throw new NotFoundException();
      if (report.status === 'PENDING') {
        await tx.communityReport.update({
          where: { id: reportId },
          data: { status: 'DISMISSED', details: null },
        });
        await tx.communityModerationAudit.create({
          data: {
            actorId: userId,
            targetKind: kind,
            ...targetWhere(kind, before.reviewId ?? before.replyId!),
            action: 'DISMISS',
            reason: report.reason,
          },
        });
      }
      return { reviewId: parent.id, movieId: parent.tmdbMovieId };
    });
  }
}
