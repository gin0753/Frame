CREATE TABLE "DeletedIdentityBarrier" (
  "identityHash" CHAR(64) NOT NULL,
  "deletedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DeletedIdentityBarrier_pkey" PRIMARY KEY ("identityHash")
);
CREATE INDEX "DeletedIdentityBarrier_expiresAt_idx" ON "DeletedIdentityBarrier"("expiresAt");

ALTER TABLE "EmailActionToken" ADD COLUMN "sessionId" UUID, ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmailActionToken" DROP CONSTRAINT "EmailActionToken_purpose_check";
ALTER TABLE "EmailActionToken" ADD CONSTRAINT "EmailActionToken_purpose_check"
  CHECK (("purpose" IN ('verify', 'reset') AND "sessionId" IS NULL)
    OR ("purpose" = 'delete' AND "sessionId" IS NOT NULL));
