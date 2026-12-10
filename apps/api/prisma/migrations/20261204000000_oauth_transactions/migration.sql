CREATE TABLE "OAuthTransaction" (
    "id" UUID NOT NULL,
    "stateHash" CHAR(64) NOT NULL,
    "bindingHash" CHAR(64) NOT NULL,
    "verifier" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OAuthTransaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OAuthTransaction_source_check" CHECK ("source" IN ('login', 'register'))
);
CREATE UNIQUE INDEX "OAuthTransaction_stateHash_key" ON "OAuthTransaction"("stateHash");
CREATE UNIQUE INDEX "OAuthTransaction_bindingHash_key" ON "OAuthTransaction"("bindingHash");
CREATE INDEX "OAuthTransaction_expiresAt_idx" ON "OAuthTransaction"("expiresAt");
