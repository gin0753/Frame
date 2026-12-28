'use client';
import { useId } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { CommunityReview } from './client';
import s from './community.module.css';

export function CommunityReviewCard({
  review,
  revealed,
  disclose,
}: {
  review: CommunityReview;
  revealed: boolean;
  disclose: (revealed: boolean) => void;
}) {
  const contentId = useId();
  const VisibilityIcon = revealed ? Eye : EyeOff;
  return (
    <article className={s.review} aria-label={`Review by ${review.authorName}`}>
      <div className={s.reviewHeader}>
        <span className={s.avatar} aria-hidden="true">
          {Array.from(review.authorName.trim())[0]?.toLocaleUpperCase()}
        </span>
        <div className={s.author}>
          <strong>{review.authorName}</strong>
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
        <div className={s.score} aria-label={`${review.rating} out of 10`}>
          {review.rating}
          <small> / 10</small>
        </div>
      </div>
      {review.spoiler ? (
        <div>
          <div className={s.spoilerBar}>
            <span>
              <VisibilityIcon size={15} aria-hidden="true" /> Contains spoilers
            </span>
            <button
              type="button"
              aria-label={revealed ? 'Hide spoilers' : 'Reveal review'}
              aria-expanded={revealed}
              aria-controls={contentId}
              onClick={() => disclose(!revealed)}
            >
              {revealed ? 'Hide' : 'Reveal'}
            </button>
          </div>
          <div id={contentId}>
            {revealed && (
              <p className={`${s.body} ${s.spoilerBody}`}>{review.body}</p>
            )}
          </div>
        </div>
      ) : (
        <p className={s.body}>{review.body}</p>
      )}
    </article>
  );
}
