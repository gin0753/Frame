'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { changePasswordRequestSchema } from '@frame/contracts';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/provider';
import { AuthError } from '@/features/auth/client';
import { accountError } from './feedback';
import styles from './forms.module.css';

export function PasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { changePassword } = useAuth();
  const router = useRouter();
  const [values, setValues] = useState({ current: '', next: '', confirm: '' }),
    [visible, setVisible] = useState<Record<string, boolean>>({}),
    [error, setError] = useState(''),
    [invalid, setInvalid] = useState<'current' | 'next' | 'confirm' | null>(
      null,
    ),
    [busy, setBusy] = useState(false);
  const pending = useRef(false),
    heading = useRef<HTMLHeadingElement>(null),
    feedback = useRef<HTMLParagraphElement>(null);
  function changeOpen(next: boolean) {
    if (pending.current) return;
    setValues({ current: '', next: '', confirm: '' });
    setVisible({});
    setError('');
    setInvalid(null);
    onOpenChange(next);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const input = changePasswordRequestSchema.safeParse({
      currentPassword: values.current,
      newPassword: values.next,
    });
    const message = !input.success
      ? 'Enter your current password and a new password of 12–128 characters.'
      : values.next !== values.confirm
        ? 'The new passwords do not match.'
        : '';
    if (message || !input.success) {
      setError(message);
      setInvalid(
        !input.success
          ? input.error.issues[0]?.path[0] === 'currentPassword'
            ? 'current'
            : 'next'
          : 'confirm',
      );
      requestAnimationFrame(() => feedback.current?.focus());
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    setInvalid(null);
    try {
      await changePassword(input.data);
      setValues({ current: '', next: '', confirm: '' });
      setVisible({});
      onOpenChange(false);
      router.replace('/login');
    } catch (failure) {
      setError(accountError(failure));
      setInvalid(
        failure instanceof AuthError
          ? failure.code === 'INVALID_CURRENT_PASSWORD'
            ? 'current'
            : failure.code === 'PASSWORD_UNCHANGED'
              ? 'next'
              : null
          : null,
      );
      requestAnimationFrame(() => feedback.current?.focus());
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <Button variant="secondary" className={styles.secondary}>
          Change password
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.dialog}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            heading.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <Dialog.Title
            ref={heading}
            tabIndex={-1}
            className={styles.dialogTitle}
          >
            Change password
          </Dialog.Title>
          <Dialog.Description className={styles.dialogDescription}>
            You’ll be signed out on every device. Sign in again with your new
            password.
          </Dialog.Description>
          <Dialog.Close asChild>
            <Button
              size="context"
              variant="ghost"
              className={styles.close}
              aria-label="Close password dialog"
              disabled={busy}
            >
              <X size={20} aria-hidden="true" />
            </Button>
          </Dialog.Close>
          <form
            className={styles.passwordForm}
            noValidate
            onSubmit={submit}
            aria-busy={busy}
          >
            {(['current', 'next', 'confirm'] as const).map((key) => {
              const label =
                key === 'current'
                  ? 'Current password'
                  : key === 'next'
                    ? 'New password'
                    : 'Confirm new password';
              return (
                <div className={styles.field} key={key}>
                  <label htmlFor={`password-${key}`}>{label}</label>
                  <div className={styles.passwordInput}>
                    <input
                      id={`password-${key}`}
                      name={`password-${key}`}
                      type={visible[key] ? 'text' : 'password'}
                      autoComplete={
                        key === 'current' ? 'current-password' : 'new-password'
                      }
                      spellCheck={false}
                      autoCapitalize="none"
                      value={values[key]}
                      readOnly={busy}
                      aria-invalid={invalid === key}
                      aria-describedby={`password-help${error ? ' password-error' : ''}`}
                      onChange={(event) => {
                        setValues({ ...values, [key]: event.target.value });
                        setError('');
                        setInvalid(null);
                      }}
                    />
                    <Button
                      size="context"
                      variant="ghost"
                      type="button"
                      aria-label={`${visible[key] ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                      aria-pressed={Boolean(visible[key])}
                      disabled={busy}
                      onClick={() =>
                        setVisible({ ...visible, [key]: !visible[key] })
                      }
                    >
                      {visible[key] ? (
                        <EyeOff size={17} aria-hidden="true" />
                      ) : (
                        <Eye size={17} aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
            <p id="password-help" className={styles.helper}>
              New password: 12–128 characters. Spaces are preserved.
            </p>
            <div className={styles.feedbackRegion}>
              <p
                className={styles.feedbackSizer}
                aria-hidden="true"
                data-reserve="We couldn’t reach your account. Your entries are still here. Please try again."
              />
              <p
                ref={feedback}
                tabIndex={-1}
                role={error ? 'alert' : undefined}
                className={styles.error}
                id="password-error"
              >
                {error}
              </p>
            </div>
            <div className={styles.formActions}>
              <Button
                aria-busy={busy}
                type="submit"
                disabled={busy}
                loadingLabel={'Updating password…'}
              >
                {'Update password & sign out'}
              </Button>
              <Button
                type="button"
                variant="tertiary"
                disabled={busy}
                onClick={() => changeOpen(false)}
              >
                Cancel
              </Button>
            </div>
            <span role="status" className="sr-only">
              {busy ? 'Updating your password. Please wait.' : ''}
            </span>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
