import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, vi } from 'vitest';
import { makeQueryClient } from '@/state/store';
import type { RatingDeps } from '../ratings/queries';
import {
  communityClient,
  type PublishedCommunityReview as CommunityReview,
} from './client';
import { CommunitySection } from './community-section';

vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  communityClient: {
    list: vi.fn(),
    identity: vi.fn(),
    setIdentity: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
    like: vi.fn(),
    replies: vi.fn(),
    saveReply: vi.fn(),
    removeReply: vi.fn(),
    report: vi.fn(),
  },
}));
vi.mock('../ratings/client', () => {
  const journal = { movie: vi.fn() };
  return { journalClient: journal, ratingsClient: journal };
});
vi.mock('../ratings/hooks', () => ({ useJournalDeps: () => deps }));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({ state, scope: now, revalidate: vi.fn() }),
}));
let deps: RatingDeps;
let now: { userId: string | null; generation: number };
let state: { status: string };
const props = {
  movieId: 550,
  title: 'A film',
  tmdbAverage: 8.4,
  tmdbCount: 15,
};
const review: CommunityReview = {
  id: '11111111-1111-4111-8111-111111111111',
  authorName: 'Public reader',
  rating: 8,
  body: 'Secret ending <script>plain text</script>',
  spoiler: true,
  isOwn: false,
  hasReported: false as const,
  likeCount: 0,
  state: 'PUBLISHED',
  isLiked: false,
  replyCount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const page = (
  items: CommunityReview[] = [review],
  viewerReview: CommunityReview | null = null,
  offset = 0,
  count = items.length,
) => ({
  items,
  viewerReview,
  offset,
  limit: 10,
  reviewCount: count,
  threadCount: count,
  average: count ? 8 : null,
});
function mount() {
  return render(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
}
async function openEditor(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
function authenticate(id = '22222222-2222-4222-8222-222222222222') {
  now = { userId: id, generation: now.generation + 1 };
  deps = { ...deps, scope: { userId: id, generation: now.generation } };
  state = { status: 'authenticated' };
}
beforeEach(() => {
  vi.resetAllMocks();
  now = { userId: null, generation: 0 };
  state = { status: 'unauthenticated' };
  deps = {
    client: makeQueryClient(),
    scope: { userId: '', generation: 0 },
    currentScope: () => now,
    invalidateIdentity: vi.fn(),
  };
  vi.mocked(communityClient.list).mockResolvedValue(page());
  vi.mocked(communityClient.identity).mockResolvedValue({
    communityDisplayName: 'Public reader',
  });
  vi.mocked(communityClient.save).mockResolvedValue(review);
  vi.mocked(communityClient.remove).mockResolvedValue({ deleted: true });
});

export { deps, now, props, review, page, mount, openEditor, authenticate };
export type { CommunityReview };
