'use client';

import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { SlidersHorizontal, X } from 'lucide-react';
import s from './for-you-design.module.css';

// Complete English movie-genre fixture; never fetched by this playground.
// https://developer.themoviedb.org/reference/genre-movie-list
const genres = [
  { id: 28, name: 'Action' },
  { id: 12, name: 'Adventure' },
  { id: 16, name: 'Animation' },
  { id: 35, name: 'Comedy' },
  { id: 80, name: 'Crime' },
  { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' },
  { id: 10751, name: 'Family' },
  { id: 14, name: 'Fantasy' },
  { id: 36, name: 'History' },
  { id: 27, name: 'Horror' },
  { id: 10402, name: 'Music' },
  { id: 9648, name: 'Mystery' },
  { id: 10749, name: 'Romance' },
  { id: 878, name: 'Science fiction' },
  { id: 10770, name: 'TV Movie' },
  { id: 53, name: 'Thriller' },
  { id: 10752, name: 'War' },
  { id: 37, name: 'Western' },
];
type Variant = 'G1' | 'G2' | 'G3';

export function GenrePreferenceStudy({
  onConfirmedChange,
}: {
  onConfirmedChange: (genres: string[]) => void;
}) {
  const [variant, setVariant] = useState<Variant>('G2');
  const [confirmed, setConfirmed] = useState(['Science fiction', 'Fantasy']);
  const [draft, setDraft] = useState(confirmed);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [fail, setFail] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError('');
    if (next) {
      setDraft([...confirmed]);
      setNotice('');
    } else if (variant === 'G1')
      requestAnimationFrame(() => trigger.current?.focus());
  }
  function save() {
    setPending(true);
    setError('');
    timer.current = setTimeout(() => {
      setPending(false);
      if (fail)
        setError(
          'Could not save your preferences. Your saved genres are unchanged. Try again.',
        );
      else {
        setConfirmed([...draft]);
        onConfirmedChange([...draft]);
        setOpen(false);
        setNotice(
          draft.length
            ? 'Genre preferences saved.'
            : 'Genre preferences cleared.',
        );
        if (variant === 'G1') trigger.current?.focus();
      }
    }, 800);
  }
  const editor = (
    <>
      <div className={s.genreEditorHeading}>
        <div>
          <p className={s.eyebrow}>YOUR TASTE, YOUR CHOICE</p>
          {variant === 'G1' ? (
            <h2 id="genre-heading">What draws you in?</h2>
          ) : (
            <Dialog.Title>What draws you in?</Dialog.Title>
          )}
        </div>
        {variant !== 'G1' && (
          <Dialog.Close
            className={s.genreClose}
            disabled={pending}
            aria-label="Close genre preferences"
          >
            <X size={19} />
          </Dialog.Close>
        )}
      </div>
      {variant === 'G1' ? (
        <p className={s.genreDescription}>
          Choose up to three genres. You can also leave this empty.
        </p>
      ) : (
        <Dialog.Description className={s.genreDescription}>
          Choose up to three genres. You can also leave this empty.
        </Dialog.Description>
      )}
      <fieldset className={s.genreChoices} disabled={pending}>
        <legend className="sr-only">
          Preferred movie genres, maximum three
        </legend>
        {genres.map(({ id, name: genre }) => (
          <button
            key={id}
            type="button"
            aria-pressed={draft.includes(genre)}
            disabled={!draft.includes(genre) && draft.length === 3}
            onClick={() =>
              setDraft((current) =>
                current.includes(genre)
                  ? current.filter((value) => value !== genre)
                  : [...current, genre],
              )
            }
          >
            {genre}
          </button>
        ))}
      </fieldset>
      <div className={s.genreSelectionCount}>
        <button
          type="button"
          disabled={pending || draft.length === 0}
          onClick={() => setDraft([])}
        >
          Clear all
        </button>
      </div>
      <div className={s.genreStatus} role={error ? 'alert' : 'status'}>
        {error ||
          (pending
            ? 'Saving preferences…'
            : 'Your choices guide recommendations; they are not filters.')}
      </div>
      <div className={s.genreEditorActions}>
        <span className={s.genreFooterCount} aria-live="polite">
          {draft.length} of 3 selected
        </span>
        <button
          type="button"
          className={s.save}
          disabled={pending}
          onClick={() => changeOpen(false)}
        >
          Cancel
        </button>
        <button
          type="button"
          className={s.primary}
          disabled={pending}
          onClick={save}
        >
          {pending ? 'Saving…' : 'Save preferences'}
        </button>
      </div>
    </>
  );
  return (
    <div className={s.preferenceStudy}>
      <div className={s.preferenceDemoControls}>
        <div role="group" aria-label="Genre selector style">
          {(['G1', 'G2', 'G3'] as const).map((option) => (
            <button
              key={option}
              type="button"
              disabled={pending}
              aria-pressed={variant === option}
              onClick={() => {
                setVariant(option);
                setOpen(false);
                setError('');
              }}
            >
              {option}{' '}
              {option === 'G1'
                ? 'Inline'
                : option === 'G2'
                  ? 'Popover'
                  : 'Dialog'}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={fail}
            disabled={pending}
            onChange={(event) => setFail(event.target.checked)}
          />{' '}
          Mock save failure
        </label>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setConfirmed([]);
            onConfirmedChange([]);
            setDraft([]);
            setOpen(false);
            setNotice('Empty-preference preview.');
          }}
        >
          Preview empty
        </button>
      </div>
      <Dialog.Root
        open={variant !== 'G1' && open}
        onOpenChange={changeOpen}
        modal={variant === 'G3'}
      >
        <div className={s.genreAnchor}>
          <div className={s.taste}>
            <div>
              <span className={s.tasteLabel}>YOUR GENRE PREFERENCES</span>
              <div className={s.tasteChips}>
                {confirmed.length ? (
                  confirmed.map((genre) => <span key={genre}>{genre}</span>)
                ) : (
                  <span className={s.noGenre}>
                    No genres selected · optional
                  </span>
                )}
              </div>
            </div>
            {variant === 'G1' ? (
              <button
                ref={trigger}
                type="button"
                className={s.editTaste}
                aria-expanded={open}
                aria-controls="inline-genre-editor"
                onClick={() => changeOpen(!open)}
              >
                <SlidersHorizontal size={15} />{' '}
                {confirmed.length ? 'Edit genres' : 'Choose genres'}
              </button>
            ) : (
              <Dialog.Trigger asChild>
                <button type="button" className={s.editTaste}>
                  <SlidersHorizontal size={15} />{' '}
                  {confirmed.length ? 'Edit genres' : 'Choose genres'}
                </button>
              </Dialog.Trigger>
            )}
          </div>
          {variant === 'G2' && (
            <Dialog.Content
              className={s.genrePopover}
              onEscapeKeyDown={(event) => {
                if (pending) event.preventDefault();
              }}
              onInteractOutside={(event) => {
                if (pending) event.preventDefault();
              }}
            >
              {editor}
            </Dialog.Content>
          )}
        </div>
        {variant === 'G3' && (
          <Dialog.Portal>
            <Dialog.Overlay className={s.genreOverlay} />
            <Dialog.Content
              className={s.genreDialog}
              onEscapeKeyDown={(event) => {
                if (pending) event.preventDefault();
              }}
              onInteractOutside={(event) => {
                if (pending) event.preventDefault();
              }}
            >
              {editor}
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
      {variant === 'G1' && open && (
        <div
          id="inline-genre-editor"
          role="group"
          aria-labelledby="genre-heading"
          className={s.genreInline}
        >
          {editor}
        </div>
      )}
      <p className={s.genreNotice} role="status">
        {notice}
      </p>
    </div>
  );
}
