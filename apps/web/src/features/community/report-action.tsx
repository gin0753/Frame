'use client';
import { Button } from '@/components/ui/button';

import * as Dialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { Flag } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { communityReportInputSchema } from '@frame/contracts';
import { ToastNotice } from '@/components/ui/deletion-notice';
import { useAuth } from '../auth/provider';
import { useJournalDeps } from '../ratings/hooks';
import { communityClient, CommunityError } from './client';
import { assertCommunityCurrent, communityCurrent } from './queries';
import { markCommunityReported } from './engagement';
import modal from '../reviews/review.module.css';
import s from './moderation.module.css';

export const reportReasons = {
  SPAM: 'Spam or advertising',
  HARASSMENT: 'Harassment or abusive content',
  INAPPROPRIATE: 'Inappropriate content',
  SPOILERS: 'Unmarked spoilers',
  OTHER: 'Other',
};
export function ReportAction({
  kind,
  targetId,
  movieId,
  hasReported,
}: {
  kind: 'REVIEW' | 'REPLY';
  targetId: string;
  movieId: number;
  hasReported: boolean;
}) {
  const { state } = useAuth(),
    deps = useJournalDeps();
  const [open, setOpen] = useState(false),
    [success, setSuccess] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback(() => setSuccess(false), []);
  if (state.status === 'unauthenticated')
    return (
      <Link
        className={`${modal.textButton} ${s.reportAction}`}
        href={`/login?next=${encodeURIComponent(`/movies/${movieId}`)}`}
        aria-label={`Sign in to report this ${kind.toLowerCase()}`}
      >
        <Flag size={13} aria-hidden="true" /> Report
      </Link>
    );
  if (state.status !== 'authenticated') return null;
  return (
    <>
      <Button
        size="context"
        variant="link"
        ref={opener}
        type="button"
        className={`${modal.textButton} ${s.reportAction}`}
        onClick={() => {
          setSuccess(false);
          setOpen(true);
        }}
        aria-label={`${hasReported ? 'Reported' : 'Report'} ${kind.toLowerCase()}`}
        disabled={hasReported}
      >
        <Flag size={13} aria-hidden="true" />{' '}
        {hasReported ? 'Reported' : 'Report'}
      </Button>
      {open && (
        <ReportDialog
          kind={kind}
          restoreFocus={() => {
            const button = opener.current;
            (button?.disabled ? button.closest('article') : button)?.focus({
              preventScroll: true,
            });
          }}
          submit={async (input) => {
            assertCommunityCurrent(deps);
            try {
              await communityClient.report(
                kind,
                targetId,
                deps.scope.userId,
                input,
              );
              assertCommunityCurrent(deps);
              await markCommunityReported(deps, movieId, kind, targetId);
              assertCommunityCurrent(deps);
              setOpen(false);
              setSuccess(true);
            } catch (error) {
              if (
                communityCurrent(deps) &&
                error instanceof CommunityError &&
                error.status === 409
              )
                await markCommunityReported(deps, movieId, kind, targetId);
              if (
                communityCurrent(deps) &&
                error instanceof CommunityError &&
                error.status === 401
              )
                deps.invalidateIdentity(deps.scope);
              throw error;
            }
          }}
          close={() => setOpen(false)}
        />
      )}
      {success && (
        <ToastNotice
          title="Report submitted"
          description="Thank you. An administrator will review it."
          duration={3000}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
function ReportDialog({
  kind,
  submit,
  close,
  restoreFocus,
}: {
  kind: 'REVIEW' | 'REPLY';
  submit: (input: {
    reason: keyof typeof reportReasons;
    details?: string;
  }) => Promise<void>;
  close: () => void;
  restoreFocus: () => void;
}) {
  const id = useId(),
    reasonField = useRef<HTMLSelectElement>(null),
    lock = useRef(false);
  const [reason, setReason] = useState(''),
    [details, setDetails] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [duplicate, setDuplicate] = useState(false);
  const parsed = communityReportInputSchema.safeParse({ reason, details });
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!parsed.success || lock.current || duplicate) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await submit(parsed.data);
    } catch (error) {
      if (error instanceof CommunityError && error.status === 409) {
        setDuplicate(true);
        setError(
          'You have already reported this content. It does not need another report.',
        );
      } else if (error instanceof CommunityError && error.status === 403)
        setError(
          'Reporting requires a verified email and another user’s public content.',
        );
      else if (error instanceof CommunityError && error.status === 404)
        setError('This content is no longer available for reporting.');
      else if (error instanceof CommunityError && error.status === 429)
        setError(
          'Too many reports. Wait a minute and try again. Your details are kept.',
        );
      else
        setError(
          'Your report could not be submitted. Your details are kept; try again.',
        );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value && !lock.current) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={modal.overlay} />
        <Dialog.Content
          className={s.reportPanel}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            reasonField.current?.focus();
          }}
          onPointerDownOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            if (lock.current) event.preventDefault();
          }}
        >
          <Dialog.Title className={s.title}>
            Report {kind.toLowerCase()}
          </Dialog.Title>
          <Dialog.Description className={s.muted}>
            Help keep film discussions welcoming. Reports are reviewed; content
            is not hidden automatically.
          </Dialog.Description>
          <form onSubmit={(event) => void send(event)}>
            <label htmlFor={`${id}-reason`}>Reason</label>
            <select
              ref={reasonField}
              id={`${id}-reason`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy || duplicate}
              required
            >
              <option value="">Choose a reason</option>
              {Object.entries(reportReasons).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor={`${id}-details`}>
              Additional details <span className={s.muted}>(optional)</span>
            </label>
            <textarea
              id={`${id}-details`}
              value={details}
              rows={3}
              disabled={busy || duplicate}
              onChange={(event) => setDetails(event.target.value)}
              aria-invalid={Array.from(details.trim()).length > 1000}
              aria-describedby={`${id}-count${error ? ` ${id}-error` : ''}`}
            />
            <p className={s.muted} id={`${id}-count`}>
              {Array.from(details).length.toLocaleString('en-US')} / 1,000
            </p>
            {Array.from(details.trim()).length > 1000 && (
              <p role="alert" className={s.error}>
                Use no more than 1,000 characters after trimming.
              </p>
            )}
            {error && (
              <p id={`${id}-error`} className={s.error} role="alert">
                {error}
              </p>
            )}
            <div className={s.actions}>
              <Button
                size="context"
                variant="secondary"
                type="button"
                className={modal.secondary}
                disabled={busy}
                onClick={close}
              >
                Cancel
              </Button>
              <Button
                aria-busy={busy}
                size="context"
                variant="primary"
                type="submit"
                className={modal.primary}
                disabled={busy || !parsed.success || duplicate}
                loadingLabel={'Submitting…'}
              >
                {'Submit report'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
