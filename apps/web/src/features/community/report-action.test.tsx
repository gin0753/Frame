import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { makeQueryClient } from '@/state/store';
import type { RatingDeps } from '../ratings/queries';
import { ReportAction } from './report-action';
import { communityClient, CommunityError } from './client';
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  communityClient: { report: vi.fn() },
}));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({ state: { status }, scope: deps.scope }),
}));
vi.mock('../ratings/hooks', () => ({ useJournalDeps: () => deps }));
let status: string, deps: RatingDeps, current: RatingDeps['scope'];
const targetId = '11111111-1111-4111-8111-111111111111';
beforeEach(() => {
  vi.resetAllMocks();
  status = 'authenticated';
  current = { userId: '22222222-2222-4222-8222-222222222222', generation: 1 };
  deps = {
    client: makeQueryClient(),
    scope: current,
    currentScope: () => current,
    invalidateIdentity: vi.fn(),
  };
});
it('requires sign-in and gives the report dialog safe focus, validation and recovery', async () => {
  status = 'unauthenticated';
  const view = render(
    <ReportAction
      kind="REVIEW"
      targetId={targetId}
      movieId={550}
      hasReported={false}
    />,
  );
  expect(
    screen.getByRole('link', { name: 'Sign in to report this review' }),
  ).toHaveAttribute('href', '/login?next=%2Fmovies%2F550');
  status = 'authenticated';
  view.rerender(
    <ReportAction
      kind="REVIEW"
      targetId={targetId}
      movieId={550}
      hasReported={false}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Report review' }));
  const dialog = await screen.findByRole('dialog', { name: 'Report review' });
  expect(
    within(dialog).getByRole('combobox', { name: 'Reason' }),
  ).toHaveFocus();
  const submit = within(dialog).getByRole('button', { name: 'Submit report' });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'SPOILERS' },
  });
  const details = screen.getByRole('textbox');
  fireEvent.change(details, { target: { value: 'x'.repeat(1001) } });
  expect(submit).toBeDisabled();
  fireEvent.change(details, {
    target: { value: '  Please review the unmarked ending.  ' },
  });
  vi.mocked(communityClient.report)
    .mockRejectedValueOnce(new CommunityError(500))
    .mockResolvedValueOnce({ submitted: true });
  fireEvent.click(submit);
  await screen.findByText(/Your details are kept; try again/);
  expect(details).toHaveValue('  Please review the unmarked ending.  ');
  fireEvent.click(submit);
  await screen.findByText('Report submitted');
  expect(communityClient.report).toHaveBeenLastCalledWith(
    'REVIEW',
    targetId,
    deps.scope.userId,
    { reason: 'SPOILERS', details: 'Please review the unmarked ending.' },
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Report review' })).toHaveFocus(),
  );
  expect(
    screen.getByText('Report submitted').closest('[role="status"]'),
  ).toHaveAttribute('aria-live', 'polite');
});
it('explains duplicate reports and ignores a late success after an account switch', async () => {
  const view = render(
    <ReportAction
      kind="REPLY"
      targetId={targetId}
      movieId={550}
      hasReported={false}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Report reply' }));
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'OTHER' },
  });
  vi.mocked(communityClient.report).mockRejectedValueOnce(
    new CommunityError(409),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
  await screen.findByText(/already reported this content/);
  expect(screen.getByRole('button', { name: 'Submit report' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  let finish!: (value: { submitted: true }) => void;
  vi.mocked(communityClient.report).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Report reply' }));
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'SPAM' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
  await waitFor(() => expect(finish).toBeDefined());
  current = { userId: '33333333-3333-4333-8333-333333333333', generation: 2 };
  deps = { ...deps, scope: current };
  view.rerender(
    <ReportAction
      key="new-account"
      kind="REPLY"
      targetId={targetId}
      movieId={550}
      hasReported={false}
    />,
  );
  await act(async () => finish({ submitted: true }));
  expect(screen.queryByText('Report submitted')).toBeNull();
  expect(deps.invalidateIdentity).not.toHaveBeenCalled();
});
