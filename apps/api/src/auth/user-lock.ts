import { UnauthorizedException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

// Credential/session writers acquire User first. Never change updatedAt to lock.
export async function lockActiveUser(
  tx: Prisma.TransactionClient,
  id: string,
  schema: string,
) {
  await tx.$queryRaw`SELECT set_config('search_path', quote_ident(${schema}), true)`;
  const rows = await tx.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM "User" WHERE id = ${id}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
  if (rows.length !== 1) throw new UnauthorizedException();
}
