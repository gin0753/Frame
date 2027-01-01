import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import styles from './loading-indicator.module.css';

/** Decorative: the containing status or button supplies the accessible name. */
export function Spinner({ className }: { className?: string }) {
  return (
    <LoaderCircle
      data-spinner=""
      aria-hidden="true"
      focusable="false"
      size={14}
      strokeWidth={1.75}
      className={cn(styles.spinner, className)}
    />
  );
}

/** Keep existing live-region ownership at the call site to avoid announcements twice. */
export function LoadingText({ children }: { children: ReactNode }) {
  return (
    <span className={styles.inline}>
      <Spinner />
      <span>{children}</span>
    </span>
  );
}
