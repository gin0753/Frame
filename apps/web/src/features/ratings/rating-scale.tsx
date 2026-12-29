'use client';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import styles from './rating.module.css';

export function RatingScale({
  value,
  disabled,
  onSelect,
  header,
  id,
  label = 'Choose a rating out of 10',
  buttonLabel = 'Rate',
  buttonRefs,
}: {
  value: number | null;
  disabled: boolean;
  onSelect: (value: number) => void;
  header: (displayed: number) => ReactNode;
  id?: string;
  label?: string;
  buttonLabel?: string;
  buttonRefs?: RefObject<Array<HTMLButtonElement | null>>;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const localRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const buttons = buttonRefs ?? localRefs;
  const displayed = preview ?? value ?? 0;
  return (
    <>
      {header(displayed)}
      <div
        className={styles.scale}
        role="group"
        aria-label={label}
        onMouseLeave={() => setPreview(null)}
        onKeyDown={(event) => {
          if (
            ![
              'ArrowRight',
              'ArrowLeft',
              'ArrowUp',
              'ArrowDown',
              'Home',
              'End',
            ].includes(event.key)
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          const index = buttons.current.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? 9
                : (index +
                    (event.key === 'ArrowLeft' || event.key === 'ArrowDown'
                      ? -1
                      : 1) +
                    10) %
                  10;
          buttons.current[next]?.focus();
        }}
      >
        {Array.from({ length: 10 }, (_, index) => {
          const score = index + 1;
          return (
            <button
              key={score}
              id={id ? `${id}-${score}` : undefined}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              disabled={disabled}
              className={score <= displayed ? styles.selected : ''}
              aria-label={`${buttonLabel} ${score} out of 10`}
              aria-pressed={value === score}
              onMouseEnter={() => setPreview(score)}
              onFocus={() => setPreview(score)}
              onBlur={() => setPreview(null)}
              onClick={() => {
                setPreview(null);
                onSelect(score);
              }}
            >
              <span>{score}</span>
            </button>
          );
        })}
      </div>
      <div className={styles.scaleFoot}>
        <span>Not for me</span>
        <span>Exceptional</span>
      </div>
    </>
  );
}
