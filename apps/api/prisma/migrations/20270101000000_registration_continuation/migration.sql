CREATE TABLE "RegistrationTransaction" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "browserHash" CHAR(64) NOT NULL,
    "next" TEXT NOT NULL DEFAULT '/',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RegistrationTransaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RegistrationTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RegistrationTransaction_tokenHash_key" ON "RegistrationTransaction"("tokenHash");
CREATE INDEX "RegistrationTransaction_userId_idx" ON "RegistrationTransaction"("userId");
CREATE INDEX "RegistrationTransaction_expiresAt_idx" ON "RegistrationTransaction"("expiresAt");
