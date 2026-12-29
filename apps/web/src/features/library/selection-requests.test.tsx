import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useState } from 'react';
import { AuthProvider } from '../auth/provider';
import { authClient } from '../auth/client';
import { LibraryProvider, useLibraryMemberships } from './provider';
import { libraryClient } from './client';

vi.mock('../auth/client', async (original) => ({
  ...(await original<typeof import('../auth/client')>()),
  authClient: { me: vi.fn() },
}));
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  libraryClient: { memberships: vi.fn() },
}));

function Selection() {
  const [selected, setSelected] = useState(1);
  const { items } = useLibraryMemberships([1, 2, 3]);
  return (
    <>
      <span>{items[selected - 1]?.status}</span>
      {[1, 2, 3].map((id) => (
        <button key={id} onClick={() => setSelected(id)}>
          {id}
        </button>
      ))}
    </>
  );
}

it('measures sequential selection and return using canonical membership queries', async () => {
  vi.mocked(authClient.me).mockResolvedValue({
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'a@example.com',
      displayName: 'A',
      avatarUrl: null,
      authentication: { providers: ['password'], canChangePassword: true },
    },
  });
  vi.mocked(libraryClient.memberships).mockImplementation(async (ids) =>
    ids.map((id) => ({
      tmdbMovieId: id,
      inWatchlist: false,
      isFavorite: false,
      isWatched: false,
      viewedOn: null,
    })),
  );
  render(
    <AuthProvider>
      <LibraryProvider>
        <Selection />
      </LibraryProvider>
    </AuthProvider>,
  );
  await screen.findByText('confirmed');
  for (const id of [2, 3, 1]) {
    fireEvent.click(screen.getByRole('button', { name: String(id) }));
    await waitFor(() => expect(screen.getByText('confirmed')).toBeTruthy());
  }
  expect(
    vi.mocked(libraryClient.memberships).mock.calls.map(([ids]) => ids),
  ).toEqual([[1, 2, 3]]);
});
