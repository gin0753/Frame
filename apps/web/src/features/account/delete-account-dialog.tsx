'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/provider';
import { accountError } from './feedback';
import styles from './forms.module.css';

export function DeleteAccountDialog({
  userId,
  passwordAccount,
  onOpenChange,
}: {
  userId: string;
  passwordAccount: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { deleteAccount } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  function changeOpen(next: boolean) {
    if (pending.current) return;
    setOpen(next);
    onOpenChange(next);
    if (!next) {
      setPassword('');
      setError('');
      setSent(false);
      setCode('');
    }
  }
  async function sendCode() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/me/deletion-challenge', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-Frame-Client': 'web',
          'X-Frame-User': userId,
        },
        body: '{}',
      });
      if (!response.ok) throw new Error('Email verification unavailable');
      setSent(true);
      setCode('');
    } catch {
      setError('We could not send a code. Please try again later.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await deleteAccount(
        passwordAccount
          ? { method: 'password', password }
          : { method: 'email', code },
      );
      router.replace('/');
    } catch (failure) {
      setError(
        passwordAccount
          ? accountError(failure)
          : 'We could not verify or delete your account. Please try again.',
      );
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <Button variant="destructive-ghost" className={styles.secondary}>
          Delete account
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.dialog}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancel.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <Dialog.Title className={styles.dialogTitle}>
            Delete your account?
          </Dialog.Title>
          <Dialog.Description className={styles.dialogDescription}>
            This permanently deletes your FRAME account, personal Library and
            ratings, and signs you out on every device. This cannot be undone.
          </Dialog.Description>
          <form
            className={styles.passwordForm}
            onSubmit={submit}
            aria-busy={busy}
          >
            {passwordAccount ? (
              <div className={styles.field}>
                <label htmlFor="delete-password">Current password</label>
                <input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                  required
                />
              </div>
            ) : (
              <div className={styles.field}>
                <p className={styles.helper}>
                  We will send a one-time code to your verified account email.
                  The code expires in 10 minutes.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void sendCode()}
                >
                  {sent ? 'Send another code' : 'Send verification code'}
                </Button>
                {sent && (
                  <>
                    <label htmlFor="delete-code">Email verification code</label>
                    <input
                      id="delete-code"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      disabled={busy}
                      required
                    />
                  </>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <div className={styles.formActions}>
              <Button
                ref={cancel}
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => changeOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                aria-busy={busy}
                disabled={busy || (!passwordAccount && !sent)}
                className={styles.deleteConfirm}
                loadingLabel={'Please wait…'}
              >
                {'Delete my account'}
              </Button>
            </div>
            <span role="status" className="sr-only">
              {busy ? 'Your request is in progress.' : ''}
            </span>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
