import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { EmailExperience } from './email-experience';
import { emailClient } from './email-client';
import { AuthError } from './client';
vi.mock('./auth-ambient', () => ({ AuthAmbient: () => null }));
vi.mock('./provider', () => ({
  useAuth: () => ({
    confirmEmailAction: (
      purpose: 'verify' | 'reset',
      token: string,
      password: string,
    ) => emailClient.consume(purpose, token, password),
  }),
}));
vi.mock('./email-client', () => ({
  emailClient: { available: vi.fn(), send: vi.fn(), consume: vi.fn() },
}));
beforeEach(() => {
  vi.resetAllMocks();
  history.replaceState(null, '', '/forgot-password');
  vi.mocked(emailClient.available).mockResolvedValue(true);
  vi.mocked(emailClient.send).mockResolvedValue({ status: 'accepted' });
});
it.each(['forgot', 'check', 'verify', 'reset'] as const)(
  'uses the shared full-screen authentication composition in %s mode',
  async (mode) => {
    render(<EmailExperience mode={mode} />);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'full');
    expect(screen.getByRole('link', { name: 'FRAME home' })).toHaveAttribute(
      'href',
      '/#top',
    );
    expect(
      screen.getByRole('link', { name: /Back to sign in/ }),
    ).toHaveAttribute('href', '/login');
    expect(screen.getByText('CURATED FOR THE CURIOUS')).toBeInTheDocument();
  },
);
it('disabled delivery honestly explains that no email was sent and preserves sign-in navigation', async () => {
  vi.mocked(emailClient.available).mockResolvedValue(false);
  render(<EmailExperience mode="forgot" />);
  await screen.findByText(/No email has been sent/);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(emailClient.send).not.toHaveBeenCalled();
});
it('temporary availability failure offers a keyboard-accessible retry rather than claiming disabled delivery', async () => {
  vi.mocked(emailClient.available)
    .mockRejectedValueOnce(new AuthError('unavailable'))
    .mockResolvedValueOnce(true);
  render(<EmailExperience mode="forgot" />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'couldn’t check email availability',
  );
  expect(screen.queryByText(/aren’t enabled here/)).not.toBeInTheDocument();
  await userEvent.tab();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByLabelText('Email address');
  expect(screen.getByLabelText('Email address')).toHaveFocus();
  expect(emailClient.available).toHaveBeenCalledTimes(2);
  expect(emailClient.send).not.toHaveBeenCalled();
});
it('validates email accessibly and focuses the recoverable field', async () => {
  render(<EmailExperience mode="forgot" />);
  await screen.findByRole('button', { name: /Send recovery/ });
  await userEvent.click(screen.getByRole('button', { name: /Send recovery/ }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
  expect(screen.getByLabelText('Email address')).toHaveFocus();
});
it('requests recovery with generic eligibility feedback and prevents duplicate submission', async () => {
  let finish!: () => void;
  vi.mocked(emailClient.send).mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve({ status: 'accepted' });
    }),
  );
  render(<EmailExperience mode="forgot" />);
  await screen.findByRole('textbox');
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'reader@example.test',
  );
  await userEvent.dblClick(
    screen.getByRole('button', { name: /Send recovery/ }),
  );
  expect(emailClient.send).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await screen.findByRole('status');
  expect(screen.getByRole('status')).toHaveTextContent(
    'eligible password account',
  );
});
it('captures a fragment privately, waits for explicit confirmation, and supports visible passwords', async () => {
  history.replaceState(null, '', '/verify-email#token=' + 'a'.repeat(43));
  render(<EmailExperience mode="verify" />);
  await screen.findByLabelText('New password');
  expect(location.hash).toBe('');
  expect(emailClient.consume).not.toHaveBeenCalled();
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(
    screen.getAllByRole('button', { name: 'Show passwords' })[0],
  );
  expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
  await userEvent.click(screen.getByRole('button', { name: /Verify & set/ }));
  await screen.findByRole('status');
  expect(emailClient.consume).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('existing sessions');
});
it('invalid or absent tokens offer a new link without calling the action', async () => {
  render(<EmailExperience mode="reset" />);
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('missing or invalid');
  expect(emailClient.consume).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: /Request a new link/ }),
  ).toHaveAttribute('href', '/forgot-password');
});
it('expired and used tokens retain clear recovery navigation', async () => {
  history.replaceState(null, '', '/reset-password#token=' + 'a'.repeat(43));
  vi.mocked(emailClient.consume).mockRejectedValue(new AuthError('validation'));
  render(<EmailExperience mode="reset" />);
  await screen.findByLabelText('New password');
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Save new password/ }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'invalid, expired or already used',
  );
});
it('resend failure does not claim that email was delivered', async () => {
  vi.mocked(emailClient.send).mockRejectedValue(new AuthError('unavailable'));
  render(<EmailExperience mode="check" />);
  await screen.findByLabelText('Email address');
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'reader@example.test',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Resend verification/ }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'couldn’t confirm',
  );
  expect(screen.queryByText('Check your inbox.')).not.toBeInTheDocument();
});
