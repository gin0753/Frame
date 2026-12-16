import type { Prisma } from '../generated/prisma/client';
import { createHash } from 'node:crypto';

export function deletionIdentityHash(kind: 'email' | 'google', value: string) {
  return createHash('sha256').update(`${kind}:${value}`).digest('hex');
}

// Serialize Google identity creation with account deletion, without holding a
// database lock during provider calls or password verification.
export async function lockDeletionIdentity(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(192837466)`;
}
