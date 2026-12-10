import { AuthError } from '@/features/auth/client';
export function accountError(error: unknown): string {
  if (!(error instanceof AuthError))
    return 'We couldn’t save your changes. Please try again.';
  if (error.code === 'INVALID_CURRENT_PASSWORD')
    return 'Your current password is incorrect. Please try again.';
  if (error.code === 'PASSWORD_UNCHANGED')
    return 'Choose a password different from your current password.';
  const messages = {
    'verification-pending': 'Please verify your email before signing in.',
    validation: 'Check your details and try again.',
    unauthenticated: 'Your session has ended. Please sign in again.',
    forbidden:
      'This change is not available. Refresh your account and try again.',
    'rate-limited':
      'Too many attempts. Please wait a minute before trying again.',
    unavailable:
      'We couldn’t reach your account. Your entries are still here. Please try again.',
    server: 'We couldn’t save your changes. Please try again.',
    conflict: 'Your account has changed. Please refresh and try again.',
  };
  return messages[error.kind];
}
