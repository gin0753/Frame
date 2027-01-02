import {
  Inject,
  Injectable,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { RegisterRequest } from '@frame/contracts';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { DatabaseService } from '../database/database.service';
import { AuthService } from './auth.service';
import { EmailDelivery } from './email-delivery.service';
import { lockActiveUser } from './user-lock';
import { EMAIL_ACTION_LIFETIME_MS } from './email-policy';
import {
  EmailActionException,
  RegistrationConflictException,
} from './email-action.exception';
import { createSession, sessionToken } from './session';
import { projectPublicUser, publicUserSelect } from '../common/public-user';

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
type Purpose = 'verify' | 'reset';
type Continuation = { id: string; browser: string; next: string };
// Legacy pending credentials remain supported, but Google-only and verified
// accounts cannot acquire or replace a password through registration.
function credentialSnapshot(
  user: {
    id: string;
    passwordHash: string | null;
    emailVerificationRequired: boolean;
    emailVerifiedAt: Date | null;
  },
  purpose: Purpose,
) {
  if (purpose === 'verify' && user.emailVerifiedAt) return null;
  if (user.passwordHash) return digest(user.passwordHash);
  return purpose === 'verify' && user.emailVerificationRequired
    ? digest(`pending-registration:${user.id}`)
    : null;
}
@Injectable()
export class EmailActionService {
  // Bootstrap disables Nest logging. Emit only these fixed, sanitized events,
  // like AuthService, so delivery failures remain observable in development.
  private readonly logger = {
    warn: (event: Record<string, string>) =>
      console.warn(JSON.stringify(event)),
  };
  private budget = { count: 0, until: 0 };
  private async database<T>(
    operation: string,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // Never log query arguments, error messages or arbitrary metadata.
      const codes: string[] = [];
      let current: unknown = error;
      for (let n = 0; n < 4 && current && typeof current === 'object'; n++) {
        const item = current as {
          code?: unknown;
          kind?: unknown;
          message?: unknown;
          cause?: unknown;
          meta?: { code?: unknown; error?: unknown };
        };
        if (typeof item.code === 'string') codes.push(item.code);
        if (typeof item.meta?.code === 'string') codes.push(item.meta.code);
        if (
          item.code === 'P2028' &&
          typeof item.meta?.error === 'string' &&
          /expired transaction|Unable to start a transaction in the given time|Transaction timed out/i.test(
            item.meta.error,
          )
        )
          codes.push('ETIMEDOUT');
        if (
          typeof item.kind === 'string' &&
          [
            'DatabaseNotReachable',
            'ConnectionClosed',
            'SocketTimeout',
            'TlsConnectionError',
          ].includes(item.kind)
        )
          codes.push('ECONNRESET');
        // pg emits these exact timeout messages without a structured code.
        if (
          [
            'timeout exceeded when trying to connect',
            'Query read timeout',
            'Connection terminated unexpectedly',
          ].includes(String(item.message))
        )
          codes.push('ETIMEDOUT');
        current = item.cause;
      }
      const code = codes.find((value) =>
        /^(P100[012389]|P101[017]|P2024|08000|08001|08003|08004|08006|08007|08P01|53[123]00|57P0[123]|57014|40001|40P01|ECONNREFUSED|ECONNRESET|ETIMEDOUT)$/.test(
          value,
        ),
      );
      if (!code) throw error;
      this.logger.warn({
        event: 'email_action_unavailable',
        operation,
        reason: 'database',
        code,
      });
      throw new ServiceUnavailableException();
    }
  }
  register(input: RegisterRequest, browser?: string) {
    const continuation = browser
      ? { id: randomUUID(), browser, next: input.next ?? '/' }
      : undefined;
    return this.database('register', () =>
      this.registerAccount(input, continuation),
    );
  }
  consume(token: string, purpose: Purpose, password: string) {
    return this.database('consume', () =>
      this.consumeToken(token, purpose, password),
    );
  }
  status(id: string) {
    return this.database('status', () => this.accountStatus(id));
  }
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(EmailDelivery) readonly delivery: EmailDelivery,
  ) {}
  private client() {
    if (!this.db.client) throw new ServiceUnavailableException();
    return this.db.client;
  }
  private async registerAccount(
    input: RegisterRequest,
    continuation?: Continuation,
  ) {
    const started = performance.now();
    if (!this.delivery.available) throw new ServiceUnavailableException();
    // A conflict never changes an existing credential, display name or ownership.
    await this.client()
      .user.create({
        data: {
          email: input.email,
          displayName: input.displayName,
          emailVerificationRequired: true,
        },
      })
      .catch(async (error: unknown) => {
        if (
          !error ||
          typeof error !== 'object' ||
          !('code' in error) ||
          error.code !== 'P2002'
        )
          throw error;
        // Resolve the database-enforced duplicate, never overwrite its owner.
        // Pending registrations still use the existing verification/resend path.
        const existing = await this.client().user.findUnique({
          where: { email: input.email },
          select: { emailVerifiedAt: true },
        });
        if (existing?.emailVerifiedAt)
          throw new RegistrationConflictException();
      });
    await this.requestEmail(input.email, 'verify', started, continuation);
    return {
      status: 'verification_pending' as const,
      ...(continuation ? { transaction: continuation.id } : {}),
    };
  }
  request(email: string, purpose: Purpose) {
    return this.requestEmail(email, purpose, performance.now());
  }
  async requestDeletion(userId: string, sessionId: string) {
    if (!this.delivery.available) throw new ServiceUnavailableException();
    this.reserveDelivery();
    const client = this.client();
    const snapshot = await client.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
        passwordHash: null,
        emailVerifiedAt: { not: null },
        identities: { some: { provider: 'google' } },
        sessions: { some: { id: sessionId, expiresAt: { gt: new Date() } } },
      },
      select: { email: true, emailVerifiedAt: true, updatedAt: true },
    });
    if (!snapshot || !snapshot.emailVerifiedAt)
      throw new HttpException('Not available', 403);
    const code = randomBytes(9).toString('base64url');
    await this.delivery.send(snapshot.email, 'delete', code);
    await client.$transaction(async (tx) => {
      await lockActiveUser(tx, userId, this.db.schema);
      const session = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM "Session" WHERE id = ${sessionId}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
      const activeSession = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM "Session" WHERE id = ${sessionId}::uuid AND "userId" = ${userId}::uuid AND "expiresAt" > clock_timestamp()`;
      const user = await tx.user.findFirst({
        where: {
          id: userId,
          deletedAt: null,
          passwordHash: null,
          email: snapshot.email,
          emailVerifiedAt: snapshot.emailVerifiedAt,
          updatedAt: snapshot.updatedAt,
          identities: { some: { provider: 'google' } },
        },
      });
      if (!user || session.length !== 1 || activeSession.length !== 1)
        throw new HttpException('Session changed', 401);
      const data = {
        tokenHash: digest(code),
        credentialDigest: digest(
          `${user.email}:${user.emailVerifiedAt!.toISOString()}:${user.updatedAt.toISOString()}`,
        ),
        sessionId,
        attempts: 0,
        expiresAt: new Date(Date.now() + EMAIL_ACTION_LIFETIME_MS.delete),
      };
      await tx.emailActionToken.upsert({
        where: { userId_purpose: { userId, purpose: 'delete' } },
        create: { userId, purpose: 'delete', ...data },
        update: data,
      });
    });
  }
  private reserveDelivery() {
    if (this.delivery.mode !== 'resend') return;
    const now = Date.now();
    if (this.budget.until <= now) {
      const date = new Date(now);
      this.budget = {
        count: 0,
        until: Date.UTC(
          date.getUTCFullYear(),
          date.getUTCMonth(),
          date.getUTCDate() + 1,
        ),
      };
    }
    if (++this.budget.count > 90) throw new HttpException('Rate limited', 429);
  }
  private async requestEmail(
    email: string,
    purpose: Purpose,
    started: number,
    continuation?: Continuation,
  ) {
    if (!this.delivery.available) throw new ServiceUnavailableException();
    // Reserve equally before lookup; leave headroom below the free daily quota.
    this.reserveDelivery();
    try {
      await this.database('request', async () => {
        const client = this.client();
        const account = await client.user.findUnique({
          where: { email },
          select: { id: true },
        });
        if (!account) return;
        const snapshot = await client.$transaction(async (tx) => {
          try {
            await lockActiveUser(tx, account.id, this.db.schema);
          } catch (error) {
            if (error instanceof HttpException && error.getStatus() === 401)
              return null;
            throw error;
          }
          const user = await tx.user.findUniqueOrThrow({
            where: { id: account.id },
          });
          const credentialDigest = credentialSnapshot(user, purpose);
          return credentialDigest ? { id: user.id, credentialDigest } : null;
        });
        if (!snapshot) return;
        const token = randomBytes(32).toString('base64url');
        try {
          await this.delivery.send(email, purpose, token);
        } catch (error) {
          if (!(error instanceof ServiceUnavailableException)) throw error;
          this.logger.warn({
            event: 'email_action_unavailable',
            operation: 'request',
            reason: 'delivery',
          });
          // No DB mutation preceded delivery; cleanup cannot mask this fault.
          return;
        }
        await client.$transaction(async (tx) => {
          try {
            await lockActiveUser(tx, snapshot.id, this.db.schema);
          } catch (error) {
            if (error instanceof HttpException && error.getStatus() === 401)
              return;
            throw error;
          }
          const user = await tx.user.findUniqueOrThrow({
            where: { id: snapshot.id },
          });
          if (credentialSnapshot(user, purpose) !== snapshot.credentialDigest)
            return;
          const data = {
            tokenHash: digest(token),
            credentialDigest: snapshot.credentialDigest,
            expiresAt: new Date(Date.now() + EMAIL_ACTION_LIFETIME_MS[purpose]),
          };
          // Publish after acknowledgement. Failed sends preserve existing links.
          await tx.emailActionToken.upsert({
            where: { userId_purpose: { userId: user.id, purpose } },
            create: { userId: user.id, purpose, ...data },
            update: data,
          });
          if (purpose === 'verify') {
            // A successfully delivered resend invalidates every older grant,
            // including one whose mailbox proof has already been exchanged.
            await tx.registrationTransaction.deleteMany({
              where: { userId: user.id },
            });
            if (continuation)
              await tx.registrationTransaction.create({
                data: {
                  id: continuation.id,
                  userId: user.id,
                  tokenHash: data.tokenHash,
                  browserHash: digest(continuation.browser),
                  credentialDigest: data.credentialDigest,
                  next: continuation.next,
                  expiresAt: data.expiresAt,
                },
              });
          }
          await tx.$executeRaw`DELETE FROM "EmailActionToken" WHERE id IN (SELECT id FROM "EmailActionToken" WHERE "expiresAt" < clock_timestamp() ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED)`;
          await tx.$executeRaw`DELETE FROM "RegistrationTransaction" WHERE id IN (SELECT id FROM "RegistrationTransaction" WHERE "expiresAt" < clock_timestamp() ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED)`;
        });
      });
    } finally {
      // Uniform bounded floor includes the provider's two-second timeout.
      // No background delivery and no claim of successful delivery in the ACK.
      await delay(Math.max(0, 2500 - (performance.now() - started)));
    }
    return { status: 'accepted' as const };
  }
  private async consumeToken(
    token: string,
    purpose: Purpose,
    password: string,
  ) {
    if (!this.delivery.available) throw new ServiceUnavailableException();
    const client = this.client(),
      tokenHash = digest(token);
    const snapshot = await client.emailActionToken.findUnique({
      where: { tokenHash },
    });
    if (!snapshot || snapshot.purpose !== purpose)
      throw new EmailActionException();
    const hash = await this.auth.hashPassword(password); // shared admission, outside locks
    return client.$transaction(async (tx) => {
      await lockActiveUser(tx, snapshot.userId, this.db.schema);
      // All writers lock User first. Check clock only after token lock acquisition.
      await tx.$queryRaw`SELECT id FROM "EmailActionToken" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
      const eligible = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM "EmailActionToken" WHERE "tokenHash" = ${tokenHash} AND purpose = ${purpose} AND "expiresAt" > clock_timestamp()`;
      const user = await tx.user.findUniqueOrThrow({
        where: { id: snapshot.userId },
      });
      if (
        eligible.length !== 1 ||
        credentialSnapshot(user, purpose) !== snapshot.credentialDigest
      )
        throw new EmailActionException();
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: hash,
          emailVerifiedAt: new Date(),
          emailVerificationRequired: false,
        },
      });
      await tx.emailActionToken.deleteMany({ where: { userId: user.id } });
      await tx.registrationTransaction.deleteMany({
        where: { userId: user.id },
      });
      await tx.session.deleteMany({ where: { userId: user.id } });
      if (
        purpose === 'verify' &&
        user.emailVerificationRequired &&
        !user.emailVerifiedAt
      ) {
        const token = sessionToken();
        await createSession(tx, user.id, token);
        const current = await tx.user.findUniqueOrThrow({
          where: { id: user.id },
          select: publicUserSelect,
        });
        return { token, user: projectPublicUser(current) };
      }
    });
  }
  resendRegistration(email: string, browser: string, next: string) {
    const continuation = { id: randomUUID(), browser, next };
    return this.requestEmail(
      email,
      'verify',
      performance.now(),
      continuation,
    ).then(() => ({
      status: 'accepted' as const,
      transaction: continuation.id,
    }));
  }
  registrationStatus(id: string, browser: string | undefined) {
    return this.database('registration_status', async () => {
      if (!browser) throw new EmailActionException();
      const client = this.client();
      const value = await client.registrationTransaction.findUnique({
        where: { id },
      });
      if (!value || value.browserHash !== digest(browser))
        throw new EmailActionException();
      return client.$transaction(async (tx) => {
        await lockActiveUser(tx, value.userId, this.db.schema);
        const rows = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "RegistrationTransaction" WHERE id = ${id}::uuid AND "browserHash" = ${digest(browser)} AND "expiresAt" > clock_timestamp()`;
        const current = await tx.registrationTransaction.findUnique({
          where: { id },
        });
        if (rows.length !== 1 || !current) throw new EmailActionException();
        return {
          transaction: id,
          status: current.completedAt
            ? ('completed' as const)
            : current.verifiedAt
              ? ('verified' as const)
              : ('pending' as const),
          next: current.next,
          ...(current.verifiedAt ? { userId: current.userId } : {}),
        };
      });
    });
  }
  verifyRegistration(token: string, browser: string) {
    return this.database('registration_verify', async () => {
      if (!this.delivery.available) throw new ServiceUnavailableException();
      const client = this.client(),
        tokenHash = digest(token);
      const snapshot = await client.emailActionToken.findUnique({
        where: { tokenHash },
      });
      if (!snapshot || snapshot.purpose !== 'verify')
        throw new EmailActionException();
      return client.$transaction(async (tx) => {
        await lockActiveUser(tx, snapshot.userId, this.db.schema);
        await tx.$queryRaw`SELECT id FROM "EmailActionToken" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
        const eligible = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "EmailActionToken" WHERE "tokenHash" = ${tokenHash} AND purpose = 'verify' AND "expiresAt" > clock_timestamp()`;
        const user = await tx.user.findUniqueOrThrow({
          where: { id: snapshot.userId },
        });
        if (
          eligible.length !== 1 ||
          credentialSnapshot(user, 'verify') !== snapshot.credentialDigest
        )
          throw new EmailActionException();
        // Only mailbox proof can transfer authorization to a different browser.
        // The original browser's secret no longer matches after such a transfer.
        const value = await tx.registrationTransaction.upsert({
          where: { tokenHash },
          create: {
            userId: user.id,
            tokenHash,
            browserHash: digest(browser),
            credentialDigest: snapshot.credentialDigest,
            expiresAt: snapshot.expiresAt,
            verifiedAt: new Date(),
          },
          update: { browserHash: digest(browser), verifiedAt: new Date() },
        });
        await tx.emailActionToken.delete({ where: { id: snapshot.id } });
        return {
          transaction: value.id,
          status: 'verified' as const,
          next: value.next,
          userId: user.id,
        };
      });
    });
  }
  completeRegistration(
    id: string,
    browser: string | undefined,
    password: string,
  ) {
    return this.database('registration_complete', async () => {
      if (!this.delivery.available) throw new ServiceUnavailableException();
      if (!browser) throw new EmailActionException();
      const client = this.client();
      const snapshot = await client.registrationTransaction.findUnique({
        where: { id },
      });
      if (
        !snapshot ||
        snapshot.browserHash !== digest(browser) ||
        !snapshot.verifiedAt ||
        snapshot.completedAt
      )
        throw new EmailActionException();
      const hash = await this.auth.hashPassword(password);
      return client.$transaction(async (tx) => {
        await lockActiveUser(tx, snapshot.userId, this.db.schema);
        const eligible = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "RegistrationTransaction" WHERE id = ${id}::uuid AND "browserHash" = ${digest(browser)} AND "verifiedAt" IS NOT NULL AND "completedAt" IS NULL AND "expiresAt" > clock_timestamp() FOR UPDATE`;
        const user = await tx.user.findUniqueOrThrow({
          where: { id: snapshot.userId },
        });
        if (
          eligible.length !== 1 ||
          credentialSnapshot(user, 'verify') !== snapshot.credentialDigest
        )
          throw new EmailActionException();
        await tx.user.update({
          where: { id: user.id },
          data: {
            passwordHash: hash,
            emailVerifiedAt: new Date(),
            emailVerificationRequired: false,
          },
        });
        await tx.emailActionToken.deleteMany({ where: { userId: user.id } });
        await tx.registrationTransaction.deleteMany({
          where: { userId: user.id, id: { not: id } },
        });
        await tx.registrationTransaction.update({
          where: { id },
          data: { completedAt: new Date() },
        });
        await tx.session.deleteMany({ where: { userId: user.id } });
        const token = sessionToken();
        await createSession(tx, user.id, token);
        const current = await tx.user.findUniqueOrThrow({
          where: { id: user.id },
          select: publicUserSelect,
        });
        return { token, user: projectPublicUser(current), next: snapshot.next };
      });
    });
  }
  private async accountStatus(id: string) {
    const user = await this.client().user.findUniqueOrThrow({
      where: { id },
      select: { emailVerifiedAt: true, passwordHash: true },
    });
    return {
      available: this.delivery.available,
      verified: !!user.emailVerifiedAt,
      passwordAccount: !!user.passwordHash,
    };
  }
}
