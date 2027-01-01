import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import {
  deps,
  now,
  props,
  review,
  page,
  mount,
  authenticate,
} from './community-test-support';
import { CommunitySection } from './community-section';
import { communityClient } from './client';
import { journalClient } from '../ratings/client';

it('shares one anonymous list and rating read, conceals spoilers, and renders plain text', async () => {
  mount();
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(communityClient.list).toHaveBeenCalledTimes(1);
  expect(communityClient.identity).not.toHaveBeenCalled();
  expect(journalClient.movie).not.toHaveBeenCalled();
  expect(screen.queryByText(review.body)).toBeNull();
  const keyboard = userEvent.setup();
  screen.getByRole('button', { name: 'Reveal review' }).focus();
  await keyboard.keyboard('{Enter}');
  expect(screen.getByText(review.body)).toBeInTheDocument();
  expect(document.querySelector('script')).toBeNull();
  expect(screen.getByRole('button', { name: 'Hide spoilers' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Hide spoilers' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await keyboard.keyboard(' ');
  expect(screen.queryByText(review.body)).toBeNull();
  expect(screen.getByRole('button', { name: 'Reveal review' })).toHaveFocus();
  expect(
    screen.getByRole('link', { name: 'Sign in to write a review' }),
  ).toHaveAttribute('href', '/login?next=%2Fmovies%2F550');
});

it('uses real offsets and sort keys and deduplicates shifting offset pages', async () => {
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, _sort, offset) =>
      page(
        offset
          ? [
              review,
              {
                ...review,
                id: '33333333-3333-4333-8333-333333333333',
                authorName: 'Second',
              },
            ]
          : [review],
        null,
        offset,
        11,
      ),
  );
  mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load more reviews' }),
  );
  await screen.findByRole('article', { name: 'Review by Second' });
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(communityClient.list).toHaveBeenCalledWith(
    550,
    'top',
    10,
    '',
    expect.any(AbortSignal),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() =>
    expect(communityClient.list).toHaveBeenCalledWith(
      550,
      'latest',
      0,
      '',
      expect.any(AbortSignal),
    ),
  );
});

it('keeps the current movie visible during sorting and never carries it into another movie', async () => {
  let finish!: (value: ReturnType<typeof page>) => void;
  vi.mocked(communityClient.list).mockImplementation(async (id, sort) => {
    if (id === 550 && sort === 'latest')
      return new Promise((resolve) => {
        finish = resolve;
      });
    return page([
      {
        ...review,
        authorName: id === 550 ? 'Current reader' : 'Other film reader',
      },
    ]);
  });
  const view = mount();
  await screen.findByRole('article', { name: 'Review by Current reader' });
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  expect(
    screen.getByRole('article', { name: 'Review by Current reader' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('status', { name: 'Loading community reviews' }),
  ).toBeNull();
  expect(screen.getByText('Updating community reviews…')).toBeInTheDocument();
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} movieId={551} />
    </QueryClientProvider>,
  );
  await screen.findByRole('article', { name: 'Review by Other film reader' });
  expect(
    screen.queryByRole('article', { name: 'Review by Current reader' }),
  ).toBeNull();
  await act(async () => {
    finish(page([{ ...review, authorName: 'Current reader' }]));
  });
  expect(
    screen.queryByRole('article', { name: 'Review by Current reader' }),
  ).toBeNull();
});

it('preserves individual and bulk spoiler choices through sorting and pagination, and resets by movie and account', async () => {
  authenticate();
  const own = {
    ...review,
    id: 'own',
    authorName: 'Me',
    body: 'Own spoiler',
    isOwn: true,
    hasReported: false as const,
  };
  const later = {
    ...review,
    id: 'later',
    authorName: 'Later',
    body: 'Later spoiler',
  };
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, _sort, offset) =>
      page(offset ? [later] : [review, own], own, offset, 11),
  );
  const view = mount();
  await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(screen.queryByText(review.body)).toBeNull();
  const toggle = screen.getByRole('switch', { name: 'Show spoilers' });
  expect(toggle).not.toBeChecked();
  const keyboard = userEvent.setup();
  toggle.focus();
  await keyboard.keyboard(' ');
  expect(toggle).toBeChecked();
  expect(screen.getByText(own.body)).toBeVisible();
  expect(screen.getByText(review.body)).toBeVisible();
  fireEvent.click(
    within(
      screen.getByRole('article', { name: 'Review by Public reader' }),
    ).getByRole('button', { name: 'Hide spoilers' }),
  );
  expect(screen.queryByText(review.body)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() =>
    expect(communityClient.list).toHaveBeenCalledWith(
      550,
      'latest',
      0,
      now.userId,
      expect.any(AbortSignal),
    ),
  );
  expect(screen.getByRole('switch', { name: 'Show spoilers' })).toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load more reviews' }),
  );
  expect(await screen.findByText(later.body)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  expect(screen.queryByText(own.body)).toBeNull();
  expect(screen.queryByText(later.body)).toBeNull();
  fireEvent.click(
    within(screen.getByRole('article', { name: 'Review by Later' })).getByRole(
      'button',
      { name: 'Reveal review' },
    ),
  );
  expect(screen.getByText(later.body)).toBeVisible();
  const rerender = (movieId: number) =>
    view.rerender(
      <QueryClientProvider client={deps.client}>
        <CommunitySection {...props} movieId={movieId} />
      </QueryClientProvider>,
    );
  rerender(551);
  await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  authenticate('44444444-4444-4444-8444-444444444444');
  rerender(551);
  await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
});

it('conceals the viewer spoiler review on later pages until explicitly revealed', async () => {
  authenticate();
  const own = {
    ...review,
    id: 'own-later',
    authorName: 'Me',
    body: 'My spoiler review on another page',
    isOwn: true,
    hasReported: false as const,
  };
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, _sort, offset) =>
      page(offset ? [own] : [review], own, offset, 11),
  );
  mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load more reviews' }),
  );
  const ownCard = await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(within(ownCard).getByText('Contains spoilers')).toBeVisible();
  expect(
    within(ownCard).getByRole('button', { name: 'Reveal review' }),
  ).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(
    within(ownCard).getByRole('button', { name: 'Reveal review' }),
  );
  expect(screen.getByText(own.body)).toBeVisible();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
  expect(screen.queryByText('THE CONVERSATION')).toBeNull();
});

it('keeps spoiler text out of the DOM through pending initial reads and account transitions', async () => {
  authenticate();
  const own = { ...review, isOwn: true };
  let deliver!: (value: ReturnType<typeof page>) => void;
  vi.mocked(communityClient.list).mockImplementation(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
      }),
  );
  const view = mount();
  expect(
    screen.getByRole('status', { name: 'Loading community reviews' }),
  ).toBeVisible();
  expect(screen.queryByText(own.body)).toBeNull();
  await act(async () => deliver(page([own], own)));
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(screen.queryByText(own.body)).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  expect(screen.getByText(own.body)).toBeVisible();
  authenticate('44444444-4444-4444-8444-444444444444');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(screen.queryByText(own.body)).toBeNull();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  await act(async () => deliver(page([own], own)));
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(screen.queryByText(own.body)).toBeNull();
});

it('recovers a community failure and displays truthful empty ratings', async () => {
  vi.mocked(communityClient.list)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(page([]));
  mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Try community again' }),
  );
  await screen.findByText('Be the first to review.');
  expect(screen.getByText('Not rated yet')).toBeInTheDocument();
});

it('uses the eligible review count independently of the pagination thread count', async () => {
  vi.mocked(communityClient.list).mockResolvedValue({
    ...page(),
    reviewCount: 1,
    threadCount: 11,
  });
  mount();
  expect(await screen.findAllByText('1 review')).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: 'Load more reviews' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('Different perspectives. A shared love of film.'),
  ).toBeNull();
});
