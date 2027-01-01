'use client';
import { Button } from '@/components/ui/button';

import Link from 'next/link';
import type { Ref } from 'react';
import type { ReplyEditorHandle } from './reply-editor';
import { Heart } from 'lucide-react';
import type { CommunityReview } from './client';
import { useAuth } from '../auth/provider';
import { useJournalDeps } from '../ratings/hooks';
import { useCommunityLike } from './engagement';
import { ReplyThread, type SpoilerDisclosure } from './reply-thread';
import { SpoilerContent } from './spoiler-content';
import s from './community.module.css';

export function CommunityReviewCard({
  review,
  movieId,
  revealed,
  disclose,
  disclosure,
  discloseReply,
  editorRef,
  submissionChange,
}: {
  review: CommunityReview;
  movieId: number;
  revealed: boolean;
  disclose: (revealed: boolean) => void;
  disclosure: SpoilerDisclosure;
  discloseReply: (id: string, revealed: boolean) => void;
  editorRef: Ref<ReplyEditorHandle>;
  submissionChange: (busy: boolean) => void;
}) {
  const { state } = useAuth(),
    deps = useJournalDeps();
  const like = useCommunityLike(deps, movieId, review.id);
  const deleted = review.state === 'DELETED',
    name = review.authorName ?? 'Deleted review';
  return (
    <article
      className={s.review}
      tabIndex={-1}
      aria-label={deleted ? 'Deleted review discussion' : `Review by ${name}`}
    >
      <div className={s.reviewHeader}>
        <span className={s.avatar} aria-hidden="true">
          {deleted ? '—' : Array.from(name.trim())[0]?.toLocaleUpperCase()}
        </span>
        <div className={s.author}>
          <strong>{name}</strong>
          <span>
            <time dateTime={review.createdAt}>
              {new Date(review.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </time>
            {review.isOwn && ' · Your review'}
          </span>
        </div>
        {!deleted && (
          <div className={s.score} aria-label={`${review.rating} out of 10`}>
            {review.rating}
            <small> / 10</small>
          </div>
        )}
      </div>
      {deleted ? (
        <p className={s.replyGuidance}>
          This review was deleted. The remaining discussion is preserved.
        </p>
      ) : (
        <SpoilerContent
          body={review.body!}
          spoiler={review.spoiler}
          revealed={revealed}
          disclose={disclose}
        />
      )}
      <div className={s.engagement}>
        {!deleted &&
          (state.status === 'unauthenticated' ? (
            <Link
              className={s.engagementAction}
              href={`/login?next=${encodeURIComponent(`/movies/${movieId}`)}`}
              aria-label="Sign in to like this review"
            >
              <Heart size={15} aria-hidden="true" /> {review.likeCount}
            </Link>
          ) : (
            <Button
              size="context"
              variant="ghost"
              type="button"
              className={s.engagementAction}
              aria-label={review.isLiked ? 'Unlike review' : 'Like review'}
              aria-pressed={review.isLiked}
              disabled={
                review.isOwn || like.pending || state.status !== 'authenticated'
              }
              title={
                review.isOwn ? 'You cannot like your own review' : undefined
              }
              onClick={() => like.toggle(!review.isLiked)}
            >
              <Heart
                size={15}
                fill={review.isLiked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />{' '}
              {review.likeCount}
            </Button>
          ))}
        <ReplyThread
          movieId={movieId}
          review={review}
          disclosure={disclosure}
          disclose={discloseReply}
          editorRef={editorRef}
          submissionChange={submissionChange}
        />
      </div>
      {like.isError && (
        <p className={s.replyGuidance} role="alert">
          Your like could not be confirmed. Please try again.
        </p>
      )}
    </article>
  );
}
