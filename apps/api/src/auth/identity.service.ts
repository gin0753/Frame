import {
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { loginRequestSchema, registerRequestSchema } from '@frame/contracts';
import { DatabaseService } from '../database/database.service';
import { createSession, sessionToken } from './session';
import type { Prisma } from '../generated/prisma/client';

// Claims must already have been verified by a trusted server-side provider boundary.
export type VerifiedGoogleIdentity = {
  subject: unknown;
  email: unknown;
  emailVerified: unknown;
  displayName?: unknown;
};

@Injectable()
export class IdentityService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async authenticateGoogle(input: VerifiedGoogleIdentity) {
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
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const token = sessionToken();
    const where = { provider_subject: { provider: 'google', subject } };
    const select = {
      user: {
        select: { id: true, email: true, displayName: true, deletedAt: true },
      },
    } as const;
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
      // Set a transaction-local, safely quoted schema for raw SQL; the adapter's
      // Prisma model routing does not set the PostgreSQL search path for raw queries.
      await tx.$queryRaw`SELECT set_config('search_path', quote_ident(${this.db.schema ?? 'public'}), true)`;
      const locked = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM "User" WHERE id = ${id}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
      if (locked.length !== 1) throw new UnauthorizedException();
      const user = await tx.user.findUniqueOrThrow({
        where: { id },
        select: { id: true, email: true, displayName: true },
      });
      await createSession(tx, id, token);
      return user;
    };
    try {
      const user = await client.$transaction(async (tx) => {
        const existing = await tx.oAuthIdentity.findUnique({ where, select });
        if (existing) return issue(tx, existing.user.id);
        const created = await identityWrite(() =>
          tx.user.create({
            data: { email: email.data, displayName, passwordHash: null },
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
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const where = { provider_subject: { provider: 'google', subject } };
    const select = {
      user: {
        select: { id: true, email: true, displayName: true, deletedAt: true },
      },
    } as const;
    const eligible = (user: {
      id: string;
      email: string;
      displayName: string;
      deletedAt: Date | null;
    }) => {
      if (user.deletedAt) throw new UnauthorizedException();
      return { id: user.id, email: user.email, displayName: user.displayName };
    };
    try {
      return await client.$transaction(async (tx) => {
        const existing = await tx.oAuthIdentity.findUnique({ where, select });
        if (existing) return eligible(existing.user);
        const user = await tx.user.create({
          data: { email: email.data, displayName, passwordHash: null },
          select: { id: true, email: true, displayName: true },
        });
        await tx.oAuthIdentity.create({
          data: { userId: user.id, provider: 'google', subject },
        });
        return user;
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
          const existing = await client.oAuthIdentity.findUnique({
            where,
            select,
          });
          if (existing) return eligible(existing.user);
          throw new ConflictException();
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
