import {
  apiErrorSchema,
  libraryCollectionQuerySchema,
  libraryCollectionResponseSchema,
  libraryMembershipSchema,
  libraryMembershipsResponseSchema,
  libraryPatchSchema,
  movieParamsSchema,
  type LibraryCollectionQuery,
  type LibraryPatch,
  libraryRemovalSchema,
  libraryRemovalResponseSchema,
  type LibraryRemoval,
  type UpdateGenrePreferencesRequest,
} from '@frame/contracts';

export class LibraryError extends Error {
  constructor(
    readonly kind:
      | 'validation'
      | 'unauthenticated'
      | 'forbidden'
      | 'unavailable'
      | 'ambiguous',
    readonly code?: string,
  ) {
    super('Library request failed.');
  }
}

export async function privateRequest(
  path: string,
  signal: AbortSignal,
  userId: string,
  patch?: LibraryPatch | LibraryRemoval | UpdateGenrePreferencesRequest,
  method = patch ? 'PATCH' : 'GET',
) {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: {
        'X-Frame-Expected-User-Id': userId,
        ...(patch
          ? { 'Content-Type': 'application/json', 'X-Frame-Client': 'web' }
          : {}),
      },
      ...(patch
        ? {
            body: JSON.stringify(patch),
          }
        : {}),
    });
  } catch {
    throw new LibraryError(patch ? 'ambiguous' : 'unavailable');
  }
  if (!response.ok) {
    let code: string | undefined;
    try {
      const error = apiErrorSchema.safeParse(await response.json());
      if (error.success) code = error.data.error.code;
    } catch {
      /* sanitized response */
    }
    const kind =
      response.status === 400
        ? 'validation'
        : response.status === 401
          ? 'unauthenticated'
          : response.status === 403
            ? 'forbidden'
            : patch && response.status >= 500
              ? 'ambiguous'
              : 'unavailable';
    throw new LibraryError(kind, code);
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new LibraryError(patch ? 'ambiguous' : 'unavailable');
  }
}

export const libraryClient = {
  async remove(input: LibraryRemoval, userId: string, signal: AbortSignal) {
    const parsed = libraryRemovalSchema.safeParse(input);
    if (!parsed.success) throw new LibraryError('validation');
    const body = await privateRequest(
      '/api/v1/me/library/remove',
      signal,
      userId,
      parsed.data,
      'POST',
    );
    const result = libraryRemovalResponseSchema.safeParse(body);
    if (!result.success) throw new LibraryError('ambiguous');
    return result.data;
  },
  async memberships(ids: number[], userId: string, signal: AbortSignal) {
    if (
      !ids.length ||
      ids.length > 100 ||
      ids.some(
        (id) =>
          !movieParamsSchema.safeParse({ tmdbMovieId: String(id) }).success,
      )
    )
      throw new LibraryError('validation');
    const body = await privateRequest(
      `/api/v1/me/library/memberships?ids=${ids.join(',')}`,
      signal,
      userId,
    );
    const result = libraryMembershipsResponseSchema.safeParse(body);
    if (!result.success) throw new LibraryError('unavailable');
    const expected = [...new Set(ids)];
    if (
      result.data.items.length !== expected.length ||
      result.data.items.some(
        (item, index) => item.tmdbMovieId !== expected[index],
      )
    )
      throw new LibraryError('unavailable');
    return result.data.items;
  },
  async collection(
    query: LibraryCollectionQuery,
    userId: string,
    signal: AbortSignal,
  ) {
    const parsed = libraryCollectionQuerySchema.safeParse(query);
    if (!parsed.success) throw new LibraryError('validation');
    const params = new URLSearchParams(
      Object.entries(parsed.data).filter(
        ([, value]) => value !== undefined,
      ) as [string, string][],
    );
    const body = await privateRequest(
      `/api/v1/me/library?${params}`,
      signal,
      userId,
    );
    const result = libraryCollectionResponseSchema.safeParse(body);
    if (!result.success) throw new LibraryError('unavailable');
    return result.data;
  },
  async patch(
    id: number,
    patch: LibraryPatch,
    userId: string,
    signal: AbortSignal,
  ) {
    const parsed = libraryPatchSchema.safeParse(patch);
    if (
      !parsed.success ||
      !movieParamsSchema.safeParse({ tmdbMovieId: String(id) }).success
    )
      throw new LibraryError('validation');
    const body = await privateRequest(
      `/api/v1/me/library/${id}`,
      signal,
      userId,
      parsed.data,
    );
    const result = libraryMembershipSchema.safeParse(body);
    if (!result.success || result.data.tmdbMovieId !== id)
      throw new LibraryError('ambiguous');
    return result.data;
  },
};
