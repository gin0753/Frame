import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StateProvider } from './provider';
import { makeAppStore, makeQueryClient } from './store';
import { useMotionPreference } from './motion-preference';
import { useStudyMotionDisabled } from '@/app/dev/cinema-design/use-study-motion-preference';
import { authPublished } from '@/features/auth/slice';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());
function Preferences() {
  const { disabled, toggle } = useMotionPreference();
  return <button onClick={toggle}>{disabled ? 'paused' : 'animated'}</button>;
}
function Study() {
  return (
    <output>
      {useStudyMotionDisabled() ? 'study paused' : 'study animated'}
    </output>
  );
}

it('creates independent Redux stores and Query clients for server requests and app mounts', () => {
  const firstClient = makeQueryClient(),
    secondClient = makeQueryClient();
  const first = makeAppStore(firstClient),
    second = makeAppStore(secondClient);
  first.dispatch(authPublished({ status: 'unauthenticated' }));
  firstClient.setQueryData(['private', 'fixture'], 'first request only');
  expect(second.getState().auth.current.status).toBe('loading');
  expect(secondClient.getQueryData(['private', 'fixture'])).toBeUndefined();
  firstClient.clear();
  secondClient.clear();
});
it('keeps the server preference safely paused without browser reads', () => {
  expect(
    renderToString(
      <StateProvider>
        <Preferences />
        <Study />
      </StateProvider>,
    ),
  ).toContain('study paused');
});
it('shares the Redux preference across consumers, persists it and handles external storage changes', async () => {
  render(
    <StateProvider>
      <Preferences />
      <Study />
    </StateProvider>,
  );
  expect(screen.getByText('study animated')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'animated' }));
  expect(screen.getByText('study paused')).toBeInTheDocument();
  expect(localStorage.getItem('frame.background-motion')).toBe('off');
  act(() => {
    localStorage.setItem('frame.background-motion', 'on');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'frame.background-motion' }),
    );
  });
  expect(screen.getByText('study animated')).toBeInTheDocument();
});
it('keeps one visit consistent when persistence fails without a module-level fallback store', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('unavailable');
  });
  render(
    <StateProvider>
      <Preferences />
      <Study />
    </StateProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'animated' }));
  expect(screen.getByText('study paused')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'paused' }));
  expect(screen.getByText('study animated')).toBeInTheDocument();
});
