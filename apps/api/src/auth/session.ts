import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';

const lifetime = 7 * 24 * 60 * 60 * 1000;
export function sessionToken() {
  return randomBytes(32).toString('base64url');
}
export function sessionDigest(token: string | undefined): string | undefined {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
  const decoded = Buffer.from(token, 'base64url');
  if (decoded.length !== 32 || decoded.toString('base64url') !== token) return undefined;
  return createHash('sha256').update(token).digest('hex');
}
export async function createSession(tx: Prisma.TransactionClient, userId: string, token: string) {
  await tx.session.create({ data: { userId, tokenHash: sessionDigest(token)!, expiresAt: new Date(Date.now() + lifetime) } });
}
