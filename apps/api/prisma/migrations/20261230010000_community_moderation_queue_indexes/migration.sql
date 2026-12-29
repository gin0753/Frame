-- Global hidden queues are independent of movie/parent-scoped public indexes.
CREATE INDEX "CommunityReview_state_updatedAt_id_idx" ON "CommunityReview"("state", "updatedAt", "id");
CREATE INDEX "CommunityReply_state_updatedAt_id_idx" ON "CommunityReply"("state", "updatedAt", "id");
