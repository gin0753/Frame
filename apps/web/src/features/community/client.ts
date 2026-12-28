import {
  communityDeleteSchema,
  communityIdentitySchema,
  communityListSchema,
  communityReviewSchema,
} from '@frame/contracts';

export type CommunityReview = ReturnType<typeof communityReviewSchema.parse>;
export type ReviewInput = { rating: number; body: string; spoiler: boolean };
export class CommunityError extends Error {
  constructor(public readonly status: number) {
    super('Community request failed');
  }
}
async function request<T>(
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
    request(
      `movies/${id}/community/reviews?sort=${sort}&offset=${offset}&limit=10`,
      communityListSchema,
      userId,
      signal,
    ),
  identity: (userId: string, signal?: AbortSignal) =>
    request('me/community-identity', communityIdentitySchema, userId, signal),
  setIdentity: (userId: string, communityDisplayName: string) =>
    request(
      'me/community-identity',
      communityIdentitySchema,
      userId,
      undefined,
      'PUT',
      { communityDisplayName },
    ),
  save: (id: number, userId: string, input: ReviewInput, reviewId?: string) =>
    request(
      reviewId
        ? `community/reviews/${reviewId}`
        : `movies/${id}/community/reviews`,
      communityReviewSchema,
      userId,
      undefined,
      reviewId ? 'PATCH' : 'POST',
      input,
    ),
  remove: (id: string, userId: string) =>
    request(
      `community/reviews/${id}`,
      communityDeleteSchema,
      userId,
      undefined,
      'DELETE',
    ),
};
