-- Existing accounts remain unverified and retain existing sign-in behavior.
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMPTZ(3), ADD COLUMN "emailVerificationRequired" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "EmailActionToken" (
 "id" UUID NOT NULL, "userId" UUID NOT NULL, "purpose" TEXT NOT NULL,
 "tokenHash" CHAR(64) NOT NULL, "credentialDigest" CHAR(64) NOT NULL,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "EmailActionToken_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "EmailActionToken_purpose_check" CHECK ("purpose" IN ('verify', 'reset')),
 CONSTRAINT "EmailActionToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EmailActionToken_tokenHash_key" ON "EmailActionToken"("tokenHash");
CREATE UNIQUE INDEX "EmailActionToken_userId_purpose_key" ON "EmailActionToken"("userId", "purpose");
CREATE INDEX "EmailActionToken_expiresAt_idx" ON "EmailActionToken"("expiresAt");
