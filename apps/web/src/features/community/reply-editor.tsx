'use client';
import { Button } from '@/components/ui/button';

import { useId, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { communityReplyInputSchema } from '@frame/contracts';
import type { CommunityReply } from './client';
import { CommunityConfirmation } from './community-confirmation';
import modal from '../reviews/review.module.css';
import s from './community.module.css';

export type ReplyEditorHandle = {
  isDirty: () => boolean;
  isBusy: () => boolean;
  discard: () => void;
  focus: () => void;
};

export function ReplyEditor({
  reply,
  save,
  cancel,
  ref,
  submissionChange,
}: {
  reply?: CommunityReply;
  save: (input: { body: string; spoiler: boolean }) => Promise<void>;
  cancel: () => void;
  ref?: Ref<ReplyEditorHandle>;
  submissionChange: (busy: boolean) => void;
}) {
  const id = useId(),
    input = useRef<HTMLTextAreaElement>(null),
    cancelButton = useRef<HTMLButtonElement>(null),
    lock = useRef(false);
  const [body, setBody] = useState(reply?.body ?? ''),
    [spoiler, setSpoiler] = useState(reply?.spoiler ?? false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [discard, setDiscard] = useState(false);
  const length = Array.from(body).length;
  const parsed = communityReplyInputSchema.safeParse({ body, spoiler });
  const dirty =
    body !== (reply?.body ?? '') || spoiler !== (reply?.spoiler ?? false);
  useImperativeHandle(ref, () => ({
    isDirty: () => dirty,
    isBusy: () => lock.current,
    discard: cancel,
    focus: () => input.current?.focus({ preventScroll: true }),
  }));
  function requestCancel() {
    if (lock.current) return;
    if (dirty) setDiscard(true);
    else cancel();
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    if (!parsed.success) {
      setError('Write 1–1,000 characters after trimming.');
      input.current?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    submissionChange(true);
    setError('');
    try {
      await save(parsed.data);
    } catch {
      setError(
        'Your reply could not be confirmed. Your draft is kept; try again.',
      );
      requestAnimationFrame(() => input.current?.focus());
    } finally {
      lock.current = false;
      setBusy(false);
      submissionChange(false);
    }
  }
  return (
    <>
      <form
        className={s.replyEditor}
        onSubmit={(event) => void submit(event)}
        inert={discard}
        aria-hidden={discard || undefined}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            requestCancel();
          }
        }}
      >
        <label htmlFor={id}>{reply ? 'Edit your reply' : 'Your reply'}</label>
        <textarea
          id={id}
          ref={input}
          autoFocus
          value={body}
          disabled={busy}
          rows={2}
          placeholder="Write a public reply…"
          aria-invalid={!!error}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
          onChange={(event) => {
            setBody(event.target.value);
            setError('');
          }}
        />
        {error && (
          <p id={`${id}-error`} role="alert" className={s.fieldError}>
            {error}
          </p>
        )}
        <div className={s.draftMeta}>
          <label className={s.replySpoiler}>
            <input
              type="checkbox"
              checked={spoiler}
              disabled={busy}
              onChange={(event) => setSpoiler(event.target.checked)}
            />{' '}
            Contains spoilers
          </label>
          <p id={`${id}-help`}>{length.toLocaleString('en-US')} / 1,000</p>
        </div>
        <div className={s.replyActions}>
          <Button
            size="context"
            variant="link"
            ref={cancelButton}
            type="button"
            disabled={busy}
            className={modal.textButton}
            onClick={requestCancel}
          >
            Cancel
          </Button>
          <Button
            aria-busy={busy}
            size="context"
            variant="primary"
            type="submit"
            disabled={busy || !parsed.success}
            className={modal.primary}
            loadingLabel={'Saving…'}
          >
            {reply ? 'Save reply' : 'Publish reply'}
          </Button>
        </div>
      </form>
      {discard && (
        <CommunityConfirmation
          kind="discard"
          busy={busy}
          cancel={() => setDiscard(false)}
          accept={cancel}
          restoreFocus={() =>
            cancelButton.current?.focus({ preventScroll: true })
          }
        />
      )}
    </>
  );
}
