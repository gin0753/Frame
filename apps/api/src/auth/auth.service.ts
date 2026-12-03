import {
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import type { LoginRequest, RegisterRequest } from '@frame/contracts';
import { DatabaseService } from '../database/database.service';

const options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
const lifetime = 7 * 24 * 60 * 60 * 1000;
function digest(token: string | undefined): string | undefined {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
  const decoded = Buffer.from(token, 'base64url');
  if (decoded.length !== 32 || decoded.toString('base64url') !== token)
    return undefined;
  return createHash('sha256').update(token).digest('hex');
}
@Injectable()
export class AuthService {
  private running = 0;
  private dummy?: Promise<string>;
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  private async password<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= 4) throw new ServiceUnavailableException();
    this.running++;
    try {
      return await work();
    } finally {
      this.running--;
    }
  }
  private client() {
    if (!this.db.client) throw new ServiceUnavailableException();
    return this.db.client;
  }
  private failure(error: unknown): never {
    if (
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
    throw new ServiceUnavailableException();
  }
  private token() {
    return randomBytes(32).toString('base64url');
  }
  async register(input: RegisterRequest) {
    const hash = await this.password(() =>
      argon2.hash(input.password, options),
    );
    const token = this.token();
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
            select: { id: true, email: true, displayName: true },
          })
          .catch((error: unknown) => {
            userUniqueViolation =
              typeof error === 'object' &&
              error !== null &&
              'code' in error &&
              error.code === 'P2002';
            throw error;
          });
        await tx.session.create({
          data: {
            userId: created.id,
            tokenHash: digest(token)!,
            expiresAt: new Date(Date.now() + lifetime),
          },
        });
        return created;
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
          this.failure(lookupError);
        }
      }
      this.failure(error);
    }
  }
  async login(input: LoginRequest) {
    try {
      const client = this.client();
      const user = await client.user.findUnique({
        where: { email: input.email },
      });
      const valid = await this.password(async () => {
        this.dummy ??= argon2.hash(
          'FRAME dummy credential never accepted',
          options,
        );
        const dummy = await this.dummy;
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
      });
      if (!user || !user.passwordHash || user.deletedAt || !valid)
        throw new UnauthorizedException();
      const token = this.token();
      const publicUser = await client.$transaction(async (tx) => {
        const current = await tx.user.findFirst({
          where: {
            id: user.id,
            deletedAt: null,
            passwordHash: user.passwordHash,
          },
          select: { id: true, email: true, displayName: true },
        });
        if (!current) throw new UnauthorizedException();
        await tx.session.create({
          data: {
            userId: current.id,
            tokenHash: digest(token)!,
            expiresAt: new Date(Date.now() + lifetime),
          },
        });
        return current;
      });
      return { user: publicUser, token };
    } catch (error) {
      this.failure(error);
    }
  }
  async current(token?: string) {
    const hash = digest(token);
    if (!hash) throw new UnauthorizedException();
    try {
      const session = await this.client().session.findFirst({
        where: {
          tokenHash: hash,
          expiresAt: { gt: new Date() },
          user: { deletedAt: null },
        },
        select: {
          user: { select: { id: true, email: true, displayName: true } },
        },
      });
      if (!session) throw new UnauthorizedException();
      return session.user;
    } catch (error) {
      this.failure(error);
    }
  }
  async logout(token?: string) {
    const hash = digest(token);
    if (!hash) return;
    try {
      await this.client().session.deleteMany({ where: { tokenHash: hash } });
    } catch (error) {
      this.failure(error);
    }
  }
}
