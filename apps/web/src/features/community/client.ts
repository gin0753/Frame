import {
  communityDeleteSchema,
  communityIdentitySchema,
  communityListSchema,
  communityReviewSchema,
  communityPublishedReviewSchema,
  communityLikeSchema,
  communityReplyListSchema,
  communityReplyMutationSchema,
  communityReplySchema,
  communityReportResultSchema,
  communityModerationAccessSchema,
  communityModerationReportsSchema,
  communityModerationHiddenSchema,
  communityModerationHistorySchema,
  communityModerationResultSchema,
} from '@frame/contracts';

export type CommunityReview = ReturnType<typeof communityReviewSchema.parse>;
export type PublishedCommunityReview = ReturnType<
  typeof communityPublishedReviewSchema.parse
>;
export type CommunityReply = ReturnType<typeof communityReplySchema.parse>;
export type ReviewInput = { rating: number; body: string; spoiler: boolean };
export class CommunityError extends Error {
  constructor(public readonly status: number) {
    super('Community request failed');
  }
}
async function communityRequest<T>(
  path: string,
  schema: { parse: (value: unknown) => T },
  userId: string,
  signal?: AbortSignal,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, {
    method,
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      ...(userId ? { 'X-Frame-Expected-User-Id': userId } : {}),
      ...(method !== 'GET'
        ? { 'Content-Type': 'application/json', 'X-Frame-Client': 'web' }
        : {}),
    },
    ...(method !== 'GET' ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  if (!response.ok) throw new CommunityError(response.status);
  return schema.parse(await response.json());
}
export const communityClient = {
  list: (
    id: number,
    sort: string,
    offset: number,
    userId: string,
    signal?: AbortSignal,
  ) =>
    communityRequest(
      `movies/${id}/community/reviews?sort=${sort}&offset=${offset}&limit=10`,
      communityListSchema,
      userId,
      signal,
    ),
  identity: (userId: string, signal?: AbortSignal) =>
    communityRequest(
      'me/community-identity',
      communityIdentitySchema,
      userId,
      signal,
    ),
  setIdentity: (userId: string, communityDisplayName: string) =>
    communityRequest(
      'me/community-identity',
      communityIdentitySchema,
      userId,
      undefined,
      'PUT',
      { communityDisplayName },
    ),
  save: (id: number, userId: string, input: ReviewInput, reviewId?: string) =>
    communityRequest(
      reviewId
        ? `community/reviews/${reviewId}`
        : `movies/${id}/community/reviews`,
      communityPublishedReviewSchema,
      userId,
      undefined,
      reviewId ? 'PATCH' : 'POST',
      input,
    ),
  remove: (id: string, userId: string) =>
    communityRequest(
      `community/reviews/${id}`,
      communityDeleteSchema,
      userId,
      undefined,
      'DELETE',
    ),
  like: (id: string, userId: string, liked: boolean) =>
    communityRequest(
      `community/reviews/${id}/like`,
      communityLikeSchema,
      userId,
      undefined,
      liked ? 'PUT' : 'DELETE',
    ),
  replies: (id: string, offset: number, userId: string, signal?: AbortSignal) =>
    communityRequest(
      `community/reviews/${id}/replies?offset=${offset}&limit=10`,
      communityReplyListSchema,
      userId,
      signal,
    ),
  saveReply: (
    reviewId: string,
    userId: string,
    input: { body: string; spoiler: boolean },
    replyId?: string,
  ) =>
    communityRequest(
      replyId
        ? `community/replies/${replyId}`
        : `community/reviews/${reviewId}/replies`,
      communityReplyMutationSchema,
      userId,
      undefined,
      replyId ? 'PATCH' : 'POST',
      input,
    ),
  removeReply: (id: string, userId: string) =>
    communityRequest(
      `community/replies/${id}`,
      communityReplyMutationSchema,
      userId,
      undefined,
      'DELETE',
    ),
  report: (
    kind: 'REVIEW' | 'REPLY',
    id: string,
    userId: string,
    input: { reason: string; details?: string },
  ) =>
    communityRequest(
      'community/reports/' + kind + '/' + id,
      communityReportResultSchema,
      userId,
      undefined,
      'POST',
      input,
    ),
  moderationAccess: (userId: string, signal?: AbortSignal) =>
    communityRequest(
      'community/moderation/access',
      communityModerationAccessSchema,
      userId,
      signal,
    ),
  moderationReports: (userId: string, offset: number, signal?: AbortSignal) =>
    communityRequest(
      'community/moderation/reports?offset=' + offset + '&limit=10',
      communityModerationReportsSchema,
      userId,
      signal,
    ),
  moderationHidden: (
    userId: string,
    kind: 'REVIEW' | 'REPLY',
    offset: number,
    signal?: AbortSignal,
  ) =>
    communityRequest(
      'community/moderation/hidden?kind=' +
        kind +
        '&offset=' +
        offset +
        '&limit=10',
      communityModerationHiddenSchema,
      userId,
      signal,
    ),
  moderationHistory: (userId: string, offset: number, signal?: AbortSignal) =>
    communityRequest(
      'community/moderation/history?offset=' + offset + '&limit=10',
      communityModerationHistorySchema,
      userId,
      signal,
    ),
  moderate: (
    userId: string,
    kind: 'REVIEW' | 'REPLY',
    id: string,
    state: 'HIDDEN' | 'PUBLISHED',
  ) =>
    communityRequest(
      'community/moderation/targets/' + kind + '/' + id,
      communityModerationResultSchema,
      userId,
      undefined,
      'PATCH',
      { state },
    ),
  dismissReport: (userId: string, id: string) =>
    communityRequest(
      'community/moderation/reports/' + id + '/dismiss',
      communityModerationResultSchema,
      userId,
      undefined,
      'POST',
      {},
    ),
};
