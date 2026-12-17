import {
  journalHistoryQuerySchema,
  type JournalHistoryQuery,
} from '@frame/contracts';
export function ratingsHref(
  query: JournalHistoryQuery = { page: '1', sort: 'updated' },
) {
  const params = new URLSearchParams({ view: 'ratings' });
  if (query.page !== '1') params.set('page', query.page);
  if (query.sort !== 'updated') params.set('sort', query.sort);
  return `/library?${params}`;
}
export function parseRatingsQuery(
  params: Pick<URLSearchParams, 'get' | 'getAll' | 'keys'>,
) {
  if (params.get('view') !== 'ratings') return null;
  const keys = [...params.keys()];
  if (
    keys.some(
      (key) =>
        !['view', 'page', 'sort'].includes(key) ||
        params.getAll(key).length !== 1,
    )
  )
    return null;
  const result = journalHistoryQuerySchema.safeParse(
    Object.fromEntries(
      keys.filter((k) => k !== 'view').map((k) => [k, params.get(k)]),
    ),
  );
  return result.success ? result.data : null;
}
