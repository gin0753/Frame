CREATE TABLE "CommunityReviewLike" (
 "reviewId" UUID NOT NULL, "userId" UUID NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "CommunityReviewLike_pkey" PRIMARY KEY ("reviewId", "userId"),
 CONSTRAINT "CommunityReviewLike_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "CommunityReview"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CommunityReviewLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityReviewLike_userId_idx" ON "CommunityReviewLike"("userId");
CREATE TABLE "CommunityReply" (
 "id" UUID NOT NULL PRIMARY KEY, "reviewId" UUID NOT NULL, "userId" UUID NOT NULL,
 "body" TEXT NOT NULL, "spoiler" BOOLEAN NOT NULL DEFAULT false,
 "state" "CommunityContentState" NOT NULL DEFAULT 'PUBLISHED',
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "CommunityReply_valid" CHECK ("state" IN ('PUBLISHED','HIDDEN') AND char_length("body") BETWEEN 1 AND 1000 AND "body" = btrim("body", chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))),
 CONSTRAINT "CommunityReply_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "CommunityReview"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CommunityReply_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CommunityReply_reviewId_state_createdAt_id_idx" ON "CommunityReply"("reviewId", "state", "createdAt", "id");
CREATE INDEX "CommunityReply_userId_reviewId_idx" ON "CommunityReply"("userId", "reviewId");
