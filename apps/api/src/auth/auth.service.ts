import {
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { projectPublicUser, publicUserSelect } from '../common/public-user';
import * as argon2 from 'argon2';
import type { LoginRequest, RegisterRequest } from '@frame/contracts';
import { DatabaseService } from '../database/database.service';
import { createSession, sessionDigest, sessionToken } from './session';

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
  async register(input: RegisterRequest) {
    const hash = await this.password(() =>
      argon2.hash(input.password, options),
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
        select: { id: true, passwordHash: true, deletedAt: true },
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
      const token = sessionToken();
      const publicUser = await client.$transaction(async (tx) => {
        const current = await tx.user.findFirst({
          where: {
            id: user.id,
            deletedAt: null,
            passwordHash: user.passwordHash,
          },
          select: publicUserSelect,
        });
        if (!current) throw new UnauthorizedException();
        await createSession(tx, current.id, token);
        return projectPublicUser(current);
      });
      return { user: publicUser, token };
    } catch (error) {
      this.failure(error);
    }
  }
  async current(token?: string) {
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
          user: { select: publicUserSelect },
        },
      });
      if (!session) throw new UnauthorizedException();
      return projectPublicUser(session.user);
    } catch (error) {
      this.failure(error);
    }
  }
  async logout(token?: string) {
    const hash = sessionDigest(token);
    if (!hash) return;
    try {
      await this.client().session.deleteMany({ where: { tokenHash: hash } });
    } catch (error) {
      this.failure(error);
    }
  }
}
