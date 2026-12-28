import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { projectPublicUser, publicUserSelect } from '../common/public-user';
import * as argon2 from 'argon2';
import type {
  ChangePasswordRequest,
  LoginRequest,
  RegisterRequest,
} from '@frame/contracts';
import { DatabaseService } from '../database/database.service';
import { createSession, sessionDigest, sessionToken } from './session';

import { lockActiveUser } from './user-lock';
import { deletionIdentityHash, lockDeletionIdentity } from './deletion-lock';
import { PasswordChangeException } from './password-change.exception';
import { Prisma } from '../generated/prisma/client';
import { createHash } from 'node:crypto';

import { EmailVerificationRequiredException } from './email-action.exception';
import { AuthUnavailableException } from './auth-unavailable.exception';
const options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
@Injectable()
export class AuthService {
  private running = 0;
  private dummy?: Promise<string>;
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  private unavailable(operation: string, reason: string, error?: unknown) {
    const candidate =
      typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : undefined;
    const code =
      typeof candidate === 'string' &&
      [
        'P1000',
        'P1001',
        'P1002',
        'P1008',
        'P1017',
        'P2010',
        'P2024',
        'P2028',
        'P2037',
      ].includes(candidate)
        ? candidate
        : undefined;
    if (reason === 'database_or_operation') {
      // pg may expose these bounded failures without a Prisma code. Inspect
      // known signatures only to emit a fixed class, never the message itself.
      const message = error instanceof Error ? error.message : '';
      if (
        code === 'P2024' ||
        /timeout exceeded when trying to connect/.test(message)
      )
        reason = 'pool_timeout';
      else if (
        code === 'P2028' ||
        /Unable to start a transaction in the given time|Transaction already closed/.test(
          message,
        )
      )
        reason = 'transaction_timeout';
      else if (
        /Query read timeout|canceling statement due to statement timeout/.test(
          message,
        )
      )
        reason = 'query_timeout';
    }
    // Strict allowlist only: never serialize exception messages, metadata,
    // queries, credentials, tokens, URLs or user/request input.
    console.warn(
      JSON.stringify({
        event: 'auth_unavailable',
        operation,
        reason,
        ...(code ? { code } : {}),
      }),
    );
    return new AuthUnavailableException(operation, reason, code);
  }
  private async password<T>(
    work: () => Promise<T>,
    operation: string,
  ): Promise<T> {
    if (this.running >= 4)
      throw this.unavailable(operation, 'password_capacity');
    this.running++;
    try {
      return await work();
    } finally {
      this.running--;
    }
  }
  hashPassword(value: string) {
    return this.password(() => argon2.hash(value, options), 'email-action');
  }
  private client() {
    if (!this.db.client)
      throw this.unavailable('client', 'database_unconfigured');
    return this.db.client;
  }
  private failure(error: unknown, operation: string): never {
    if (
      error instanceof PasswordChangeException ||
      error instanceof ForbiddenException
    )
      throw error;
    if (
      error instanceof EmailVerificationRequiredException ||
      error instanceof InternalServerErrorException ||
      error instanceof ConflictException ||
      error instanceof UnauthorizedException ||
      error instanceof ServiceUnavailableException
    )
      throw error;
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    )
      throw new InternalServerErrorException();
    throw this.unavailable(operation, 'database_or_operation', error);
  }
  // Internal credential-account primitive; public registration uses mailbox proof.
  async register(input: LoginRequest & Pick<RegisterRequest, 'displayName'>) {
    const hash = await this.password(
      () => argon2.hash(input.password, options),
      'register',
    );
    const token = sessionToken();
    let userUniqueViolation = false;
    try {
      const user = await this.client().$transaction(async (tx) => {
        const created = await tx.user
          .create({
            data: {
              email: input.email,
              displayName: input.displayName,
              passwordHash: hash,
            },
            select: publicUserSelect,
          })
          .catch((error: unknown) => {
            userUniqueViolation =
              typeof error === 'object' &&
              error !== null &&
              'code' in error &&
              error.code === 'P2002';
            throw error;
          });
        await createSession(tx, created.id, token);
        return projectPublicUser(created);
      });
      return { user, token };
    } catch (error) {
      if (userUniqueViolation) {
        try {
          const existing = await this.client().user.findUnique({
            where: { email: input.email },
            select: { id: true },
          });
          if (existing) throw new ConflictException();
        } catch (lookupError) {
          this.failure(lookupError, 'register');
        }
      }
      this.failure(error, 'register');
    }
  }
  async login(input: LoginRequest) {
    try {
      const client = this.client();
      const user = await client.user.findUnique({
        where: { email: input.email },
        select: {
          id: true,
          passwordHash: true,
          deletedAt: true,
          emailVerificationRequired: true,
        },
      });
      const valid = await this.password(async () => {
        const attempt = (this.dummy ??= argon2.hash(
          'FRAME dummy credential never accepted',
          options,
        ));
        const dummy = await attempt.catch((error: unknown) => {
          // Do not poison every later login after one failed initialization.
          // The failed request still fails; only a future request may try again.
          if (this.dummy === attempt) this.dummy = undefined;
          throw error;
        });
        try {
          return await argon2.verify(
            user?.passwordHash ?? dummy,
            input.password,
          );
        } catch (error) {
          if (!user) throw error;
          await argon2.verify(dummy, input.password);
          return false;
        }
      }, 'login');
      if (!user || !user.passwordHash || user.deletedAt || !valid)
        throw new UnauthorizedException();
      if (user.emailVerificationRequired)
        throw new EmailVerificationRequiredException();
      const token = sessionToken();
      const publicUser = await client.$transaction(async (tx) => {
        await lockActiveUser(tx, user.id, this.db.schema ?? 'public');
        const current = await tx.user.findFirst({
          where: {
            id: user.id,
            deletedAt: null,
            passwordHash: user.passwordHash,
            emailVerificationRequired: false,
          },
          select: publicUserSelect,
        });
        if (!current) throw new UnauthorizedException();
        await createSession(tx, current.id, token);
        return projectPublicUser(current);
      });
      return { user: publicUser, token };
    } catch (error) {
      this.failure(error, 'login');
    }
  }
  async current(token?: string) {
    return (await this.currentSession(token)).user;
  }
  async currentSession(token?: string) {
    const hash = sessionDigest(token);
    if (!hash) throw new UnauthorizedException();
    try {
      const session = await this.client().session.findFirst({
        where: {
          tokenHash: hash,
          expiresAt: { gt: new Date() },
          user: { deletedAt: null },
        },
        select: {
          id: true,
          user: { select: publicUserSelect },
        },
      });
      if (!session) throw new UnauthorizedException();
      return { user: projectPublicUser(session.user), sessionId: session.id };
    } catch (error) {
      this.failure(error, 'current');
    }
  }
  async changePassword(
    userId: string,
    sessionId: string,
    input: ChangePasswordRequest,
  ) {
    try {
      const client = this.client();
      const snapshot = await client.user.findUnique({
        where: { id: userId },
        select: { passwordHash: true, deletedAt: true },
      });
      if (!snapshot || snapshot.deletedAt) throw new UnauthorizedException();
      if (!snapshot.passwordHash) throw new ForbiddenException();
      const verifiedHash = snapshot.passwordHash;
      // One shared reservation covers both expensive operations and always releases.
      const replacement = await this.password(async () => {
        if (!(await argon2.verify(verifiedHash, input.currentPassword)))
          throw new PasswordChangeException('INVALID_CURRENT_PASSWORD');
        if (input.currentPassword === input.newPassword)
          throw new PasswordChangeException('PASSWORD_UNCHANGED');
        return argon2.hash(input.newPassword, options);
      }, 'password-change');
      await client.$transaction(
        async (tx) => {
          await lockActiveUser(tx, userId, this.db.schema ?? 'public');
          // Logout deletes only Session rows, so it either precedes this lock or
          // waits until our transaction has committed. It never waits for User.
          const locked = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM "Session" WHERE id = ${sessionId}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
          if (locked.length !== 1) throw new UnauthorizedException();
          const current = await tx.user.findFirst({
            where: { id: userId, deletedAt: null, passwordHash: verifiedHash },
            select: { id: true },
          });
          // Separate statement: target-list expressions can be evaluated before a
          // row-lock wait; transaction-start now() would also accept stale expiry.
          const eligible = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM "Session" WHERE id = ${sessionId}::uuid AND "userId" = ${userId}::uuid AND "expiresAt" > clock_timestamp()`;
          if (!current || eligible.length !== 1)
            throw new UnauthorizedException();
          await tx.user.update({
            where: { id: userId },
            data: { passwordHash: replacement },
          });
          await tx.session.deleteMany({ where: { userId } });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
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
        throw this.unavailable(
          'password-change',
          'database_or_operation',
          error,
        );
      throw error;
    }
  }
  async deletePasswordAccount(
    userId: string,
    sessionId: string,
    password: string,
  ) {
    try {
      const client = this.client();
      const snapshot = await client.user.findUnique({
        where: { id: userId },
        select: { passwordHash: true, deletedAt: true },
      });
      if (!snapshot || snapshot.deletedAt || !snapshot.passwordHash)
        throw new UnauthorizedException();
      const hash = snapshot.passwordHash;
      const verified = await this.password(
        () => argon2.verify(hash, password),
        'account-deletion',
      );
      if (!verified)
        throw new PasswordChangeException('INVALID_CURRENT_PASSWORD');
      await this.deleteAccount(userId, sessionId, { passwordHash: hash });
    } catch (error) {
      this.failure(error, 'account-deletion');
    }
  }
  async deleteEmailAccount(userId: string, sessionId: string, code: string) {
    if (!/^[A-Za-z0-9_-]{12}$/.test(code)) throw new ForbiddenException();
    try {
      const attempt = await this.client().emailActionToken.updateMany({
        where: {
          userId,
          purpose: 'delete',
          sessionId,
          attempts: { lt: 5 },
          expiresAt: { gt: new Date() },
        },
        data: { attempts: { increment: 1 } },
      });
      if (attempt.count !== 1) throw new ForbiddenException();
      await this.deleteAccount(userId, sessionId, { code });
    } catch (error) {
      this.failure(error, 'account-deletion');
    }
  }
  private async deleteAccount(
    userId: string,
    sessionId: string,
    credential: { passwordHash: string } | { code: string },
  ) {
    const client = this.client();
    await client.$transaction(
      async (tx) => {
        await lockDeletionIdentity(tx);
        await lockActiveUser(tx, userId, this.db.schema ?? 'public');
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Session" WHERE id = ${sessionId}::uuid
          AND "userId" = ${userId}::uuid FOR UPDATE`;
        if (locked.length !== 1) throw new UnauthorizedException();
        const eligible = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Session" WHERE id = ${sessionId}::uuid
          AND "userId" = ${userId}::uuid AND "expiresAt" > clock_timestamp()`;
        const current = await tx.user.findFirst({
          where: {
            id: userId,
            deletedAt: null,
            ...('passwordHash' in credential
              ? { passwordHash: credential.passwordHash }
              : {}),
          },
          select: {
            id: true,
            email: true,
            emailVerifiedAt: true,
            updatedAt: true,
            passwordHash: true,
            identities: { select: { provider: true, subject: true } },
          },
        });
        if (!current || eligible.length !== 1)
          throw new UnauthorizedException();
        const now = await tx.$queryRaw<
          Array<{ now: Date }>
        >`SELECT clock_timestamp() AS now`;
        if ('code' in credential) {
          const stateHash = createHash('sha256')
            .update(credential.code)
            .digest('hex');
          const proof = await tx.emailActionToken.findFirst({
            where: {
              tokenHash: stateHash,
              purpose: 'delete',
              userId,
              sessionId,
              expiresAt: { gt: now[0].now },
            },
          });
          if (
            !proof ||
            !current.emailVerifiedAt ||
            current.passwordHash ||
            !current.identities.some(
              (identity) => identity.provider === 'google',
            ) ||
            proof.credentialDigest !==
              createHash('sha256')
                .update(
                  `${current.email}:${current.emailVerifiedAt.toISOString()}:${current.updatedAt.toISOString()}`,
                )
                .digest('hex')
          )
            throw new ForbiddenException();
          const consumed = await tx.emailActionToken.deleteMany({
            where: { id: proof.id, expiresAt: { gt: now[0].now } },
          });
          if (consumed.count !== 1) throw new ForbiddenException();
        }
        const deletedAt = now[0].now;
        const expiresAt = new Date(deletedAt.getTime() + 15 * 60 * 1000);
        const identities = [
          deletionIdentityHash('email', current.email),
          ...current.identities
            .filter((identity) => identity.provider === 'google')
            .map((identity) =>
              deletionIdentityHash('google', identity.subject),
            ),
        ];
        for (const identityHash of identities)
          await tx.deletedIdentityBarrier.upsert({
            where: { identityHash },
            create: { identityHash, deletedAt, expiresAt },
            update: { deletedAt, expiresAt },
          });
        // No community replies exist in the foundation stage. Before replies
        // are introduced, replace this with the approved placeholder lifecycle.
        await tx.communityReview.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async logout(token?: string) {
    const hash = sessionDigest(token);
    if (!hash) return;
    try {
      await this.client().session.deleteMany({ where: { tokenHash: hash } });
    } catch (error) {
      this.failure(error, 'logout');
    }
  }
}
