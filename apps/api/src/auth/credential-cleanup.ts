import { DatabaseService } from '../database/database.service';

// Each run removes at most 100 expired rows per table. Recheck expiry at
// deletion, and skip rows locked by concurrent consumers.
export async function cleanupExpiredCredentials(db: DatabaseService) {
  if (!db.client) throw new Error('Database is not configured');
  return db.client.$transaction(async (tx) => {
    // Prisma's adapter schema does not set PostgreSQL's raw-query search path.
    // quote_ident treats the configured schema as one identifier, not SQL.
    await tx.$queryRaw`SELECT set_config('search_path', quote_ident(${db.schema}), true)`;
    const sessions =
      await tx.$executeRaw`DELETE FROM "Session" WHERE id IN (SELECT id FROM "Session" WHERE "expiresAt" <= clock_timestamp() ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED) AND "expiresAt" <= clock_timestamp()`;
    const oauth =
      await tx.$executeRaw`DELETE FROM "OAuthTransaction" WHERE id IN (SELECT id FROM "OAuthTransaction" WHERE "expiresAt" <= clock_timestamp() ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED) AND "expiresAt" <= clock_timestamp()`;
    const email =
      await tx.$executeRaw`DELETE FROM "EmailActionToken" WHERE id IN (SELECT id FROM "EmailActionToken" WHERE "expiresAt" <= clock_timestamp() ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED) AND "expiresAt" <= clock_timestamp()`;
    const barriers =
      await tx.$executeRaw`DELETE FROM "DeletedIdentityBarrier" WHERE "identityHash" IN (SELECT "identityHash" FROM "DeletedIdentityBarrier" WHERE "expiresAt" <= clock_timestamp() ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED) AND "expiresAt" <= clock_timestamp()`;
    return { sessions, oauth, email, barriers };
  });
}

if (require.main === module) {
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== '--confirm-expired-only'
  ) {
    console.error('Explicit --confirm-expired-only is required.');
    process.exitCode = 1;
  } else {
    const db = new DatabaseService();
    cleanupExpiredCredentials(db)
      .then((counts) => console.log(JSON.stringify(counts)))
      .catch(() => {
        console.error('Credential cleanup failed.');
        process.exitCode = 1;
      })
      .finally(() => db.onApplicationShutdown());
  }
}
