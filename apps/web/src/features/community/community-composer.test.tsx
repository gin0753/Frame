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
  openEditor,
  authenticate,
  type CommunityReview,
} from './community-test-support';
import { CommunitySection } from './community-section';
import { communityClient } from './client';
import { journalClient } from '../ratings/client';

it('places validation beside each field and counts the actual Unicode draft characters', async () => {
  authenticate();
  vi.mocked(communityClient.identity).mockResolvedValue({
    communityDisplayName: null,
  });
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  mount();
  await openEditor('Write a public review');
  const name = await screen.findByLabelText('Public display name');
  fireEvent.change(name, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save public name' }));
  expect(within(name.parentElement!).getByRole('alert')).toHaveTextContent(
    'Choose a public name with 1–100 characters.',
  );
  expect(name).toHaveAccessibleDescription(
    'Choose a public name with 1–100 characters.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));
  expect(
    screen.getByRole('group', { name: /Your public rating/ }),
  ).toHaveAccessibleDescription('Choose an integer rating from 1 to 10.');
  const body = screen.getByLabelText('Your public review');
  expect(body).toHaveAccessibleDescription(
    /Write 1–5,000 characters after trimming/,
  );
  fireEvent.change(body, { target: { value: 'test' } });
  expect(screen.getByText('4 / 5,000')).toBeInTheDocument();
  fireEvent.change(body, { target: { value: ' 😀 ' } });
  expect(screen.getByText('3 / 5,000')).toBeInTheDocument();
  expect(communityClient.save).not.toHaveBeenCalled();
});

it('protects a draft during discard confirmation and restores focus when editing resumes', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const keyboard = userEvent.setup();
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Keep this draft' },
  });
  await keyboard.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('alertdialog');
  expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Publish review' })).toBeNull();
  await keyboard.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Keep this draft',
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus(),
  );
  await keyboard.click(
    screen.getByRole('button', { name: 'Close public review' }),
  );
  await screen.findByRole('alertdialog');
  expect(
    screen.queryByRole('button', { name: 'Close public review' }),
  ).toBeNull();
  await keyboard.keyboard('{Escape}');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Close public review' }),
    ).toHaveFocus(),
  );
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Keep this draft',
  );
  await keyboard.keyboard('{Escape}');
  await keyboard.click(screen.getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByRole('button', { name: 'Write a public review' }),
  ).toHaveFocus();
});

it('shares rating previews and keyboard behavior while keeping public selection in the draft', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const scale = screen.getByRole('group', { name: 'Public rating out of 10' });
  const four = screen.getByRole('button', {
    name: 'Public rating 4 out of 10',
  });
  fireEvent.click(four);
  fireEvent.mouseEnter(
    screen.getByRole('button', { name: 'Public rating 8 out of 10' }),
  );
  expect(scale.querySelectorAll('[class*="selected"]')).toHaveLength(8);
  expect(four).toHaveAttribute('aria-pressed', 'true');
  fireEvent.mouseLeave(scale);
  expect(scale.querySelectorAll('[class*="selected"]')).toHaveLength(4);
  four.focus();
  const keyboard = userEvent.setup();
  await keyboard.keyboard('{ArrowRight}');
  const five = screen.getByRole('button', {
    name: 'Public rating 5 out of 10',
  });
  expect(five).toHaveFocus();
  expect(five).toHaveAttribute('aria-pressed', 'false');
  await keyboard.keyboard('{Enter}');
  expect(five).toHaveAttribute('aria-pressed', 'true');
  await keyboard.keyboard('{End}');
  expect(
    screen.getByRole('button', { name: 'Public rating 10 out of 10' }),
  ).toHaveFocus();
  await keyboard.keyboard('{Home}');
  expect(
    screen.getByRole('button', { name: 'Public rating 1 out of 10' }),
  ).toHaveFocus();
  const nine = screen.getByRole('button', {
    name: 'Public rating 9 out of 10',
  });
  fireEvent.pointerDown(nine, { pointerType: 'touch' });
  fireEvent.click(nine);
  expect(nine).toHaveAttribute('aria-pressed', 'true');
  expect(communityClient.save).not.toHaveBeenCalled();
  expect(journalClient.movie).not.toHaveBeenCalled();
});

it('sets a public identity and explicitly copies private text into an unpublished draft', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  vi.mocked(communityClient.identity).mockResolvedValue({
    communityDisplayName: null,
  });
  vi.mocked(communityClient.setIdentity).mockResolvedValue({
    communityDisplayName: 'Chosen name',
  });
  vi.mocked(journalClient.movie).mockResolvedValue({
    review: {
      tmdbMovieId: 550,
      body: 'Private reflection',
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    },
    rating: null,
  });
  mount();
  await openEditor('Write a public review');
  fireEvent.change(await screen.findByLabelText('Public display name'), {
    target: { value: 'Chosen name' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save public name' }));
  await screen.findByText('Public name saved.');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Public rating 1 out of 10' }),
    ).toHaveFocus(),
  );
  expect(journalClient.movie).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Copy private review' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Your public review')).toHaveValue(
      'Private reflection',
    ),
  );
  expect(communityClient.save).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Public rating 7 out of 10' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));
  await waitFor(() =>
    expect(communityClient.save).toHaveBeenCalledWith(
      550,
      now.userId,
      { rating: 7, body: 'Private reflection', spoiler: false },
      undefined,
    ),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('retains failed drafts and requires explicit confirmation before deleting public content', async () => {
  authenticate();
  const own = { ...review, isOwn: true };
  vi.mocked(communityClient.list).mockResolvedValue(page([own], own));
  vi.mocked(communityClient.save).mockRejectedValue(new Error('offline'));
  mount();
  await openEditor('Edit your public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Revised public reflection' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save public review' }));
  await screen.findByText(/This action could not be confirmed/);
  const keyboard = userEvent.setup();
  for (let i = 0; i < 25; i++) await keyboard.tab();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Revised public reflection',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete public review' }));
  expect(communityClient.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  await waitFor(() =>
    expect(communityClient.remove).toHaveBeenCalledWith(own.id, now.userId),
  );
});

it('retires an open composer and ignores a late save after switching accounts', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  let resolve!: (value: CommunityReview) => void;
  vi.mocked(communityClient.save).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const view = mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Old account draft' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Public rating 8 out of 10' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));
  await waitFor(() => expect(communityClient.save).toHaveBeenCalled());
  authenticate('44444444-4444-4444-8444-444444444444');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByDisplayValue('Old account draft')).toBeNull();
  await act(async () => resolve(review));
  await screen.findByRole('button', { name: 'Write a public review' });
  expect(
    within(
      screen.getByRole('region', { name: 'Community reviews' }),
    ).queryByText('Old account draft'),
  ).toBeNull();
});

it('confirms replacement explicitly and restores editing focus without publishing', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  vi.mocked(journalClient.movie).mockResolvedValue({
    rating: null,
    review: {
      tmdbMovieId: 550,
      body: 'Private text to copy',
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    },
  });
  mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const keyboard = userEvent.setup();
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Keep the original draft' },
  });
  await keyboard.click(
    screen.getByRole('button', { name: 'Copy private review' }),
  );
  const confirmation = await screen.findByRole('alertdialog', {
    name: 'Replace this draft?',
  });
  expect(
    within(confirmation).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  expect(journalClient.movie).not.toHaveBeenCalled();
  await keyboard.keyboard('{Escape}');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Copy private review' }),
    ).toHaveFocus(),
  );
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Keep the original draft',
  );
  await keyboard.click(
    screen.getByRole('button', { name: 'Copy private review' }),
  );
  await keyboard.click(screen.getByRole('button', { name: 'Replace draft' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Your public review')).toHaveValue(
      'Private text to copy',
    ),
  );
  await waitFor(() =>
    expect(screen.getByLabelText('Your public review')).toHaveFocus(),
  );
  expect(communityClient.save).not.toHaveBeenCalled();
});

it('keeps mutation errors in the composer and returns failed deletions to that context', async () => {
  authenticate();
  const own = { ...review, isOwn: true };
  vi.mocked(communityClient.list).mockResolvedValue(page([own], own));
  vi.mocked(communityClient.save).mockRejectedValue(new Error('offline'));
  vi.mocked(communityClient.remove).mockRejectedValue(new Error('offline'));
  mount();
  await openEditor('Edit your public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const keyboard = userEvent.setup();
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Retain this edited draft' },
  });
  await keyboard.click(
    screen.getByRole('button', { name: 'Save public review' }),
  );
  await screen.findByText(/This action could not be confirmed/);
  await keyboard.click(screen.getByRole('button', { name: 'Cancel' }));
  let confirmation = await screen.findByRole('alertdialog', {
    name: 'Discard changes?',
  });
  expect(
    within(confirmation).queryByText(/This action could not be confirmed/),
  ).toBeNull();
  await keyboard.keyboard('{Escape}');
  await keyboard.click(
    screen.getByRole('button', { name: 'Delete public review' }),
  );
  confirmation = await screen.findByRole('alertdialog', {
    name: 'Delete public review?',
  });
  expect(
    within(confirmation).queryByText(/This action could not be confirmed/),
  ).toBeNull();
  await keyboard.click(
    within(confirmation).getByRole('button', { name: 'Delete review' }),
  );
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(
    await screen.findByText(/This action could not be confirmed/),
  ).toBeVisible();
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Retain this edited draft',
  );
});

it('explains hidden own reviews without exposing their content or offering duplicate publication', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue({
    ...page([]),
    viewerReviewHidden: true,
  });
  mount();
  expect(
    await screen.findByRole('button', { name: 'Public review hidden' }),
  ).toBeDisabled();
  expect(
    screen.getByText(/Your public review is hidden by moderation/),
  ).toBeVisible();
  expect(screen.queryByText(review.body)).toBeNull();
});
