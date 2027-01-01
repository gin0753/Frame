'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, Pencil } from 'lucide-react';
import { displayNameSchema } from '@frame/contracts';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/identity/avatar';
import { useAuth } from '@/features/auth/provider';
import { accountError } from './feedback';
import styles from './account.module.css';
import forms from './forms.module.css';

export function DisplayNameEditor({
  name,
  avatarUrl = null,
}: {
  name: string;
  avatarUrl?: string | null;
}) {
  const { updateProfile } = useAuth();
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(name),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null),
    edit = useRef<HTMLButtonElement>(null),
    pending = useRef(false),
    alive = useRef(true),
    restore = useRef(false),
    replay = useRef(false);
  const [destination, setDestination] = useState<HTMLElement | null>(null);
  const parsed = displayNameSchema.safeParse(draft);
  const dirty = editing && draft !== name;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (editing) input.current?.focus();
    else if (restore.current) {
      restore.current = false;
      edit.current?.focus();
    }
  }, [editing]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const navigate = (event: MouseEvent) => {
      if (
        replay.current ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      )
        return;
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(
              'a[href], [data-account-action="logout"]',
            )
          : null;
      if (!target) return;
      if (
        target instanceof HTMLAnchorElement &&
        (target.target === '_blank' ||
          (new URL(target.href).pathname === location.pathname &&
            new URL(target.href).search === location.search))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) setDestination(target);
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', navigate, true);
    };
  }, [dirty, busy]);
  function cancel() {
    restore.current = true;
    setEditing(false);
    setDraft(name);
    setError('');
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (!parsed.success) {
      setError('Enter a name between 1 and 100 characters.');
      input.current?.focus();
      return;
    }
    if (parsed.data === name) {
      cancel();
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await updateProfile({ displayName: parsed.data });
      if (alive.current) {
        restore.current = true;
        setEditing(false);
        setMessage('Your display name has been updated.');
      }
    } catch (failure) {
      if (alive.current) {
        setError(accountError(failure));
        input.current?.focus();
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className={styles.nameSection} aria-label="Private identity">
      <h2>Private identity</h2>
      <p className={styles.communityGuidance}>
        Only visible to you. Independent of your public community name.
      </p>
      <div className={styles.nameField} data-editing={editing}>
        {editing ? (
          <form onSubmit={save} noValidate aria-busy={busy}>
            <div className={forms.field}>
              <label htmlFor="display-name">Private display name</label>
              <input
                ref={input}
                id="display-name"
                autoComplete="nickname"
                value={draft}
                readOnly={busy}
                aria-invalid={Boolean(error) && !parsed.success}
                aria-describedby="name-help name-feedback"
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError('');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !busy) {
                    event.preventDefault();
                    cancel();
                  }
                }}
              />
            </div>
            <div className={forms.fieldFoot}>
              <p id="name-help">Your private account name.</p>
              <span>{Array.from(draft.trim()).length} / 100</span>
            </div>
            <div className={forms.formActions}>
              <Button
                aria-busy={busy}
                type="submit"
                disabled={busy}
                loadingLabel={'Saving…'}
              >
                {'Save changes'}
              </Button>
              <Button
                type="button"
                variant="tertiary"
                disabled={busy}
                onClick={cancel}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className={styles.confirmedName}>
            <span className={styles.label}>Private display name</span>
            <div className={styles.namePreview}>
              <Avatar name={name} avatarUrl={avatarUrl} small />
              <p>{name}</p>
            </div>
            <Button
              size="context"
              variant="link"
              ref={edit}
              className={styles.textAction}
              onClick={() => {
                setDraft(name);
                setMessage('');
                setError('');
                setEditing(true);
              }}
            >
              Edit <Pencil size={14} aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
      <div
        id="name-feedback"
        className={`${styles.nameFeedback} ${forms.feedbackRegion}`}
      >
        {editing && (
          <p
            className={forms.feedbackSizer}
            aria-hidden="true"
            data-reserve="We couldn’t reach your account. Your entries are still here. Please try again."
          />
        )}
        {error ? (
          <p role="alert" className={forms.error}>
            {error}
          </p>
        ) : (
          <p role="status" className={forms.success}>
            {message && (
              <>
                <Check size={15} aria-hidden="true" />
                {message}
              </>
            )}
          </p>
        )}
      </div>
      <Dialog.Root
        open={destination !== null}
        onOpenChange={(open) => {
          if (!open) setDestination(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={forms.overlay} />
          <Dialog.Content
            className={forms.dialog}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              input.current?.focus();
            }}
          >
            <Dialog.Title className={forms.dialogTitle}>
              Leave without saving?
            </Dialog.Title>
            <Dialog.Description className={forms.dialogDescription}>
              Your display-name draft will be discarded.
            </Dialog.Description>
            <div className={forms.formActions}>
              <Button variant="secondary" onClick={() => setDestination(null)}>
                Keep editing
              </Button>
              <Button
                className={forms.deleteConfirm}
                onClick={() => {
                  const next = destination;
                  setDestination(null);
                  setEditing(false);
                  replay.current = true;
                  next?.click();
                  replay.current = false;
                }}
              >
                Discard changes
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
