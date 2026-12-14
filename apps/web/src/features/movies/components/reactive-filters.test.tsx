import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CollectionControls } from '@/features/library/collection-controls';
import { DiscoverFilters } from '@/app/discover/discover-filters';
const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  search: '',
  generation: 1,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigation.push }),
  useSearchParams: () => new URLSearchParams(navigation.search),
}));
vi.mock('@/features/auth/provider', () => ({
  useAuth: () => ({ scope: { generation: navigation.generation } }),
}));
const query = { collection: 'watchlist', page: '3', sort: 'updated' } as const;
const genres = [{ id: 18, name: 'Drama' }];
beforeEach(() => {
  vi.useFakeTimers();
  navigation.push.mockReset();
  navigation.search = '';
  navigation.generation = 1;
});
afterEach(() => vi.useRealTimers());
const advance = () => act(() => vi.advanceTimersByTimeAsync(500));

it('debounces title, coalesces combined changes and applies genre/sort immediately without Apply', async () => {
  render(<CollectionControls query={query} genres={genres} />);
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'A' } });
  fireEvent.change(input, { target: { value: 'A film' } });
  await act(() => vi.advanceTimersByTimeAsync(499));
  expect(navigation.push).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Genre' }), {
    target: { value: '18' },
  });
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/library?collection=watchlist&q=A+film&genreId=18',
    { scroll: false },
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
    target: { value: 'title' },
  });
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/library?collection=watchlist&q=A+film&genreId=18&sort=title',
    { scroll: false },
  );
  await advance();
  expect(navigation.push).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
});
it('commits title after 500ms, preserves a newer draft through its own URL commit, and cancels on history/reset/unmount', async () => {
  const view = render(<CollectionControls query={query} genres={genres} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'one' } });
  await advance();
  expect(navigation.push).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'two' } });
  view.rerender(
    <CollectionControls
      query={{ ...query, page: '1', q: 'one' }}
      genres={genres}
    />,
  );
  expect(screen.getByRole('searchbox')).toHaveValue('two');
  await advance();
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/library?collection=watchlist&q=two',
    { scroll: false },
  );
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'obsolete' },
  });
  view.rerender(
    <CollectionControls
      query={{ ...query, page: '2', q: 'history' }}
      genres={genres}
    />,
  );
  expect(screen.getByRole('searchbox')).toHaveValue('history');
  await advance();
  expect(navigation.push).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  await advance();
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(navigation.push).toHaveBeenCalledTimes(3);
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'unmounted' },
  });
  view.unmount();
  await advance();
  expect(navigation.push).toHaveBeenCalledTimes(3);
});
it('does not submit unchanged conditions and retires pending title intent when a navigation link is followed', async () => {
  render(
    <>
      <CollectionControls query={query} genres={genres} />
      <a
        href="/library?collection=favorites"
        onClick={(event) => event.preventDefault()}
      >
        Next collection
      </a>
    </>,
  );
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' ' } });
  await advance();
  expect(navigation.push).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'draft' },
  });
  fireEvent.click(screen.getByRole('link'));
  await advance();
  expect(navigation.push).not.toHaveBeenCalled();
});
it('supersedes a pending genre navigation when reverting to the committed value without duplicate submissions', () => {
  render(<CollectionControls query={query} genres={genres} />);
  const genre = screen.getByRole('combobox', { name: 'Genre' });
  fireEvent.change(genre, { target: { value: '18' } });
  fireEvent.change(genre, { target: { value: '' } });
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/library?collection=watchlist',
    { scroll: false },
  );
  fireEvent.change(genre, { target: { value: '' } });
  expect(navigation.push).toHaveBeenCalledTimes(2);
});
it('validates debounced Discover years, keeps incomplete/invalid drafts and applies valid combined controls', async () => {
  vi.useRealTimers();
  const request = Promise.resolve({ items: genres });
  render(<DiscoverFilters request={request} filterHref="/discover" />);
  await act(async () => {
    await request;
  });
  vi.useFakeTimers();
  const from = screen.getByLabelText('From year'),
    to = screen.getByLabelText('To year');
  for (const year of ['20', 'bad', '1799', '2101']) {
    fireEvent.change(from, { target: { value: year } });
    await advance();
  }
  expect(navigation.push).not.toHaveBeenCalled();
  fireEvent.change(from, { target: { value: '2020' } });
  fireEvent.change(to, { target: { value: '2000' } });
  await advance();
  expect(navigation.push).not.toHaveBeenCalled();
  fireEvent.change(to, { target: { value: '2024' } });
  await advance();
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/discover?yearFrom=2020&yearTo=2024',
    { scroll: false },
  );
  fireEvent.change(screen.getByLabelText('Genre'), { target: { value: '18' } });
  fireEvent.change(screen.getByLabelText('Sort'), {
    target: { value: 'rated' },
  });
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/discover?genreId=18&yearFrom=2020&yearTo=2024&sort=rated',
    { scroll: false },
  );
  fireEvent.change(from, { target: { value: '' } });
  fireEvent.change(to, { target: { value: '' } });
  await advance();
  expect(navigation.push).toHaveBeenLastCalledWith(
    '/discover?genreId=18&sort=rated',
    { scroll: false },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  await advance();
  expect(navigation.push).toHaveBeenLastCalledWith('/discover', {
    scroll: false,
  });
});
it('reserves Reset and delays year feedback while a four-digit draft is being entered', async () => {
  vi.useRealTimers();
  const request = Promise.resolve({ items: genres });
  render(<DiscoverFilters request={request} filterHref="/discover" />);
  await act(async () => {
    await request;
  });
  vi.useFakeTimers();
  const reset = screen.getByRole('button', { name: 'Reset' });
  const from = screen.getByLabelText('From year');
  expect(reset).toBeDisabled();
  fireEvent.change(from, { target: { value: '20' } });
  expect(reset).toBeEnabled();
  expect(from).not.toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText('Optional · 1800–2100')).toBeVisible();
  await advance();
  expect(from).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText('Enter a year between 1800 and 2100.')).toBeVisible();
  fireEvent.click(reset);
  expect(from).toHaveValue('');
  expect(reset).toBeDisabled();
});
it('retries an unavailable genre dictionary locally without losing the selection', async () => {
  vi.useRealTimers();
  navigation.search = 'genreId=18';
  const fetcher = vi
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ items: genres }) });
  vi.stubGlobal('fetch', fetcher);
  const request = Promise.resolve(null);
  await act(async () => {
    render(
      <DiscoverFilters request={request} filterHref="/discover?genreId=18" />,
    );
    await request;
  });
  expect(screen.getByLabelText('Genre')).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await screen.findByRole('option', { name: 'Drama' });
  expect(screen.getByLabelText('Genre')).toHaveValue('18');
  expect(screen.getByLabelText('Genre')).toBeEnabled();
  expect(navigation.push).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
it('cancels a debounced public filter on an account generation change', async () => {
  vi.useRealTimers();
  const request = Promise.resolve({ items: genres });
  const view = render(
    <DiscoverFilters request={request} filterHref="/discover" />,
  );
  await act(async () => {
    await request;
  });
  vi.useFakeTimers();
  fireEvent.change(screen.getByLabelText('From year'), {
    target: { value: '2000' },
  });
  navigation.generation++;
  view.rerender(<DiscoverFilters request={request} filterHref="/discover" />);
  await advance();
  expect(navigation.push).not.toHaveBeenCalled();
  expect(screen.getByLabelText('From year')).toHaveValue('');
});

it('restores Discover from the current URL on Back even if a pending transition never changed the observed URL', async () => {
  vi.useRealTimers();
  navigation.search = 'yearFrom=2000&yearTo=2020';
  const request = Promise.resolve({ items: genres });
  await act(async () => {
    render(
      <DiscoverFilters
        request={request}
        filterHref="/discover?yearFrom=2000&yearTo=2020"
      />,
    );
  });
  fireEvent.change(screen.getByLabelText('Sort'), {
    target: { value: 'rated' },
  });
  expect(screen.getByLabelText('Sort')).toHaveValue('rated');
  fireEvent.popState(window);
  expect(screen.getByLabelText('Sort')).toHaveValue('popular');
  expect(screen.getByLabelText('From year')).toHaveValue('2000');
});
