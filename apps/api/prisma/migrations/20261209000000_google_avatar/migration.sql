-- Optional provider-controlled metadata. Existing identities retain null.
ALTER TABLE "OAuthIdentity" ADD COLUMN "avatarUrl" TEXT;
