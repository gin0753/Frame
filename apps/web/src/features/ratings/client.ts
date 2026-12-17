import {
  apiErrorSchema,
  journalHistoryQuerySchema,
  journalResponseSchema,
  ratingHistoryResponseSchema,
  ratingInputSchema,
  ratingRecordSchema,
  journalDeleteResponseSchema,
  movieParamsSchema,
  type JournalHistoryQuery,
  reviewHistoryQuerySchema,
  reviewHistoryResponseSchema,
  reviewInputSchema,
  reviewRecordSchema,
  type ReviewHistoryQuery,
} from '@frame/contracts';
import { LibraryError } from '../library/client';

async function request(
  path: string,
  userId: string,
  signal: AbortSignal,
  method = 'GET',
  body?: unknown,
) {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        'X-Frame-Expected-User-Id': userId,
        ...(method !== 'GET'
          ? { 'Content-Type': 'application/json', 'X-Frame-Client': 'web' }
          : {}),
      },
      ...(method !== 'GET' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
  } catch {
    throw new LibraryError(method === 'GET' ? 'unavailable' : 'ambiguous');
  }
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(
      await response.json().catch(() => null),
    );
    const kind =
      response.status === 401
        ? 'unauthenticated'
        : response.status === 403
          ? 'forbidden'
          : response.status === 400
            ? 'validation'
            : method !== 'GET' && response.status >= 500
              ? 'ambiguous'
              : 'unavailable';
    throw new LibraryError(
      kind,
      error.success ? error.data.error.code : undefined,
    );
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new LibraryError(method === 'GET' ? 'unavailable' : 'ambiguous');
  }
}
function validId(id: number) {
  if (!movieParamsSchema.safeParse({ tmdbMovieId: String(id) }).success)
    throw new LibraryError('validation');
}
export const journalClient = {
  async reviews(
    query: ReviewHistoryQuery,
    userId: string,
    signal: AbortSignal,
  ) {
    const parsed = reviewHistoryQuerySchema.safeParse(query);
    if (!parsed.success) throw new LibraryError('validation');
    const result = reviewHistoryResponseSchema.safeParse(
      await request(
        `/api/v1/me/reviews?${new URLSearchParams(parsed.data)}`,
        userId,
        signal,
      ),
    );
    if (!result.success || result.data.page !== Number(parsed.data.page))
      throw new LibraryError('unavailable');
    return result.data;
  },
  async saveReview(
    id: number,
    body: string | null,
    userId: string,
    signal: AbortSignal,
  ) {
    validId(id);
    if (body === null) {
      const result = journalDeleteResponseSchema.safeParse(
        await request(`/api/v1/me/reviews/${id}`, userId, signal, 'DELETE'),
      );
      if (!result.success) throw new LibraryError('ambiguous');
      return null;
    }
    const input = reviewInputSchema.safeParse({ body });
    if (!input.success) throw new LibraryError('validation');
    const result = reviewRecordSchema.safeParse(
      await request(
        `/api/v1/me/reviews/${id}`,
        userId,
        signal,
        'PUT',
        input.data,
      ),
    );
    if (!result.success || result.data.tmdbMovieId !== id)
      throw new LibraryError('ambiguous');
    return result.data;
  },
  async movie(id: number, userId: string, signal: AbortSignal) {
    validId(id);
    const result = journalResponseSchema.safeParse(
      await request(`/api/v1/me/journal/${id}`, userId, signal),
    );
    if (
      !result.success ||
      (result.data.rating && result.data.rating.tmdbMovieId !== id) ||
      (result.data.review && result.data.review.tmdbMovieId !== id)
    )
      throw new LibraryError('unavailable');
    return result.data;
  },
  async history(
    query: JournalHistoryQuery,
    userId: string,
    signal: AbortSignal,
  ) {
    const parsed = journalHistoryQuerySchema.safeParse(query);
    if (!parsed.success) throw new LibraryError('validation');
    const params = new URLSearchParams(parsed.data);
    const result = ratingHistoryResponseSchema.safeParse(
      await request(`/api/v1/me/ratings?${params}`, userId, signal),
    );
    if (!result.success || result.data.page !== Number(parsed.data.page))
      throw new LibraryError('unavailable');
    return result.data;
  },
  async save(
    id: number,
    score: number | null,
    userId: string,
    signal: AbortSignal,
  ) {
    validId(id);
    if (score === null) {
      const result = journalDeleteResponseSchema.safeParse(
        await request(`/api/v1/me/ratings/${id}`, userId, signal, 'DELETE'),
      );
      if (!result.success) throw new LibraryError('ambiguous');
      return null;
    }
    const input = ratingInputSchema.safeParse({ score });
    if (!input.success) throw new LibraryError('validation');
    const result = ratingRecordSchema.safeParse(
      await request(
        `/api/v1/me/ratings/${id}`,
        userId,
        signal,
        'PUT',
        input.data,
      ),
    );
    if (!result.success || result.data.tmdbMovieId !== id)
      throw new LibraryError('ambiguous');
    return result.data;
  },
};
// Preserve the accepted Rating consumer API; both use the same transport.
export const ratingsClient = journalClient;
