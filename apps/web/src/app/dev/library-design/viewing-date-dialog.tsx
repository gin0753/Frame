'use client';
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import styles from './library-design.module.css';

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
}: {
  title: string;
  value: string | null;
  onClose: () => void;
  onSave: (value: string | null) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const initial = value ?? today;
  const [y, m] = initial.split('-').map(Number);
  const [year, setYear] = useState(y);
  const [month, setMonth] = useState(m - 1);
  const [draft, setDraft] = useState(value ?? '');
  const [error, setError] = useState('');
  const first = utcDate(year, month, 1).getUTCDay();
  const days = utcDate(year, month + 1, 0).getUTCDate();
  const limit = Number(today.slice(0, 4));
  function move(delta: number) {
    const d = utcDate(year, month + delta, 1);
    if (d.getUTCFullYear() < 1 || d.getUTCFullYear() > limit) return;
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth());
  }
  function save() {
    if (!draft) {
      onSave(null);
      return;
    }
    if (!validDate(draft, today)) {
      setError('Enter a valid date through today in YYYY-MM-DD format.');
      return;
    }
    onSave(draft);
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.dialogOverlay} />
        <Dialog.Content
          className={`${styles.dateDialog} ${styles.calendarDialog}`}
        >
          <Dialog.Title>When did you watch it?</Dialog.Title>
          <Dialog.Description>
            Optional for {title}. You can change or clear this later.
          </Dialog.Description>
          <Dialog.Close
            className={styles.dateClose}
            aria-label="Close date editor"
          >
            <X size={18} />
          </Dialog.Close>
          <div className={styles.calendarNav}>
            <button
              type="button"
              onClick={() => move(-1)}
              aria-label="Previous month"
              disabled={year === 1 && month === 0}
            >
              <ChevronLeft size={18} />
            </button>
            <label>
              <span className="sr-only">Month</span>
              <select
                value={month}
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
                onChange={(e) => setYear(Number(e.target.value))}
              >
                {Array.from({ length: limit }, (_, i) => limit - i).map((n) => (
                  <option value={n} key={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => move(1)}
              aria-label="Next month"
              disabled={year === limit && month === 11}
            >
              <ChevronRight size={18} />
            </button>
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
              <span key={`blank${i}`} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const day = iso(year, month, i + 1);
              return (
                <button
                  type="button"
                  key={day}
                  disabled={day > today}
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
          </div>
          <label className={styles.manualDate}>
            Or enter a date <span>YYYY-MM-DD</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="YYYY-MM-DD"
              value={draft}
              aria-invalid={!!error}
              aria-describedby={error ? 'viewing-date-error' : undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                setError('');
              }}
            />
          </label>
          {error && (
            <p
              role="alert"
              id="viewing-date-error"
              className={styles.dateError}
            >
              {error}
            </p>
          )}
          <div className={styles.dateButtons}>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button type="button" onClick={() => onSave(null)}>
              Clear date
            </button>
            <button type="button" onClick={save}>
              Save date
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
