import {
  libraryCollectionQuerySchema,
  type LibraryCollectionQuery,
} from '@frame/contracts';

export const collectionLabels = {
  watchlist: 'Watchlist',
  favorites: 'Favorites',
  watched: 'Watched',
} as const;
export type Collection = keyof typeof collectionLabels;

export function parseLibraryQuery(
  params: Pick<URLSearchParams, 'get' | 'getAll' | 'keys'>,
) {
  const input = Object.fromEntries(
    ['collection', 'page', 'q', 'genreId', 'sort'].flatMap((key) => {
      const value = params.get(key);
      return value === null || value === '' ? [] : [[key, value]];
    }),
  );
  const parsed = libraryCollectionQuerySchema.safeParse({
    collection: 'watchlist',
    ...input,
  });
  const duplicate = ['collection', 'page', 'q', 'genreId', 'sort'].some(
    (key) => params.getAll(key).length > 1,
  );
  const unknown = [...params.keys()].some(
    (key) => !['collection', 'page', 'q', 'genreId', 'sort'].includes(key),
  );
  return parsed.success && !duplicate && !unknown
    ? { query: parsed.data, invalid: false }
    : { query: null, invalid: true };
}

export function libraryHref(query: LibraryCollectionQuery) {
  const params = new URLSearchParams({ collection: query.collection });
  if (query.page !== '1') params.set('page', query.page);
  if (query.q) params.set('q', query.q);
  if (query.genreId) params.set('genreId', query.genreId);
  if (query.sort !== 'updated') params.set('sort', query.sort);
  return `/library?${params}`;
}

export function ordinaryLibraryHref(collection: Collection) {
  return libraryHref({ collection, page: '1', sort: 'updated' });
}
