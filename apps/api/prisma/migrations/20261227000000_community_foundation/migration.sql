CREATE TYPE "CommunityContentState" AS ENUM ('PUBLISHED', 'HIDDEN', 'DELETED');

ALTER TABLE "User" ADD COLUMN "communityDisplayName" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_communityDisplayName_valid" CHECK (
  "communityDisplayName" IS NULL OR
  (char_length("communityDisplayName") BETWEEN 1 AND 100 AND "communityDisplayName" = btrim("communityDisplayName", chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)))
);

CREATE TABLE "CommunityReview" (
  "id" UUID NOT NULL,
  "userId" UUID,
  "tmdbMovieId" INTEGER NOT NULL,
  "rating" INTEGER,
  "body" TEXT,
  "spoiler" BOOLEAN NOT NULL DEFAULT false,
  "state" "CommunityContentState" NOT NULL DEFAULT 'PUBLISHED',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CommunityReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommunityReview_valid" CHECK (
    "tmdbMovieId" > 0 AND
    (("state" IN ('PUBLISHED', 'HIDDEN') AND "userId" IS NOT NULL AND "rating" BETWEEN 1 AND 10 AND "rating" IS NOT NULL AND "body" IS NOT NULL AND char_length("body") BETWEEN 1 AND 5000 AND "body" = btrim("body", chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)))
     OR ("state" = 'DELETED' AND "userId" IS NULL AND "rating" IS NULL AND "body" IS NULL AND "spoiler" = false))
  )
);
CREATE UNIQUE INDEX "CommunityReview_userId_tmdbMovieId_key" ON "CommunityReview"("userId", "tmdbMovieId");
CREATE INDEX "CommunityReview_tmdbMovieId_state_createdAt_id_idx" ON "CommunityReview"("tmdbMovieId", "state", "createdAt", "id");
ALTER TABLE "CommunityReview" ADD CONSTRAINT "CommunityReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
