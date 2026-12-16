'use client';

import { useState } from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  Bookmark,
  Heart,
  Eye,
  Star,
  PenLine,
  LockKeyhole,
  X,
} from 'lucide-react';
import { MovieArtwork } from '@/features/movies/components/movie-artwork';
import { movieFixtures } from '@/features/movies/data/fixtures';
import detail from '../../movies/[id]/detail.module.css';
import library from '@/features/library/personal-library.module.css';
import s from './journal-design.module.css';

type RecordState = { score: number | null; review: string; watched: boolean };
const initial: RecordState = { score: null, review: '', watched: false };
const sampleReview =
  'A beautiful little story about finding your way home. The quiet moments stay with me long after the final frame.';

function Scale({
  score,
  onSave,
  fail,
}: {
  score: number | null;
  onSave: (n: number | null) => void;
  fail: boolean;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const shown = preview ?? score ?? 0;
  function save(value: number | null) {
    setPending(true);
    setStatus('Saving…');
    window.setTimeout(() => {
      setPending(false);
      setPreview(null);
      if (fail) setStatus('Could not save. Your previous score is unchanged.');
      else {
        onSave(value);
        setStatus(value ? `Saved ${value} out of 10.` : 'Rating removed.');
      }
    }, 500);
  }
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button className={s.action} type="button">
          <Star size={16} />{' '}
          {score ? `Your rating · ${score}/10` : 'Rate this film'}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className={s.popover}
          sideOffset={9}
          align="start"
          onCloseAutoFocus={() => setPreview(null)}
        >
          <div className={s.scaleHeading}>
            <div>
              <span className={s.eyebrow}>YOUR PRIVATE RATING</span>
              <h3>{score ? 'Change your rating' : 'How was it?'}</h3>
            </div>
            <strong>
              {shown || '—'}
              <small> / 10</small>
            </strong>
          </div>
          <div
            className={s.scale}
            role="group"
            aria-label="Choose a rating out of 10"
            onMouseLeave={() => setPreview(null)}
          >
            {Array.from({ length: 10 }, (_, i) => (
              <button
                type="button"
                key={i}
                disabled={pending}
                className={i < shown ? s.selected : ''}
                aria-label={`Rate ${i + 1} out of 10`}
                aria-pressed={score === i + 1}
                onMouseEnter={() => setPreview(i + 1)}
                onFocus={() => setPreview(i + 1)}
                onBlur={() => setPreview(null)}
                onClick={() => save(i + 1)}
              >
                <span>{i + 1}</span>
              </button>
            ))}
          </div>
          <div className={s.scaleFoot}>
            <span>Not for me</span>
            <span>Exceptional</span>
          </div>
          <div className={s.scaleBottom}>
            <span role="status">{status || 'Select a score to save'}</span>
            {score !== null && (
              <button disabled={pending} onClick={() => save(null)}>
                Remove rating
              </button>
            )}
          </div>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function ReviewDialog({
  record,
  onSave,
  fail,
  trigger = 'Write a review',
  title = 'Sintel',
}: {
  record: RecordState;
  onSave: (text: string) => void;
  fail: boolean;
  trigger?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(record.review);
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const changed = draft !== record.review;
  const length = draft.trim().length;
  function close() {
    if (busy) return;
    if (editing && changed) setConfirm('discard');
    else setOpen(false);
  }
  function save() {
    if (!length || length > 5000) {
      setStatus('Write between 1 and 5,000 characters.');
      return;
    }
    setBusy(true);
    setStatus('Saving…');
    window.setTimeout(() => {
      setBusy(false);
      if (fail) setStatus('Could not save. Your draft is still here.');
      else {
        onSave(draft.trim());
        setStatus('Review saved.');
        setEditing(false);
      }
    }, 500);
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (v) {
          setDraft(record.review);
          setEditing(!record.review);
          setStatus('');
          setOpen(true);
        } else close();
      }}
    >
      <Dialog.Trigger asChild>
        <button className={s.action}>
          <PenLine size={16} />
          {trigger}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={s.overlay} />
        <Dialog.Content className={`${s.modal} ${s.immersive}`}>
          <div className={s.modalTop}>
            <span className={s.eyebrow}>
              YOUR JOURNAL / {title.toUpperCase()}
            </span>
            <button
              aria-label="Close review"
              className={s.icon}
              onClick={close}
            >
              <X size={20} />
            </button>
          </div>
          <Dialog.Title className={s.modalTitle}>
            {editing
              ? record.review
                ? 'Edit your review'
                : 'A moment to reflect'
              : 'Your review'}
          </Dialog.Title>
          <Dialog.Description className={s.muted}>
            <LockKeyhole size={13} /> Private to your account · {title}
          </Dialog.Description>
          {editing ? (
            <>
              <label className={s.sr} htmlFor="review-draft">
                Your review
              </label>
              <textarea
                id="review-draft"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="What stayed with you?"
              />
              <div className={s.counter}>
                {length.toLocaleString()} / 5,000 characters after trimming
              </div>
            </>
          ) : (
            <p className={s.reviewText}>{record.review}</p>
          )}
          <p className={s.status} role="status">
            {status}
          </p>
          {confirm ? (
            <div className={s.confirm} role="alert">
              <p>
                {confirm === 'discard'
                  ? 'Discard your unsaved changes?'
                  : 'Delete this review? This cannot be undone.'}
              </p>
              <button onClick={() => setConfirm(null)}>
                Keep {confirm === 'discard' ? 'editing' : 'review'}
              </button>
              <button
                onClick={() => {
                  if (confirm === 'delete') {
                    onSave('');
                    setOpen(false);
                  } else {
                    setDraft(record.review);
                    setOpen(false);
                  }
                  setConfirm(null);
                }}
              >
                {confirm === 'discard' ? 'Discard changes' : 'Delete review'}
              </button>
            </div>
          ) : (
            <div className={s.modalActions}>
              {record.review && (
                <button
                  className={s.textButton}
                  onClick={() => setConfirm('delete')}
                >
                  Delete review
                </button>
              )}
              <span className={s.spacer} />
              {editing ? (
                <>
                  <button className={s.secondary} onClick={close}>
                    Cancel
                  </button>
                  <button
                    className={s.primary}
                    disabled={busy || !length || length > 5000}
                    onClick={save}
                  >
                    {busy ? 'Saving…' : 'Save review'}
                  </button>
                </>
              ) : (
                <button className={s.primary} onClick={() => setEditing(true)}>
                  Edit review
                </button>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function JournalDesign() {
  const [record, setRecord] = useState(initial);
  const [journalRecords, setJournalRecords] = useState<
    Record<string, RecordState>
  >({
    charge: { ...initial, score: 8 },
    sintel: { ...initial, score: 9, review: sampleReview },
    spring: {
      ...initial,
      score: null,
      review:
        'A gentle, vivid journey. The changing seasons and small details make this a film I want to return to.',
    },
  });
  function updateJournal(id: string, patch: Partial<RecordState>) {
    setJournalRecords((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));
  }
  const [scenario, setScenario] = useState('authenticated');
  const [fail, setFail] = useState(false);
  const [notice, setNotice] = useState(false);
  const [view, setView] = useState<'ratings' | 'reviews'>('ratings');
  const [state, setState] = useState('populated');
  function setScore(score: number | null) {
    setRecord((r) => ({ ...r, score }));
    if (score && !record.watched) setNotice(true);
  }
  function setReview(review: string) {
    setRecord((r) => ({ ...r, review }));
    if (review && !record.watched) setNotice(true);
  }
  function selectScenario(value: string) {
    setScenario(value);
    setNotice(false);
    setRecord({
      ...initial,
      score: value === 'rating' || value === 'both' ? 8 : null,
      review: value === 'review' || value === 'both' ? sampleReview : '',
    });
  }
  const scale = <Scale score={record.score} onSave={setScore} fail={fail} />;
  const review = (
    <ReviewDialog
      record={record}
      onSave={setReview}
      fail={fail}
      trigger={record.review ? 'Your review' : 'Write a review'}
    />
  );
  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link href="/" className={s.brand}>
          FRAME<span> / DESIGN STUDIO</span>
        </Link>
        <span>STAGE 8.1C · LOCAL STUDY</span>
      </header>
      <main>
        <section className={s.intro}>
          <p className={s.eyebrow}>A PRIVATE SPACE FOR FILM</p>
          <h1>
            The <em>Journal</em> study.
          </h1>
          <p>
            Explore how a personal rating and a few remembered words can live
            naturally inside FRAME.
          </p>
          <nav className={s.jump}>
            <a href="#scale">01 Rating</a>
            <a href="#details">02 Film details</a>
            <a href="#review">03 Review</a>
            <a href="#library">04 Journal</a>
          </nav>
        </section>
        <section className={s.section} id="scale">
          <div className={s.sectionHead}>
            <div>
              <p className={s.eyebrow}>GROUP A / INTERACTION STUDY</p>
              <h2>A score, thoughtfully given.</h2>
            </div>
            <p>
              The approved ten-point scale saves immediately in this local
              study.
            </p>
          </div>
          <div className={s.variants}>
            <article className={s.variant}>
              <span className={s.eyebrow}>A1 · REFINED GOLD</span>
              <p>Equal segments, quiet confidence.</p>
              <Scale score={record.score} onSave={setScore} fail={fail} />
            </article>
          </div>
        </section>
        <section className={s.section} id="details">
          <div className={s.sectionHead}>
            <div>
              <p className={s.eyebrow}>GROUP B / FILM DETAILS</p>
              <h2>Make space for reflection.</h2>
            </div>
            <p>
              The approved personal journal region sits alongside the collection
              actions in the cinematic detail hierarchy.
            </p>
          </div>
          <div className={s.controls}>
            <label>
              Account state{' '}
              <select
                value={scenario}
                onChange={(e) => selectScenario(e.target.value)}
              >
                <option value="anonymous">Anonymous</option>
                <option value="authenticated">No personal records</option>
                <option value="rating">Rating only</option>
                <option value="review">Review only</option>
                <option value="both">Rating and review</option>
              </select>
            </label>
            <label className={s.check}>
              <input
                type="checkbox"
                checked={fail}
                onChange={(e) => setFail(e.target.checked)}
              />{' '}
              Simulate save failure
            </label>
          </div>
          <div className={s.detailFrame}>
            <div className={detail.hero}>
              <div className={detail.backdrop}>
                <MovieArtwork
                  artwork={movieFixtures[1].backdrop}
                  sizes="100vw"
                />
              </div>
              <div className={detail.shade} />
              <div className={detail.heroContent}>
                <p className={detail.eyebrow}>FRAME / FILM DETAILS</p>
                <h2 className={s.filmTitle}>Sintel</h2>
                <p className={detail.meta}>2010 · Fantasy / Adventure</p>
                <p className={detail.rating}>No TMDB rating available</p>
                <div className={s.collection}>
                  <button>
                    <Bookmark size={16} /> Watchlist
                  </button>
                  <button>
                    <Heart size={16} /> Favorites
                  </button>
                  <button
                    aria-pressed={record.watched}
                    onClick={() =>
                      setRecord((r) => ({ ...r, watched: !r.watched }))
                    }
                  >
                    <Eye size={16} /> {record.watched ? 'Watched ✓' : 'Watched'}
                  </button>
                </div>
                <div className={s.personal}>
                  <span className={s.eyebrow}>YOUR PRIVATE JOURNAL</span>
                  <div>
                    {scenario === 'anonymous' ? (
                      <button
                        className={s.action}
                        onClick={() => setNotice(true)}
                      >
                        Sign in to rate or review
                      </button>
                    ) : (
                      <>
                        {scale}
                        {review}
                      </>
                    )}
                  </div>
                </div>
                <p className={s.synopsis}>{movieFixtures[1].synopsis}</p>
              </div>
            </div>
          </div>
          {notice && (
            <div className={s.notice} role="status">
              {scenario === 'anonymous' ? (
                'Sign-in guidance would return you to this film.'
              ) : (
                <>
                  Saved to your journal.{' '}
                  {!record.watched && (
                    <button
                      onClick={() => {
                        setRecord((r) => ({ ...r, watched: true }));
                        setNotice(false);
                      }}
                    >
                      Mark as watched
                    </button>
                  )}
                </>
              )}{' '}
              <button aria-label="Dismiss" onClick={() => setNotice(false)}>
                ×
              </button>
            </div>
          )}
        </section>
        <section className={s.section} id="review">
          <div className={s.sectionHead}>
            <div>
              <p className={s.eyebrow}>GROUP C / REVIEW EDITOR</p>
              <h2>Words worth keeping.</h2>
            </div>
            <p>
              The approved cinematic treatment for a private, plain-text review.
              Use the account-state selector above to try existing content.
            </p>
          </div>
          <div className={s.variants}>
            <article className={s.variant}>
              <span className={s.eyebrow}>C2 · CINEMATIC IMMERSION</span>
              <p>A restrained film image sets the scene.</p>
              {review}
            </article>
          </div>
        </section>
        <section className={s.section} id="library">
          <div className={s.sectionHead}>
            <div>
              <p className={s.eyebrow}>GROUP D / PERSONAL LIBRARY</p>
              <h2>Your films, your story.</h2>
            </div>
            <p>
              Journal navigation sits alongside the three independent
              collections. The static atmosphere uses the existing warm
              fallback.
            </p>
          </div>
          <div className={s.controls}>
            <label>
              Demonstration state{' '}
              <select value={state} onChange={(e) => setState(e.target.value)}>
                <option value="populated">Populated</option>
                <option value="empty">Empty</option>
                <option value="loading">Loading</option>
                <option value="failure">Failure</option>
                <option value="unavailable">Movie unavailable</option>
              </select>
            </label>
          </div>
          <div className={s.libraryFrame}>
            <div className={library.layout}>
              <nav
                className={`${library.sideNav} ${s.nav}`}
                aria-label="Library study"
              >
                <span>COLLECTIONS</span>
                <button>Watchlist</button>
                <button>Favorites</button>
                <button>Watched</button>
                <span>JOURNAL</span>
                <button
                  aria-current={view === 'ratings' ? 'page' : undefined}
                  onClick={() => setView('ratings')}
                >
                  Ratings
                </button>
                <button
                  aria-current={view === 'reviews' ? 'page' : undefined}
                  onClick={() => setView('reviews')}
                >
                  Reviews
                </button>
                <p>
                  <LockKeyhole size={12} /> Private to you
                </p>
              </nav>
              <div className={library.body}>
                <div className={library.masthead}>
                  <div>
                    <p className={s.eyebrow}>PERSONAL LIBRARY / JOURNAL</p>
                    <h1>
                      Your <em>{view}.</em>
                    </h1>
                    <p className={s.muted}>
                      {view === 'ratings'
                        ? 'The films you have scored, all in one place.'
                        : 'A collection of thoughts, kept just for you.'}
                    </p>
                  </div>
                </div>
                <div className={s.listToolbar}>
                  <span>
                    {view === 'ratings' ? '3 films' : '2 reviews'} · Recently
                    updated
                  </span>
                  <span>Sort: Recently updated ↓</span>
                </div>
                {state === 'loading' ? (
                  <div className={s.empty} role="status">
                    Loading your journal…
                  </div>
                ) : state === 'failure' ? (
                  <div className={s.empty}>
                    Your journal couldn’t be loaded.{' '}
                    <button onClick={() => setState('populated')}>
                      Try again
                    </button>
                  </div>
                ) : state === 'empty' ? (
                  <div className={s.empty}>
                    Nothing here yet.<p>Your {view} will find a home here.</p>
                  </div>
                ) : view === 'ratings' ? (
                  <div className={s.grid}>
                    {movieFixtures
                      .slice(0, 3)
                      .filter((m) => journalRecords[m.id]?.score !== null)
                      .map((m, i) => (
                        <article className={s.card} key={m.id}>
                          <div className={s.poster}>
                            {state === 'unavailable' && i === 0 ? (
                              <span>Artwork unavailable</span>
                            ) : (
                              <MovieArtwork
                                artwork={m.poster}
                                sizes="(max-width: 600px) 45vw, 220px"
                              />
                            )}
                          </div>
                          <h3>
                            {state === 'unavailable' && i === 0
                              ? 'Movie details unavailable'
                              : m.title}
                          </h3>
                          <p>
                            {m.year} ·{' '}
                            <strong>★ {journalRecords[m.id].score}/10</strong>
                          </p>
                          <Scale
                            score={journalRecords[m.id].score}
                            onSave={(score) => updateJournal(m.id, { score })}
                            fail={fail}
                          />
                          <small>
                            {m.id === 'charge'
                              ? 'Rating only · no collection'
                              : 'Personal rating'}
                          </small>
                        </article>
                      ))}
                  </div>
                ) : (
                  <div className={s.editorial}>
                    {movieFixtures
                      .slice(1, 3)
                      .filter((m) => journalRecords[m.id]?.review)
                      .map((m, i) => (
                        <article key={m.id}>
                          <div className={s.reviewPoster}>
                            <MovieArtwork artwork={m.poster} sizes="120px" />
                          </div>
                          <div>
                            <span className={s.eyebrow}>
                              PRIVATE REVIEW · 14 OCT 2026
                            </span>
                            <h3>
                              {state === 'unavailable' && i === 0
                                ? 'Movie details unavailable'
                                : m.title}
                            </h3>
                            <p className={s.excerpt}>
                              {journalRecords[m.id].review}
                            </p>
                            <p className={s.muted}>
                              {i === 0
                                ? '★ 9 / 10'
                                : 'Review only · no rating or collection'}
                            </p>
                            <ReviewDialog
                              record={journalRecords[m.id]}
                              title={m.title}
                              onSave={(review) =>
                                updateJournal(m.id, { review })
                              }
                              fail={fail}
                              trigger="Read or edit review"
                            />
                          </div>
                        </article>
                      ))}
                  </div>
                )}
                <div className={s.pagination}>
                  ← Previous <span>Page 1 of 2</span> Next →
                </div>
              </div>
            </div>
          </div>
        </section>
        <footer className={s.footer}>
          FRAME · STAGE 8 DESIGN STUDY{' '}
          <span>Mock data only · No changes leave this page</span>
        </footer>
      </main>
    </div>
  );
}
