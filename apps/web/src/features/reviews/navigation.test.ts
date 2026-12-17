import { expect, it } from 'vitest';
import { authReturnDestination } from '../auth/return-destination';
import { parseReviewsQuery, reviewsHref } from './navigation';
it('validates Reviews page navigation and sign-in return without unsupported sorts or duplicate inputs', () => {
  const href = reviewsHref({ page: '2', sort: 'updated' });
  expect(href).toBe('/library?view=reviews&page=2');
  expect(authReturnDestination('?next=' + encodeURIComponent(href))).toBe(href);
  for (const query of [
    'view=reviews&sort=score',
    'view=reviews&collection=watched',
    'view=reviews&page=2&page=3',
    'view=reviews&page=501',
  ])
    expect(parseReviewsQuery(new URLSearchParams(query))).toBeNull();
});
