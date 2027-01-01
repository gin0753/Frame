'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import Link from 'next/link';
import { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { communityModerationTargetSchema } from '@frame/contracts';
import { StandardShell } from '@/components/layout/standard-shell';
import { ToastNotice } from '@/components/ui/deletion-notice';
import { useAuth } from '../auth/provider';
import { useJournalDeps } from '../ratings/hooks';
import { communityClient, CommunityError } from './client';
import {
  communityKeys,
  assertCommunityCurrent,
  communityCurrent,
} from './queries';
import { CommunityConfirmation } from './community-confirmation';
import { reportReasons } from './report-action';
import modal from '../reviews/review.module.css';
import s from './moderation.module.css';
type Target = ReturnType<typeof communityModerationTargetSchema.parse>;
type View = 'reports' | 'reviews' | 'replies' | 'history';
const views: Record<View, string> = {
  reports: 'Pending reports',
  reviews: 'Hidden reviews',
  replies: 'Hidden replies',
  history: 'History',
};

export function ModerationPage() {
  const { state, scope, revalidate } = useAuth();
  return (
    <StandardShell context="account">
      <main id="main" className={`${s.page} w-full flex-1`}>
        <h1 className={s.title}>Community moderation</h1>
        {state.status === 'authenticated' ? (
          <Workspace key={`${scope.userId}:${scope.generation}`} />
        ) : state.status === 'unauthenticated' ? (
          <p>
            <Link href="/login?next=%2Fcommunity%2Fmoderation">
              Sign in to continue
            </Link>
          </p>
        ) : state.status === 'unavailable' ? (
          <p role="alert">
            Your account could not be checked.{' '}
            <Button
              size="context"
              variant="link"
              className={modal.textButton}
              onClick={() => void revalidate()}
            >
              Try account again
            </Button>
          </p>
        ) : (
          <p role="status">
            <LoadingText>Checking your account…</LoadingText>
          </p>
        )}
      </main>
    </StandardShell>
  );
}
function Workspace() {
  const deps = useJournalDeps();
  const [view, setView] = useState<View>('reports'),
    [offset, setOffset] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [hiding, setHiding] = useState<{
    target: Target;
    opener: HTMLButtonElement;
  } | null>(null);
  const lock = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  const dismissNotice = useCallback(() => setNotice(''), []);
  const query = useQuery({
    queryKey: [...communityKeys.root(deps.scope), 'moderation', view, offset],
    retry: false,
    queryFn: async ({ signal }) => {
      assertCommunityCurrent(deps);
      try {
        const user = deps.scope.userId;
        const data =
          view === 'reports'
            ? {
                type: 'reports' as const,
                ...(await communityClient.moderationReports(
                  user,
                  offset,
                  signal,
                )),
              }
            : view === 'history'
              ? {
                  type: 'history' as const,
                  ...(await communityClient.moderationHistory(
                    user,
                    offset,
                    signal,
                  )),
                }
              : {
                  type: 'hidden' as const,
                  ...(await communityClient.moderationHidden(
                    user,
                    view === 'reviews' ? 'REVIEW' : 'REPLY',
                    offset,
                    signal,
                  )),
                };
        assertCommunityCurrent(deps);
        return data;
      } catch (error) {
        if (
          communityCurrent(deps) &&
          error instanceof CommunityError &&
          error.status === 401
        )
          deps.invalidateIdentity(deps.scope);
        throw error;
      }
    },
  });
  async function mutate(
    action: 'hide' | 'restore' | 'dismiss',
    target: Target,
    reportId?: string,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      assertCommunityCurrent(deps);
      if (action === 'dismiss')
        await communityClient.dismissReport(deps.scope.userId, reportId!);
      else
        await communityClient.moderate(
          deps.scope.userId,
          target.kind,
          target.id,
          action === 'hide' ? 'HIDDEN' : 'PUBLISHED',
        );
      assertCommunityCurrent(deps);
      await deps.client.invalidateQueries({
        queryKey: communityKeys.root(deps.scope),
      });
      if (communityCurrent(deps)) {
        setHiding(null);
        setNotice(
          action === 'dismiss'
            ? 'Report dismissed'
            : action === 'hide'
              ? 'Content hidden'
              : 'Content restored',
        );
        requestAnimationFrame(() =>
          heading.current?.focus({ preventScroll: true }),
        );
      }
    } catch (error) {
      if (communityCurrent(deps)) {
        setHiding(null);
        setError(
          error instanceof CommunityError && error.status === 404
            ? 'This content changed or was deleted. Refresh the queue.'
            : 'The moderation action could not be confirmed. Refresh and try again.',
        );
        if (
          error instanceof CommunityError &&
          (error.status === 401 || error.status === 403)
        ) {
          if (error.status === 401) deps.invalidateIdentity(deps.scope);
          void query.refetch();
        }
      }
    } finally {
      lock.current = false;
      if (communityCurrent(deps)) setBusy(false);
    }
  }
  const denied =
    query.error instanceof CommunityError && query.error.status === 403;
  if (denied)
    return (
      <p role="alert">Access requires a verified administrator account.</p>
    );
  const data = query.data;
  return (
    <>
      <p className={s.muted}>
        Review reports in context. Content may contain spoilers. Reports never
        hide content automatically.
      </p>
      <div className={s.toolbar} role="group" aria-label="Moderation queues">
        {(Object.keys(views) as View[]).map((value) => (
          <Button
            size="context"
            variant="secondary"
            type="button"
            className={modal.secondary}
            key={value}
            aria-pressed={view === value}
            disabled={busy}
            onClick={() => {
              setView(value);
              setOffset(0);
              setError('');
            }}
          >
            {views[value]}
          </Button>
        ))}
      </div>
      <h2 ref={heading} tabIndex={-1}>
        {views[view]}
      </h2>
      {query.isPending && (
        <p role="status">
          <LoadingText>Loading moderation queue…</LoadingText>
        </p>
      )}
      {(query.isError || error) && (
        <div role="alert">
          <p>{error || 'The moderation queue is unavailable.'}</p>
          <Button
            size="context"
            variant="secondary"
            type="button"
            className={modal.secondary}
            disabled={busy}
            onClick={() => void query.refetch()}
          >
            Refresh queue
          </Button>
        </div>
      )}
      {data && !query.isError && (
        <>
          {!data.items.length && (
            <p className={s.muted}>
              {offset
                ? 'No items on this page. Return to the previous page.'
                : 'Nothing to review here.'}
            </p>
          )}
          {data.type === 'reports' &&
            data.items.map((report) => (
              <article
                className={s.item}
                key={report.id}
                aria-label={`Report: ${reportReasons[report.reason]}`}
              >
                <h2>{reportReasons[report.reason]}</h2>
                <p className={s.muted}>
                  {new Date(report.createdAt).toLocaleString()}
                </p>
                {report.details && <p className={s.body}>{report.details}</p>}
                <TargetContent target={report.target} />
                <div className={s.actions}>
                  <Button
                    size="context"
                    variant="secondary"
                    className={modal.secondary}
                    disabled={busy}
                    onClick={() =>
                      void mutate('dismiss', report.target, report.id)
                    }
                  >
                    Dismiss report
                  </Button>
                  <Button
                    size="context"
                    variant="destructive-ghost"
                    className={`${modal.textButton} ${modal.destructiveText}`}
                    disabled={busy}
                    onClick={(event) =>
                      setHiding({
                        target: report.target,
                        opener: event.currentTarget,
                      })
                    }
                  >
                    Hide content
                  </Button>
                </div>
              </article>
            ))}
          {data.type === 'hidden' &&
            data.items.map((target) => (
              <article
                className={s.item}
                key={target.id}
                aria-label={`Hidden ${target.kind.toLowerCase()} by ${target.authorName}`}
              >
                <TargetContent target={target} />
                <div className={s.actions}>
                  <Button
                    size="context"
                    variant="secondary"
                    className={modal.primary}
                    disabled={busy}
                    onClick={() => void mutate('restore', target)}
                  >
                    Restore content
                  </Button>
                </div>
              </article>
            ))}
          {data.type === 'history' &&
            data.items.map((item) => (
              <article className={s.history} key={item.id}>
                <strong>
                  {item.action === 'DISMISS'
                    ? 'Report dismissed'
                    : item.action === 'HIDE'
                      ? 'Content hidden'
                      : 'Content restored'}
                </strong>
                <p className={s.muted}>
                  {item.kind.toLowerCase()} ·{' '}
                  {new Date(item.createdAt).toLocaleString()} ·{' '}
                  {item.administratorPresent
                    ? 'Administrator'
                    : 'Former administrator'}
                  {!item.targetId && ' · Deleted target'}
                </p>
                {item.reason && <p>{reportReasons[item.reason]}</p>}
              </article>
            ))}
          <div className={s.pagination} aria-label="Moderation pagination">
            <Button
              size="context"
              variant="secondary"
              className={modal.secondary}
              disabled={offset === 0 || busy || query.isFetching}
              onClick={() => setOffset((value) => Math.max(0, value - 10))}
            >
              Previous
            </Button>
            <span className={s.muted}>
              {data.total} {data.total === 1 ? 'item' : 'items'} · Page{' '}
              {Math.floor(offset / 10) + 1}
            </span>
            <Button
              size="context"
              variant="secondary"
              className={modal.secondary}
              disabled={offset + 10 >= data.total || busy || query.isFetching}
              onClick={() => setOffset((value) => value + 10)}
            >
              Next
            </Button>
          </div>
        </>
      )}
      {hiding && (
        <CommunityConfirmation
          kind="hide"
          cancelLabel="Cancel"
          busy={busy}
          cancel={() => setHiding(null)}
          accept={() => void mutate('hide', hiding.target)}
          restoreFocus={() =>
            (hiding.opener.isConnected
              ? hiding.opener
              : heading.current
            )?.focus({ preventScroll: true })
          }
        />
      )}
      {notice && (
        <ToastNotice
          key={notice}
          title={notice}
          duration={3000}
          onDismiss={dismissNotice}
        />
      )}
    </>
  );
}
function TargetContent({ target }: { target: Target }) {
  return (
    <div>
      <p className={s.muted}>
        {target.kind === 'REVIEW' ? 'Review' : 'Reply'} by {target.authorName} ·{' '}
        {target.state.toLowerCase()} ·{' '}
        <Link href={`/movies/${target.movieId}`}>Movie {target.movieId}</Link>
        {target.rating !== null && ` · ${target.rating} / 10`}
      </p>
      {target.kind === 'REPLY' && target.parentState !== 'PUBLISHED' && (
        <p className={s.muted}>
          Parent review is {target.parentState.toLowerCase()}. Restoring this
          reply does not restore its parent.
        </p>
      )}
      <p className={s.body}>{target.body}</p>
      {target.spoiler && (
        <p className={s.muted}>Marked as containing spoilers</p>
      )}
    </div>
  );
}
