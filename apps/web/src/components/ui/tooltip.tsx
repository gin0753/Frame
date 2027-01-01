'use client';

import { Slot } from '@radix-ui/react-slot';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import styles from './tooltip.module.css';

/** Non-interactive description: keeps the trigger's semantics and hit area. */
export function Tooltip({
  label,
  children,
  side = 'right',
}: {
  label: string;
  children: ReactElement;
  side?: 'right' | 'bottom';
}) {
  const id = useId();
  const anchor = useRef<HTMLElement>(null);
  const opening = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => {
    clearTimeout(opening.current);
    clearTimeout(closing.current);
    setLeaving(true);
    closing.current = setTimeout(() => setPosition(null), 140);
  }, []);
  function show(delay: number) {
    clearTimeout(opening.current);
    clearTimeout(closing.current);
    opening.current = setTimeout(() => {
      if (!anchor.current?.getClientRects().length) return;
      const bounds = anchor.current.getBoundingClientRect();
      setLeaving(false);
      setPosition({
        left:
          side === 'bottom'
            ? Math.max(16, Math.min(bounds.left, window.innerWidth - 304))
            : bounds.right + 12,
        top:
          side === 'bottom'
            ? bounds.bottom + 8
            : bounds.top + bounds.height / 2,
      });
    }, delay);
  }
  useEffect(
    () => () => {
      clearTimeout(opening.current);
      clearTimeout(closing.current);
    },
    [],
  );
  useEffect(() => {
    if (!position) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', dismiss);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('keydown', dismiss);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [position, close]);
  return (
    <>
      <Slot
        ref={anchor}
        aria-describedby={position && !leaving ? id : undefined}
        onPointerEnter={(event) => {
          if (
            event.pointerType !== 'touch' &&
            window.matchMedia('(hover: hover)').matches
          )
            show(200);
        }}
        onPointerLeave={() => {
          if (!anchor.current?.matches(':focus-visible')) close();
        }}
        onPointerDown={close}
        onFocus={() => {
          if (anchor.current?.matches(':focus-visible')) show(0);
        }}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
      >
        {children}
      </Slot>
      {position &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            aria-hidden={leaving || undefined}
            data-state={leaving ? 'closed' : 'open'}
            data-side={side}
            className={styles.tooltip}
            style={position}
          >
            {label}
          </span>,
          document.body,
        )}
    </>
  );
}
