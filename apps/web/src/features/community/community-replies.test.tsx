import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  deps,
  review,
  page,
  mount,
  authenticate,
} from './community-test-support';
import { communityClient } from './client';
import { journalClient } from '../ratings/client';

it('loads replies lazily and applies global and individual spoilers to later reply pages', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, replyCount: 11 }]),
  );
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Reply author',
    isOwn: false,
    hasReported: false as const,
    body: 'Hidden reply ending',
    spoiler: true,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  const later = {
    ...reply,
    id: '55555555-5555-4555-8555-555555555555',
    body: 'Later page spoiler',
  };
  vi.mocked(communityClient.replies).mockImplementation(
    async (_id, offset) => ({
      items: offset ? [later] : [reply],
      total: 11,
      offset,
      limit: 10,
    }),
  );
  mount();
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(communityClient.replies).not.toHaveBeenCalled();
  const disclosure = screen.getByRole('button', { name: '11 replies' });
  expect(disclosure.querySelector('.lucide-chevron-down')).not.toBeNull();
  fireEvent.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  expect(disclosure.querySelector('.lucide-chevron-up')).not.toBeNull();
  await screen.findByRole('article', { name: 'Reply by Reply author' });
  expect(screen.queryByText(reply.body)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reveal reply' }));
  expect(screen.getByText(reply.body)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  fireEvent.click(screen.getByRole('button', { name: 'Load more replies' }));
  expect(await screen.findByText(later.body)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  expect(screen.queryByText(reply.body)).toBeNull();
  expect(screen.queryByText(later.body)).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Reveal reply' })[1]);
  expect(screen.getByText(later.body)).toBeVisible();
  fireEvent.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(disclosure.querySelector('.lucide-chevron-down')).not.toBeNull();
});

it('keeps a failed inline reply draft, validates it, and reuses safe deletion and discard confirmations', async () => {
  authenticate();
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Public reader',
    isOwn: true,
    hasReported: false as const,
    body: 'Own reply',
    spoiler: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, replyCount: 1 }]),
  );
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: '1 reply' }));
  await screen.findByText(reply.body);
  fireEvent.click(screen.getByRole('button', { name: 'Write a reply' }));
  expect(screen.getByRole('button', { name: 'Publish reply' })).toBeDisabled();
  fireEvent.submit(
    screen.getByRole('textbox', { name: 'Your reply' }).closest('form')!,
  );
  expect(
    await screen.findByText('Write 1–1,000 characters after trimming.'),
  ).toBeVisible();
  const input = screen.getByLabelText('Your reply');
  fireEvent.change(input, {
    target: { value: 'Draft stays private until published' },
  });
  vi.mocked(communityClient.saveReply).mockRejectedValueOnce(
    new Error('offline'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish reply' }));
  await screen.findByText(
    'Your reply could not be confirmed. Your draft is kept; try again.',
  );
  expect(input).toHaveValue('Draft stays private until published');
  expect(screen.getByRole('button', { name: 'Latest' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  const discard = await screen.findByRole('alertdialog', {
    name: 'Discard changes?',
  });
  expect(
    within(discard).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  fireEvent.click(
    within(discard).getByRole('button', { name: 'Discard changes' }),
  );
  await waitFor(() => expect(screen.queryByLabelText('Your reply')).toBeNull());
  vi.mocked(communityClient.removeReply).mockResolvedValue({
    reply: null,
    reviewId: review.id,
    replyCount: 0,
    threadDeleted: false,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Delete reply' }));
  const deletion = await screen.findByRole('alertdialog', {
    name: 'Delete reply?',
  });
  expect(
    within(deletion).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  fireEvent.click(
    within(deletion).getByRole('button', { name: 'Delete reply' }),
  );
  await screen.findByText('Reply deleted.');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Reply' })).toHaveFocus(),
  );
  expect(communityClient.removeReply).toHaveBeenCalledWith(
    reply.id,
    deps.scope.userId,
  );
  expect(journalClient.movie).not.toHaveBeenCalled();
});

it('opens Reply directly and protects only changed drafts when sorting', async () => {
  authenticate();
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const input = await screen.findByRole('textbox', { name: 'Your reply' });
  expect(input).toHaveAttribute('placeholder', 'Write a public reply…');
  expect(input).toHaveFocus();
  expect(screen.queryByText(/Your private Journal stays separate/)).toBeNull();
  expect(screen.queryByText('No replies yet.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const draft = await screen.findByRole('textbox', { name: 'Your reply' });
  fireEvent.change(draft, { target: { value: 'Unsaved public reply' } });
  fireEvent.click(screen.getByRole('button', { name: 'Top' }));
  const confirmation = await screen.findByRole('alertdialog', {
    name: 'Discard changes?',
  });
  expect(
    within(confirmation).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  fireEvent.click(
    within(confirmation).getByRole('button', { name: 'Keep editing' }),
  );
  await waitFor(() => expect(draft).toHaveFocus());
  expect(draft).toHaveValue('Unsaved public reply');
  expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Top' }));
  fireEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Discard changes',
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Top' })).toHaveAttribute(
      'aria-pressed',
      'true',
    ),
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
  await screen.findByRole('textbox');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Contains spoilers' }));
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  expect(
    await screen.findByRole('alertdialog', { name: 'Discard changes?' }),
  ).toBeVisible();
});

it('disables invalid publication and announces success through the expiring shared notice', async () => {
  authenticate();
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const input = await screen.findByRole('textbox', { name: 'Your reply' });
  const publish = screen.getByRole('button', { name: 'Publish reply' });
  for (const body of ['', ' \n\t ', 'x'.repeat(1001)]) {
    fireEvent.change(input, { target: { value: body } });
    expect(publish).toBeDisabled();
    fireEvent.click(publish);
  }
  expect(communityClient.saveReply).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: ` ${'x'.repeat(1000)} ` } });
  expect(publish).toBeEnabled();
  fireEvent.change(input, { target: { value: ' A public reply ' } });
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Public reader',
    isOwn: true,
    hasReported: false as const,
    body: 'A public reply',
    spoiler: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  vi.mocked(communityClient.saveReply).mockResolvedValue({
    reply,
    reviewId: review.id,
    replyCount: 1,
    threadDeleted: false,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  vi.useFakeTimers();
  try {
    await act(async () => {
      fireEvent.click(publish);
      await vi.advanceTimersByTimeAsync(50);
    });
    const notice = screen
      .getByText('Reply published.')
      .closest('[role="status"]');
    expect(notice).toHaveAttribute('aria-live', 'polite');
    expect(notice).toHaveAttribute('aria-atomic', 'true');
    expect(notice?.closest('aside')).not.toBeNull();
    expect(communityClient.saveReply).toHaveBeenCalledWith(
      review.id,
      deps.scope.userId,
      { body: 'A public reply', spoiler: false },
      undefined,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.queryByText('Reply published.')).toBeNull();
    expect(screen.getByText('A public reply')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('blocks sorting during submission and restores failed drafts with usable controls', async () => {
  authenticate();
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  let fail!: (error: Error) => void;
  vi.mocked(communityClient.saveReply).mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const input = await screen.findByRole('textbox', { name: 'Your reply' });
  fireEvent.change(input, {
    target: { value: 'Keep this draft after a failure' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Publish reply' }));
  await waitFor(() =>
    expect(communityClient.saveReply).toHaveBeenCalledTimes(1),
  );
  expect(screen.getByRole('button', { name: 'Top' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Latest' })).toBeDisabled();
  await act(async () => fail(new Error('offline')));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your draft is kept',
  );
  expect(input).toHaveValue('Keep this draft after a failure');
  expect(screen.getByRole('button', { name: 'Latest' })).toBeEnabled();
});

it('hides edited reply actions and restores editing focus after cancellation and save', async () => {
  authenticate();
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Public reader',
    isOwn: true,
    hasReported: false as const,
    body: 'Original reply',
    spoiler: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, replyCount: 1 }]),
  );
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: '1 reply' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit reply' }));
  expect(screen.queryByRole('button', { name: 'Edit reply' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete reply' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit reply' })).toHaveFocus(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit reply' }));
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Updated reply' },
  });
  vi.mocked(communityClient.saveReply).mockResolvedValue({
    reply: { ...reply, body: 'Updated reply' },
    reviewId: review.id,
    replyCount: 1,
    threadDeleted: false,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [{ ...reply, body: 'Updated reply' }],
    total: 1,
    offset: 0,
    limit: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save reply' }));
  await screen.findByText('Reply saved.');
  expect(await screen.findByText('Updated reply')).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit reply' })).toHaveFocus(),
  );
});

it('shows an anonymous deleted parent without a rating or like action while allowing own reply deletion', async () => {
  authenticate();
  const deleted = {
    ...review,
    state: 'DELETED' as const,
    rating: null,
    body: null,
    authorName: null,
    isOwn: false as const,
    hasReported: false as const,
    isLiked: false as const,
    spoiler: false as const,
    likeCount: 0 as const,
    replyCount: 1,
  };
  vi.mocked(communityClient.list).mockResolvedValue({
    ...page([]),
    items: [deleted],
    threadCount: 1,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        reviewId: review.id,
        authorName: 'Public reader',
        isOwn: true,
        hasReported: false as const,
        body: 'Surviving reply',
        spoiler: false,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
      },
    ],
    total: 1,
    offset: 0,
    limit: 10,
  });
  mount();
  const card = await screen.findByRole('article', {
    name: 'Deleted review discussion',
  });
  expect(
    within(card).queryByRole('button', { name: /Like review/ }),
  ).toBeNull();
  expect(within(card).queryByLabelText('8 out of 10')).toBeNull();
  fireEvent.click(within(card).getByRole('button', { name: '1 reply' }));
  expect(
    await screen.findByText('This discussion is closed to new replies.'),
  ).toBeVisible();
  expect(
    await screen.findByRole('button', { name: 'Delete reply' }),
  ).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Edit reply' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Write a reply' })).toBeNull();
});
