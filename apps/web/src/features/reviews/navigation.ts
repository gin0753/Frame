import {
  reviewHistoryQuerySchema,
  type ReviewHistoryQuery,
} from '@frame/contracts';
export function reviewsHref(
  query: ReviewHistoryQuery = { page: '1', sort: 'updated' },
) {
  const params = new URLSearchParams({ view: 'reviews' });
  if (query.page !== '1') params.set('page', query.page);
  return `/library?${params}`;
}
export function parseReviewsQuery(
  params: Pick<URLSearchParams, 'get' | 'getAll' | 'keys'>,
) {
  if (params.get('view') !== 'reviews') return null;
  const keys = [...params.keys()];
  if (
    keys.some(
      (key) =>
        !['view', 'page', 'sort'].includes(key) ||
        params.getAll(key).length !== 1,
    )
  )
    return null;
  const result = reviewHistoryQuerySchema.safeParse(
    Object.fromEntries(
      keys.filter((key) => key !== 'view').map((key) => [key, params.get(key)]),
    ),
  );
  return result.success ? result.data : null;
}
