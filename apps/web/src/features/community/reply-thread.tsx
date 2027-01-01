'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import { useCallback, useId, useRef, useState, type Ref } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { MessageCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { ToastNotice } from '@/components/ui/deletion-notice';
import { useJournalDeps } from '../ratings/hooks';
import { useAuth } from '../auth/provider';
import {
  communityClient,
  CommunityError,
  type CommunityReply,
  type CommunityReview,
} from './client';
import {
  assertCommunityCurrent,
  communityCurrent,
  communityKeys,
  communityRepliesOptions,
  communityIdentityOptions,
} from './queries';
import { updateCommunityReviews } from './engagement';
import { ReplyEditor, type ReplyEditorHandle } from './reply-editor';
import { SpoilerContent } from './spoiler-content';
import { CommunityConfirmation } from './community-confirmation';
import { ReportAction } from './report-action';
import modal from '../reviews/review.module.css';
import s from './community.module.css';

export type SpoilerDisclosure = {
  all: boolean;
  overrides: Record<string, boolean>;
};
export function ReplyThread({
  movieId,
  review,
  disclosure,
  disclose,
  editorRef,
  submissionChange,
}: {
  movieId: number;
  review: CommunityReview;
  disclosure: SpoilerDisclosure;
  disclose: (id: string, revealed: boolean) => void;
  editorRef: Ref<ReplyEditorHandle>;
  submissionChange: (busy: boolean) => void;
}) {
  const deps = useJournalDeps(),
    { state } = useAuth(),
    contentId = useId();
  const [open, setOpen] = useState(false),
    [editing, setEditing] = useState<CommunityReply | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CommunityReply | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [published, setPublished] = useState(0);
  const dismissPublished = useCallback(() => setPublished(0), []);
  const lock = useRef(false),
    toggle = useRef<HTMLButtonElement>(null),
    content = useRef<HTMLDivElement>(null),
    action = useRef<HTMLButtonElement | null>(null);
  const authenticated = state.status === 'authenticated' && !!deps.scope.userId;
  const query = useInfiniteQuery({
    ...communityRepliesOptions(deps, movieId, review.id),
    enabled: open && (authenticated || state.status === 'unauthenticated'),
  });
  const identity = useQuery({
    ...communityIdentityOptions(deps),
    enabled: open && authenticated,
  });
  const replies = [
    ...new Map(
      query.data?.pages
        .flatMap((page) => page.items)
        .map((reply) => [reply.id, reply]) ?? [],
    ).values(),
  ];
  const count = open
    ? (query.data?.pages[0]?.total ?? review.replyCount)
    : review.replyCount;
  function finishEditing(closeEmpty = true) {
    const editedId = editing && editing !== 'new' ? editing.id : null;
    setEditing(null);
    if (closeEmpty && count === 0) setOpen(false);
    requestAnimationFrame(() => {
      const editButton = editedId
        ? content.current?.querySelector<HTMLButtonElement>(
            `[data-reply-edit="${editedId}"]`,
          )
        : null;
      (editButton ?? toggle.current)?.focus({ preventScroll: true });
    });
  }
  async function changed(
    result: Awaited<ReturnType<typeof communityClient.saveReply>>,
  ) {
    assertCommunityCurrent(deps);
    updateCommunityReviews(deps, movieId, (row) =>
      row.id === review.id ? { ...row, replyCount: result.replyCount } : row,
    );
    await deps.client.invalidateQueries({
      queryKey: communityKeys.movie(deps.scope, movieId),
      refetchType: 'none',
    });
    if (result.threadDeleted) {
      await deps.client.resetQueries({
        queryKey: communityKeys.movie(deps.scope, movieId),
      });
      if (communityCurrent(deps))
        document.getElementById(`community-${movieId}`)?.focus();
    } else
      await deps.client.resetQueries({
        queryKey: communityKeys.replies(deps.scope, movieId, review.id),
      });
  }
  async function save(input: { body: string; spoiler: boolean }) {
    assertCommunityCurrent(deps);
    try {
      const result = await communityClient.saveReply(
        review.id,
        deps.scope.userId,
        input,
        editing && editing !== 'new' ? editing.id : undefined,
      );
      assertCommunityCurrent(deps);
      await changed(result);
      if (!communityCurrent(deps)) return;
      if (editing === 'new') {
        setMessage('');
        setPublished((notice) => notice + 1);
      } else setMessage('Reply saved.');
      finishEditing(false);
    } catch (error) {
      if (
        communityCurrent(deps) &&
        error instanceof CommunityError &&
        error.status === 401
      )
        deps.invalidateIdentity(deps.scope);
      throw error;
    }
  }
  async function remove() {
    if (!deleting || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      assertCommunityCurrent(deps);
      const result = await communityClient.removeReply(
        deleting.id,
        deps.scope.userId,
      );
      assertCommunityCurrent(deps);
      setDeleting(null);
      await changed(result);
      if (communityCurrent(deps)) {
        setMessage('Reply deleted.');
        requestAnimationFrame(() => {
          if (communityCurrent(deps))
            toggle.current?.focus({ preventScroll: true });
        });
      }
    } catch (error) {
      if (communityCurrent(deps)) {
        setDeleting(null);
        setMessage('Your reply could not be deleted. Please try again.');
        if (error instanceof CommunityError && error.status === 401)
          deps.invalidateIdentity(deps.scope);
      }
    } finally {
      lock.current = false;
      if (communityCurrent(deps)) setBusy(false);
    }
  }
  return (
    <div className={s.discussion}>
      <div className={s.discussionActions}>
        <Button
          size="context"
          variant="ghost"
          type="button"
          ref={toggle}
          className={s.engagementAction}
          aria-expanded={open}
          aria-controls={contentId}
          disabled={
            (!!editing && !!identity.data?.communityDisplayName) || busy
          }
          onClick={() => {
            if (count === 0 && review.state === 'PUBLISHED') {
              setOpen(true);
              if (authenticated) setEditing('new');
            } else setOpen((value) => !value);
          }}
        >
          <MessageCircle size={15} aria-hidden="true" />{' '}
          {count === 0
            ? 'Reply'
            : `${count} ${count === 1 ? 'reply' : 'replies'}`}
          {count > 0 &&
            (open ? (
              <ChevronUp size={13} aria-hidden="true" />
            ) : (
              <ChevronDown size={13} aria-hidden="true" />
            ))}
        </Button>
        {review.state === 'PUBLISHED' && !review.isOwn && (
          <ReportAction
            kind="REVIEW"
            targetId={review.id}
            movieId={movieId}
            hasReported={review.hasReported}
          />
        )}
      </div>
      <div
        ref={content}
        id={contentId}
        hidden={!open}
        className={s.replyThread}
      >
        {open && count > 0 && query.isPending && (
          <p role="status">
            <LoadingText>Loading replies…</LoadingText>
          </p>
        )}
        {query.isError && (
          <div role="alert">
            <p>Replies are temporarily unavailable.</p>
            <Button
              size="context"
              variant="link"
              className={modal.textButton}
              onClick={() => void query.refetch()}
            >
              Try replies again
            </Button>
          </div>
        )}
        {replies.map((reply) => (
          <article
            key={reply.id}
            className={s.reply}
            tabIndex={-1}
            aria-label={`Reply by ${reply.authorName}`}
          >
            <div className={s.replyHeading}>
              <strong>{reply.authorName}</strong>
              <time dateTime={reply.createdAt}>
                {new Date(reply.createdAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}
              </time>
              {reply.isOwn && <span>Your reply</span>}
            </div>
            {editing && editing !== 'new' && editing.id === reply.id ? (
              <ReplyEditor
                ref={editorRef}
                reply={reply}
                save={save}
                cancel={finishEditing}
                submissionChange={submissionChange}
              />
            ) : (
              <SpoilerContent
                kind="reply"
                body={reply.body}
                spoiler={reply.spoiler}
                revealed={disclosure.overrides[reply.id] ?? disclosure.all}
                disclose={(value) => disclose(reply.id, value)}
              />
            )}
            {!reply.isOwn && review.state === 'PUBLISHED' && (
              <div className={s.replyActions}>
                <ReportAction
                  kind="REPLY"
                  targetId={reply.id}
                  movieId={movieId}
                  hasReported={reply.hasReported}
                />
              </div>
            )}
            {reply.isOwn &&
              !(editing && editing !== 'new' && editing.id === reply.id) && (
                <div className={s.replyActions}>
                  {review.state === 'PUBLISHED' && (
                    <Button
                      size="context"
                      variant="link"
                      className={modal.textButton}
                      disabled={!!editing || busy}
                      data-reply-edit={reply.id}
                      onClick={() => {
                        setEditing(reply);
                        setMessage('');
                      }}
                    >
                      Edit reply
                    </Button>
                  )}
                  <Button
                    size="context"
                    variant="destructive-ghost"
                    className={`${modal.textButton} ${modal.destructiveText}`}
                    disabled={!!editing || busy}
                    onClick={(event) => {
                      action.current = event.currentTarget;
                      setDeleting(reply);
                    }}
                  >
                    Delete reply
                  </Button>
                </div>
              )}
          </article>
        ))}
        {query.hasNextPage && (
          <Button
            size="context"
            variant="secondary"
            className={modal.secondary}
            disabled={query.isFetching}
            aria-busy={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
            loadingLabel={'Loading replies…'}
          >
            {'Load more replies'}
          </Button>
        )}
        {review.state === 'DELETED' ? (
          <p className={s.replyGuidance}>
            This discussion is closed to new replies.
          </p>
        ) : authenticated ? (
          identity.isPending ? (
            <p role="status">
              <LoadingText>Checking your public identity…</LoadingText>
            </p>
          ) : identity.isError ? (
            <Button
              size="context"
              variant="link"
              className={modal.textButton}
              onClick={() => void identity.refetch()}
            >
              Try public identity again
            </Button>
          ) : !identity.data.communityDisplayName ? (
            <p className={s.replyGuidance}>
              <Link href="/profile">
                Set your public display name in My profile
              </Link>{' '}
              before replying.
            </p>
          ) : editing === 'new' ? (
            <ReplyEditor
              ref={editorRef}
              save={save}
              cancel={finishEditing}
              submissionChange={submissionChange}
            />
          ) : (
            <Button
              size="context"
              variant="link"
              className={modal.textButton}
              disabled={!!editing || busy || query.isError}
              onClick={() => {
                setEditing('new');
                setMessage('');
              }}
            >
              Write a reply
            </Button>
          )
        ) : state.status === 'unauthenticated' ? (
          <Link
            className={s.engagementAction}
            href={`/login?next=${encodeURIComponent(`/movies/${movieId}`)}`}
          >
            Sign in to reply
          </Link>
        ) : (
          <p className={s.replyGuidance}>Check your account before replying.</p>
        )}
        <p role="status" className={s.replyGuidance}>
          {message}
        </p>
      </div>
      {published > 0 && (
        <ToastNotice
          key={published}
          title="Reply published."
          duration={3000}
          onDismiss={dismissPublished}
        />
      )}
      {deleting && (
        <CommunityConfirmation
          kind="deleteReply"
          busy={busy}
          cancel={() => setDeleting(null)}
          accept={() => void remove()}
          restoreFocus={() =>
            (action.current?.isConnected
              ? action.current
              : toggle.current
            )?.focus({ preventScroll: true })
          }
        />
      )}
    </div>
  );
}
