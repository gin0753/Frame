import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Response } from 'express';
import * as oidc from 'openid-client';
import { DatabaseService } from '../database/database.service';
import { AuthConfig } from './auth.config';
import { validatedAuthDestination } from '@frame/contracts';

const lifetime = 10 * 60 * 1000;
const validSecret = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[A-Za-z0-9_-]{43}$/.test(value) &&
  Buffer.from(value, 'base64url').length === 32 &&
  Buffer.from(value, 'base64url').toString('base64url') === value;
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');

@Injectable()
export class OAuthTransactionService {
  readonly cookieName: string;
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthConfig) private readonly auth: AuthConfig,
  ) {
    this.cookieName = auth.secure ? '__Host-frame_oauth' : 'frame_oauth';
  }
  private get client() {
    if (!this.db.client) throw new ServiceUnavailableException();
    return this.db.client;
  }
  setCookie(response: Response, binding: string) {
    response.cookie(this.cookieName, binding, {
      httpOnly: true,
      secure: this.auth.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: lifetime,
    });
  }
  clearCookie(response: Response) {
    response.clearCookie(this.cookieName, {
      httpOnly: true,
      secure: this.auth.secure,
      sameSite: 'lax',
      path: '/',
    });
  }
  async create(source: unknown, previousBinding?: string, destination = '/') {
    if (source !== 'login' && source !== 'register')
      throw new UnauthorizedException();
    const validated = validatedAuthDestination(destination);
    if (validated === null) throw new UnauthorizedException();
    const state = secret();
    const binding = secret();
    const nonce = oidc.randomNonce();
    const verifier = oidc.randomPKCECodeVerifier();
    const challenge = await oidc.calculatePKCECodeChallenge(verifier);
    const expiresAt = new Date(Date.now() + lifetime);
    await this.cleanup();
    await this.client.$transaction(async (tx) => {
      if (validSecret(previousBinding)) {
        await tx.oAuthTransaction.deleteMany({
          where: { bindingHash: digest(previousBinding) },
        });
      }
      await tx.oAuthTransaction.create({
        data: {
          stateHash: digest(state),
          bindingHash: digest(binding),
          verifier,
          nonce,
          source,
          destination: validated,
          expiresAt,
        },
      });
    });
    return { state, binding, nonce, challenge, expiresAt };
  }
  async consume(state: unknown, binding: unknown) {
    if (!validSecret(state) || !validSecret(binding))
      throw new UnauthorizedException();
    return this.client.$transaction(async (tx) => {
      const where = {
        stateHash: digest(state),
        bindingHash: digest(binding),
        expiresAt: { gt: new Date() },
      };
      const row = await tx.oAuthTransaction.findFirst({
        where,
        select: {
          id: true,
          verifier: true,
          nonce: true,
          source: true,
          destination: true,
          createdAt: true,
        },
      });
      if (!row) throw new UnauthorizedException();
      const deleted = await tx.oAuthTransaction.deleteMany({
        where: { ...where, id: row.id, expiresAt: { gt: new Date() } },
      });
      if (deleted.count !== 1) throw new UnauthorizedException();
      return {
        verifier: row.verifier,
        nonce: row.nonce,
        source: row.source,
        destination: validatedAuthDestination(row.destination) ?? '/',
        createdAt: row.createdAt,
      };
    });
  }
  async cleanup() {
    const now = new Date();
    const expired = await this.client.oAuthTransaction.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true },
      orderBy: { expiresAt: 'asc' },
      take: 100,
    });
    if (!expired.length) return 0;
    const result = await this.client.oAuthTransaction.deleteMany({
      where: {
        id: { in: expired.map((row) => row.id) },
        expiresAt: { lte: now },
      },
    });
    return result.count;
  }
}
