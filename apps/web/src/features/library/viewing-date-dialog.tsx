'use client';
import { Button } from '@/components/ui/button';
import { useId, useState } from 'react';
import { libraryPatchSchema } from '@frame/contracts';
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import styles from './personal-library.module.css';

const iso = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const utcDate = (year: number, month: number, day: number) => {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month, day);
  return date;
};
export function formatViewingDate(value: string) {
  const [y, m, d] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate(y, m - 1, d));
}
function validDate(value: string, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = utcDate(y, m - 1, d);
  return (
    y >= 1 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}
export function ViewingDateDialog({
  title,
  value,
  onClose,
  onSave,
  restoreFocus,
  disabled = false,
}: {
  title: string;
  value: string | null;
  onClose: () => void;
  onSave: (value: string | null) => Promise<void>;
  restoreFocus: () => void;
  disabled?: boolean;
}) {
  const errorId = useId();
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const initial = value ?? today;
  const [y, m] = initial.split('-').map(Number);
  const [year, setYear] = useState(y);
  const [month, setMonth] = useState(m - 1);
  const [draft, setDraft] = useState(value ?? '');
  const [error, setError] = useState('');
  const unavailable = busy || disabled;
  const unchanged = (draft || null) === value;
  const first = utcDate(year, month, 1).getUTCDay();
  const days = utcDate(year, month + 1, 0).getUTCDate();
  const limit = Number(today.slice(0, 4));
  function move(delta: number) {
    const d = utcDate(year, month + delta, 1);
    if (d.getUTCFullYear() < 1 || d.getUTCFullYear() > limit) return;
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth());
  }
  async function save(next = draft) {
    if (unavailable || (next || null) === value) return;
    if (
      next &&
      (!validDate(next, today) ||
        !libraryPatchSchema.safeParse({ viewedOn: next }).success)
    ) {
      setError('Enter a valid date through today in YYYY-MM-DD format.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave(next || null);
      onClose();
    } catch {
      setError(
        'The date could not be saved. Check the connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.dialogOverlay} />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault();
          }}
          aria-busy={busy}
          className={`${styles.dateDialog} ${styles.calendarDialog}`}
        >
          <Dialog.Title>When did you watch it?</Dialog.Title>
          <Dialog.Description>
            Optional for {title}. You can change or clear this later.
          </Dialog.Description>
          <Dialog.Close
            className={styles.dateClose}
            aria-label="Close date editor"
            disabled={busy}
          >
            <X size={18} />
          </Dialog.Close>
          <div className={styles.calendarBody}>
            <div className={styles.calendarNav}>
              <Button
                size="context"
                variant="ghost"
                type="button"
                onClick={() => move(-1)}
                aria-label="Previous month"
                disabled={unavailable || (year === 1 && month === 0)}
              >
                <ChevronLeft size={18} />
              </Button>
              <label>
                <span className="sr-only">Month</span>
                <select
                  value={month}
                  disabled={unavailable}
                  onChange={(e) => setMonth(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option value={i} key={i}>
                      {new Intl.DateTimeFormat(undefined, {
                        month: 'long',
                        timeZone: 'UTC',
                      }).format(new Date(Date.UTC(2020, i, 1)))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Year</span>
                <select
                  value={year}
                  disabled={unavailable}
                  onChange={(e) => setYear(Number(e.target.value))}
                >
                  {Array.from({ length: limit }, (_, i) => limit - i).map(
                    (n) => (
                      <option value={n} key={n}>
                        {n}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <Button
                size="context"
                variant="ghost"
                type="button"
                onClick={() => move(1)}
                aria-label="Next month"
                disabled={unavailable || (year === limit && month === 11)}
              >
                <ChevronRight size={18} />
              </Button>
            </div>
            <div
              className={styles.calendarGrid}
              role="group"
              aria-label={`${new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utcDate(year, month, 1))} dates`}
            >
              <div className={styles.weekday}>S</div>
              <div className={styles.weekday}>M</div>
              <div className={styles.weekday}>T</div>
              <div className={styles.weekday}>W</div>
              <div className={styles.weekday}>T</div>
              <div className={styles.weekday}>F</div>
              <div className={styles.weekday}>S</div>
              {Array.from({ length: first }, (_, i) => (
                <span key={`blank${i}`} aria-hidden="true" />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const day = iso(year, month, i + 1);
                return (
                  <button
                    type="button"
                    key={day}
                    disabled={unavailable || day > today}
                    aria-label={formatViewingDate(day)}
                    aria-pressed={day === draft}
                    onClick={() => {
                      setDraft(day);
                      setError('');
                    }}
                  >
                    {i + 1}
                  </button>
                );
              })}
              {Array.from({ length: 42 - first - days }, (_, i) => (
                <span key={`trailing${i}`} aria-hidden="true" />
              ))}
            </div>
            <label className={styles.manualDate}>
              Or enter a date <span>YYYY-MM-DD</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="YYYY-MM-DD"
                value={draft}
                disabled={unavailable}
                aria-invalid={!!error}
                aria-describedby={error ? errorId : undefined}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setError('');
                }}
              />
            </label>
            {error && (
              <p role="alert" id={errorId} className={styles.dateError}>
                {error}
              </p>
            )}
          </div>
          <div className={styles.dateButtons}>
            <Button
              size="context"
              variant="link"
              type="button"
              disabled={unavailable || !draft}
              onClick={() => {
                setDraft('');
                setError('');
              }}
            >
              Clear date
            </Button>
            <div className={styles.dateCommitActions}>
              <Button
                size="context"
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                aria-busy={busy}
                size="context"
                variant="primary"
                type="button"
                disabled={unavailable || unchanged}
                onClick={() => void save()}
                loadingLabel={'Saving…'}
              >
                {'Save'}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
