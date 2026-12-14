import { libraryCollectionQuerySchema } from '@frame/contracts';

/** Only canonical Library views are accepted by this scoped return convention. */
export function libraryReturnDestination(search: string): string {
  const values = new URLSearchParams(search).getAll('next');
  if (values.length !== 1) return '/';
  const value = values[0];
  if (!value.startsWith('/library') || /[\\#\s\u0000-\u001f]/u.test(value))
    return '/';
  const url = new URL(value, 'https://frame.invalid');
  if (url.origin !== 'https://frame.invalid' || url.pathname !== '/library')
    return '/';
  if (
    [...url.searchParams.keys()].some(
      (key) => url.searchParams.getAll(key).length !== 1,
    )
  )
    return '/';
  const result = libraryCollectionQuerySchema.safeParse({
    collection: 'watchlist',
    ...Object.fromEntries(url.searchParams),
  });
  if (!result.success) return '/';
  return `/library${url.search}`;
}
