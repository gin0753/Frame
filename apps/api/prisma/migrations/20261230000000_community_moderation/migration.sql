CREATE TYPE "CommunityReportReason" AS ENUM ('SPAM','HARASSMENT','INAPPROPRIATE','SPOILERS','OTHER');
CREATE TYPE "CommunityReportStatus" AS ENUM ('PENDING','DISMISSED','RESOLVED');
CREATE TYPE "CommunityModerationAction" AS ENUM ('DISMISS','HIDE','RESTORE');
CREATE TYPE "CommunityTargetKind" AS ENUM ('REVIEW','REPLY');
CREATE TABLE "CommunityReport" (
 "id" UUID NOT NULL PRIMARY KEY, "reporterId" UUID NOT NULL,
 "reviewId" UUID, "replyId" UUID,
 "reason" "CommunityReportReason" NOT NULL, "details" TEXT,
 "status" "CommunityReportStatus" NOT NULL DEFAULT 'PENDING',
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "CommunityReport_target" CHECK (("reviewId" IS NOT NULL)::integer + ("replyId" IS NOT NULL)::integer = 1),
 CONSTRAINT "CommunityReport_details" CHECK ("details" IS NULL OR (char_length("details") BETWEEN 1 AND 1000 AND "details" = btrim("details", chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)))),
 CONSTRAINT "CommunityReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CommunityReport_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "CommunityReview"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CommunityReport_replyId_fkey" FOREIGN KEY ("replyId") REFERENCES "CommunityReply"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CommunityReport_reporterId_reviewId_key" ON "CommunityReport"("reporterId","reviewId");
CREATE UNIQUE INDEX "CommunityReport_reporterId_replyId_key" ON "CommunityReport"("reporterId","replyId");
CREATE INDEX "CommunityReport_status_createdAt_id_idx" ON "CommunityReport"("status","createdAt","id");
CREATE INDEX "CommunityReport_reviewId_status_idx" ON "CommunityReport"("reviewId","status");
CREATE INDEX "CommunityReport_replyId_status_idx" ON "CommunityReport"("replyId","status");
CREATE TABLE "CommunityModerationAudit" (
 "id" UUID NOT NULL PRIMARY KEY, "actorId" UUID, "reviewId" UUID, "replyId" UUID,
 "targetKind" "CommunityTargetKind" NOT NULL, "action" "CommunityModerationAction" NOT NULL, "reason" "CommunityReportReason",
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "CommunityModerationAudit_target" CHECK (("reviewId" IS NULL OR "targetKind" = 'REVIEW') AND ("replyId" IS NULL OR "targetKind" = 'REPLY')),
 CONSTRAINT "CommunityModerationAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "CommunityModerationAudit_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "CommunityReview"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "CommunityModerationAudit_replyId_fkey" FOREIGN KEY ("replyId") REFERENCES "CommunityReply"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "CommunityModerationAudit_createdAt_id_idx" ON "CommunityModerationAudit"("createdAt","id");
CREATE INDEX "CommunityModerationAudit_reviewId_idx" ON "CommunityModerationAudit"("reviewId");
CREATE INDEX "CommunityModerationAudit_replyId_idx" ON "CommunityModerationAudit"("replyId");
CREATE INDEX "CommunityModerationAudit_actorId_idx" ON "CommunityModerationAudit"("actorId");
