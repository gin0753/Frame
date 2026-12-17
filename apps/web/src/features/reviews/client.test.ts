import { afterEach, expect, it, vi } from 'vitest';
import { journalClient } from '../ratings/client';
const record = {
  tmdbMovieId: 7,
  body: 'A line\nAnother 😀',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
afterEach(() => vi.unstubAllGlobals());
it('uses the shared owner-bound transport and preserves trimmed multiline plain text', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(record), { status: 200 }));
  vi.stubGlobal('fetch', fetcher);
  expect(
    await journalClient.saveReview(
      7,
      `  ${record.body}  `,
      'owner',
      new AbortController().signal,
    ),
  ).toEqual(record);
  expect(fetcher).toHaveBeenCalledWith(
    '/api/v1/me/reviews/7',
    expect.objectContaining({
      method: 'PUT',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: expect.objectContaining({
        'X-Frame-Expected-User-Id': 'owner',
        'X-Frame-Client': 'web',
      }),
      body: JSON.stringify({ body: record.body }),
    }),
  );
});
it('handles independent deletion and rejects malformed successful write responses as ambiguous', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response('{"deleted":false}', { status: 200 }))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ ...record, tmdbMovieId: 8 }), {
        status: 200,
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  expect(
    await journalClient.saveReview(
      7,
      null,
      'owner',
      new AbortController().signal,
    ),
  ).toBeNull();
  await expect(
    journalClient.saveReview(
      7,
      record.body,
      'owner',
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ kind: 'ambiguous' });
});
it('validates history pages and unsupported sorting before fetching', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await expect(
    journalClient.reviews(
      { page: '1', sort: 'score' as 'updated' },
      'owner',
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ kind: 'validation' });
  expect(fetcher).not.toHaveBeenCalled();
});
