import {
  recommendationQuerySchema,
  recommendationResponseSchema,
  genrePreferencesResponseSchema,
  updateGenrePreferencesRequestSchema,
  type UpdateGenrePreferencesRequest,
} from '@frame/contracts';
import { privateRequest, LibraryError } from '../library/client';

export const recommendationsClient = {
  async recommendations(
    limit: number,
    userId: string,
    signal: AbortSignal,
    excludeIds: readonly number[] = [],
    sourcePage = 1,
  ) {
    const query = recommendationQuerySchema.safeParse({
      limit: String(limit),
      sourcePage: String(sourcePage),
      ...(excludeIds.length
        ? { excludeIds: [...excludeIds].sort((a, b) => a - b).join(',') }
        : {}),
    });
    if (!query.success) throw new LibraryError('validation');
    const result = recommendationResponseSchema.safeParse(
      await privateRequest(
        `/api/v1/me/recommendations?limit=${query.data.limit}${query.data.excludeIds ? `&excludeIds=${query.data.excludeIds}` : ''}${sourcePage > 1 ? `&sourcePage=${sourcePage}` : ''}`,
        signal,
        userId,
      ),
    );
    if (
      !result.success ||
      result.data.limit !== limit ||
      (result.data.nextSourcePage !== null &&
        result.data.nextSourcePage < sourcePage) ||
      result.data.items.some((item) => excludeIds.includes(item.movie.id))
    )
      throw new LibraryError('unavailable');
    return result.data;
  },
  async preferences(userId: string, signal: AbortSignal) {
    const result = genrePreferencesResponseSchema.safeParse(
      await privateRequest('/api/v1/me/genre-preferences', signal, userId),
    );
    if (!result.success) throw new LibraryError('unavailable');
    return result.data;
  },
  async save(
    input: UpdateGenrePreferencesRequest,
    userId: string,
    signal: AbortSignal,
  ) {
    const parsed = updateGenrePreferencesRequestSchema.safeParse(input);
    if (!parsed.success) throw new LibraryError('validation');
    const result = genrePreferencesResponseSchema.safeParse(
      await privateRequest(
        '/api/v1/me/genre-preferences',
        signal,
        userId,
        parsed.data,
        'PUT',
      ),
    );
    if (!result.success) throw new LibraryError('ambiguous');
    return result.data;
  },
};
