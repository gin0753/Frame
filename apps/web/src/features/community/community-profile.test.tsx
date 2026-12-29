import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import {
  deps,
  now,
  props,
  review,
  page,
  authenticate,
} from './community-test-support';
import { CommunitySection } from './community-section';
import { CommunityProfile } from '../account/community-profile';
import { communityClient } from './client';
import { journalClient } from '../ratings/client';

it('edits the account community profile, updates existing reviews, and leaves private query caches intact', async () => {
  authenticate();
  let name = 'Public reader';
  vi.mocked(communityClient.list).mockImplementation(async () =>
    page([{ ...review, authorName: name }]),
  );
  vi.mocked(communityClient.setIdentity).mockImplementation(
    async (_id, next) => {
      name = next;
      return { communityDisplayName: name };
    },
  );
  const privateKey = ['private', 'journal', now.userId];
  const recommendationsKey = ['recommendations'];
  deps.client.setQueryData(privateKey, 'private data');
  deps.client.setQueryData(recommendationsKey, 'frozen recommendations');
  const view = render(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  const profile = screen.getByRole('region', { name: 'Community profile' });
  await within(profile).findByText('Public reader');
  await screen.findByRole('article', { name: 'Review by Public reader' });
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
    </QueryClientProvider>,
  );
  expect(
    screen.queryByRole('button', { name: 'Edit display name' }),
  ).toBeNull();
  fireEvent.click(within(profile).getByRole('button', { name: 'Edit' }));
  fireEvent.change(await screen.findByLabelText('Public display name'), {
    target: { value: 'New public name' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save public name' }));
  await screen.findByText('Public name saved.');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await within(profile).findByText('New public name');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByRole('article', { name: 'Review by New public name' }),
  ).toBeInTheDocument();
  expect(deps.client.getQueryState(privateKey)?.isInvalidated).toBe(false);
  expect(deps.client.getQueryState(recommendationsKey)?.isInvalidated).toBe(
    false,
  );
  expect(journalClient.movie).not.toHaveBeenCalled();
});

it('recovers community profile reads, retires identity drafts on account switching, and omits the profile in production', async () => {
  authenticate();
  vi.mocked(communityClient.identity)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ communityDisplayName: null });
  const view = render(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Set up public name' }),
  );
  fireEvent.change(await screen.findByLabelText('Public display name'), {
    target: { value: 'Old account draft' },
  });
  authenticate('44444444-4444-4444-8444-444444444444');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByDisplayValue('Old account draft')).toBeNull();
  await screen.findByText('No public name yet');
  vi.stubEnv('NODE_ENV', 'production');
  try {
    view.rerender(
      <QueryClientProvider client={deps.client}>
        <CommunityProfile />
      </QueryClientProvider>,
    );
    expect(
      screen.queryByRole('region', { name: 'Community profile' }),
    ).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
