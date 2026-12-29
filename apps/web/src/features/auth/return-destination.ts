import {
  libraryCollectionQuerySchema,
  movieParamsSchema,
  discoverQuerySchema,
  searchQuerySchema,
} from '@frame/contracts';
import { parseRatingsQuery } from '../ratings/navigation';
import { parseReviewsQuery } from '../reviews/navigation';

/** Only validated FRAME browsing views are accepted; no mutation intent is retained. */
export function authReturnDestination(search: string): string {
  const values = new URLSearchParams(search).getAll('next');
  if (values.length !== 1) return '/';
  const value = values[0];
  if (!value.startsWith('/') || /[\\#\s\u0000-\u001f]/u.test(value)) return '/';
  const url = new URL(value, 'https://frame.invalid');
  if (url.origin !== 'https://frame.invalid') return '/';
  if (
    [...url.searchParams.keys()].some(
      (key) => url.searchParams.getAll(key).length !== 1,
    )
  )
    return '/';
  if (url.pathname === '/for-you' && !url.search) return '/for-you';
  const input = Object.fromEntries(url.searchParams);
  const valid =
    url.pathname === '/library'
      ? url.searchParams.get('view') === 'ratings'
        ? !!parseRatingsQuery(url.searchParams)
        : url.searchParams.get('view') === 'reviews'
          ? !!parseReviewsQuery(url.searchParams)
          : libraryCollectionQuerySchema.safeParse({
              collection: 'watchlist',
              ...input,
            }).success
      : url.pathname === '/discover'
        ? discoverQuerySchema.safeParse(input).success
        : url.pathname === '/search'
          ? !url.search || searchQuerySchema.safeParse(input).success
          : /^\/movies\/[1-9]\d*$/.test(url.pathname) &&
            !url.search &&
            movieParamsSchema.safeParse({ tmdbMovieId: url.pathname.slice(8) })
              .success;
  if (!valid) return '/';
  return `${url.pathname}${url.search}`;
}
