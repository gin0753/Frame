import {
  recommendationQuerySchema,
  recommendationResponseSchema,
  genrePreferencesResponseSchema,
  updateGenrePreferencesRequestSchema,
  type UpdateGenrePreferencesRequest,
} from '@frame/contracts';
import { privateRequest, LibraryError } from '../library/client';

export const recommendationsClient = {
  async recommendations(limit: number, userId: string, signal: AbortSignal) {
    const query = recommendationQuerySchema.safeParse({ limit: String(limit) });
    if (!query.success) throw new LibraryError('validation');
    const result = recommendationResponseSchema.safeParse(
      await privateRequest(
        `/api/v1/me/recommendations?limit=${query.data.limit}`,
        signal,
        userId,
      ),
    );
    if (!result.success || result.data.limit !== limit)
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
