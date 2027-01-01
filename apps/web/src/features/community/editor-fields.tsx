'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import { RatingScale } from '../ratings/rating-scale';
import modal from '../reviews/review.module.css';
import s from './community.module.css';

export function PublicNameFields({
  id,
  value,
  busy,
  loading,
  failed,
  change,
  retry,
  save,
  error,
}: {
  id: string;
  value: string;
  busy: boolean;
  loading: boolean;
  failed: boolean;
  change: (value: string) => void;
  retry: () => void;
  save?: () => void;
  error: string;
}) {
  return (
    <div className={s.identity}>
      <label htmlFor={id}>Public display name</label>
      <p>
        Choose the name readers will see. It is independent of your account
        name.
      </p>
      {loading ? (
        <p role="status">
          <LoadingText>Loading public name…</LoadingText>
        </p>
      ) : failed ? (
        <p role="alert">
          Your public name is unavailable.{' '}
          <Button size="context" variant="link" type="button" onClick={retry}>
            Try again
          </Button>
        </p>
      ) : (
        <div className={s.nameRow}>
          <div className={s.nameInput}>
            <input
              id={id}
              value={value}
              disabled={busy}
              onChange={(event) => change(event.target.value)}
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
            />
            {error && (
              <p id={`${id}-error`} className={s.fieldError} role="alert">
                {error}
              </p>
            )}
          </div>
          {save && (
            <Button
              size="context"
              variant="secondary"
              className={modal.secondary}
              type="button"
              disabled={busy}
              onClick={save}
            >
              Save public name
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
export function PublicRatingSelector({
  value,
  busy,
  change,
  id,
  error,
}: {
  value: number;
  busy: boolean;
  change: (value: number) => void;
  id: string;
  error: string;
}) {
  return (
    <fieldset
      className={s.ratingField}
      disabled={busy}
      aria-describedby={error ? `${id}-error` : undefined}
      aria-invalid={!!error}
    >
      <RatingScale
        value={value}
        disabled={busy}
        onSelect={change}
        id={id}
        label="Public rating out of 10"
        buttonLabel="Public rating"
        header={(displayed) => (
          <legend>
            Your public rating <span>{displayed || '—'} / 10</span>
          </legend>
        )}
      />
      {error && (
        <p id={`${id}-error`} className={s.fieldError} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
