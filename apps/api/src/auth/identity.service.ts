import {
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  googleAvatarUrlSchema,
  loginRequestSchema,
  registerRequestSchema,
} from '@frame/contracts';
import { DatabaseService } from '../database/database.service';
import { projectPublicUser, publicUserSelect } from '../common/public-user';
import { lockActiveUser } from './user-lock';
import { createSession, sessionToken } from './session';
import type { Prisma } from '../generated/prisma/client';
import { deletionIdentityHash, lockDeletionIdentity } from './deletion-lock';

// Claims must already have been verified by a trusted server-side provider boundary.
export type VerifiedGoogleIdentity = {
  subject: unknown;
  email: unknown;
  emailVerified: unknown;
  displayName?: unknown;
  picture?: unknown;
};

@Injectable()
export class IdentityService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async authenticateGoogle(input: VerifiedGoogleIdentity, startedAt?: Date) {
    const email = loginRequestSchema.shape.email.safeParse(input.email);
    if (
      typeof input.subject !== 'string' ||
      !/^[\x21-\x7e]{1,255}$/.test(input.subject) ||
      input.emailVerified !== true ||
      !email.success
    )
      throw new UnauthorizedException();
    const subject = input.subject;
    const name = registerRequestSchema.shape.displayName.safeParse(
      input.displayName,
    );
    const displayName = name.success ? name.data : 'Google User';
    const picture = googleAvatarUrlSchema.safeParse(input.picture);
    const avatarUrl = picture.success ? picture.data : null;
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const token = sessionToken();
    const where = { provider_subject: { provider: 'google', subject } };
    const select = {
      user: {
        select: publicUserSelect,
      },
    } as const;
    const guardDeletion = async (tx: Prisma.TransactionClient) => {
      await lockDeletionIdentity(tx);
      const clock = await tx.$queryRaw<
        Array<{ now: Date }>
      >`SELECT clock_timestamp() AS now`;
      if (startedAt) {
        const age = clock[0].now.getTime() - startedAt.getTime();
        if (age < -30000 || age > 10 * 60 * 1000)
          throw new UnauthorizedException();
      }
      const barriers = await tx.deletedIdentityBarrier.findMany({
        where: {
          identityHash: {
            in: [
              deletionIdentityHash('google', subject),
              deletionIdentityHash('email', email.data),
            ],
          },
          expiresAt: { gt: clock[0].now },
        },
        select: { deletedAt: true },
      });
      if (
        barriers.some((barrier) => !startedAt || startedAt <= barrier.deletedAt)
      )
        throw new UnauthorizedException();
    };
    class IdentityRace extends Error {}
    const identityWrite = async <T>(work: () => Promise<T>) => {
      try {
        return await work();
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        )
          throw new IdentityRace();
        throw error;
      }
    };
    const issue = async (tx: Prisma.TransactionClient, id: string) => {
      await lockActiveUser(tx, id, this.db.schema ?? 'public');
      await tx.oAuthIdentity.update({ where, data: { avatarUrl } });
      await tx.user.updateMany({
        where: { id, email: email.data, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
      const user = await tx.user.findUniqueOrThrow({
        where: { id },
        select: publicUserSelect,
      });
      await createSession(tx, id, token);
      return projectPublicUser(user);
    };
    try {
      const user = await client.$transaction(async (tx) => {
        await guardDeletion(tx);
        const existing = await tx.oAuthIdentity.findUnique({ where, select });
        if (existing) return issue(tx, existing.user.id);
        const created = await identityWrite(() =>
          tx.user.create({
            data: {
              email: email.data,
              displayName,
              passwordHash: null,
              emailVerifiedAt: new Date(),
            },
            select: { id: true },
          }),
        );
        await identityWrite(() =>
          tx.oAuthIdentity.create({
            data: { userId: created.id, provider: 'google', subject },
          }),
        );
        return issue(tx, created.id);
      });
      return { user, token };
    } catch (error) {
      if (error instanceof IdentityRace) {
        try {
          const user = await client.$transaction(async (tx) => {
            await guardDeletion(tx);
            const existing = await tx.oAuthIdentity.findUnique({
              where,
              select,
            });
            if (!existing) throw new ConflictException();
            return issue(tx, existing.user.id);
          });
          return { user, token };
        } catch (retryError) {
          if (
            retryError instanceof ConflictException ||
            retryError instanceof UnauthorizedException
          )
            throw retryError;
          throw new ServiceUnavailableException();
        }
      }
      if (error instanceof UnauthorizedException) throw error;
      throw new ServiceUnavailableException();
    }
  }

  async resolveGoogle(input: VerifiedGoogleIdentity) {
    const email = loginRequestSchema.shape.email.safeParse(input.email);
    // Google defines sub as a case-sensitive ASCII string of at most 255 characters.
    if (
      typeof input.subject !== 'string' ||
      !/^[\x21-\x7e]{1,255}$/.test(input.subject) ||
      input.emailVerified !== true ||
      !email.success
    )
      throw new UnauthorizedException();
    const subject = input.subject;
    const name = registerRequestSchema.shape.displayName.safeParse(
      input.displayName,
    );
    const displayName = name.success ? name.data : 'Google User';
    const picture = googleAvatarUrlSchema.safeParse(input.picture);
    const avatarUrl = picture.success ? picture.data : null;
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const where = { provider_subject: { provider: 'google', subject } };
    const select = {
      user: {
        select: publicUserSelect,
      },
    } as const;
    const refresh = async (tx: Prisma.TransactionClient, id: string) => {
      await lockActiveUser(tx, id, this.db.schema ?? 'public');
      await tx.oAuthIdentity.update({ where, data: { avatarUrl } });
      const user = await tx.user.findUniqueOrThrow({
        where: { id },
        select: publicUserSelect,
      });
      return projectPublicUser(user);
    };
    try {
      return await client.$transaction(async (tx) => {
        const existing = await tx.oAuthIdentity.findUnique({ where, select });
        if (existing) return refresh(tx, existing.user.id);
        const user = await tx.user.create({
          data: { email: email.data, displayName, passwordHash: null },
          select: publicUserSelect,
        });
        const identity = await tx.oAuthIdentity.create({
          data: { userId: user.id, provider: 'google', subject, avatarUrl },
          select: { provider: true, avatarUrl: true },
        });
        return projectPublicUser({ ...user, identities: [identity] });
      });
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        try {
          // The failed transaction has rolled back before this lookup.
          return await client.$transaction(async (tx) => {
            const existing = await tx.oAuthIdentity.findUnique({
              where,
              select,
            });
            if (!existing) throw new ConflictException();
            return refresh(tx, existing.user.id);
          });
        } catch (lookupError) {
          if (
            lookupError instanceof UnauthorizedException ||
            lookupError instanceof ConflictException
          )
            throw lookupError;
          throw new ServiceUnavailableException();
        }
      }
      throw new ServiceUnavailableException();
    }
  }
}
