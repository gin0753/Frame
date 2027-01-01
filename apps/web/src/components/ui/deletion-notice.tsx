'use client';
import { Button } from '@/components/ui/button';

import { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/state/hooks';
import {
  deletionNoticeDismissed,
  logoutNoticeDismissed,
} from '@/state/feedback';
import styles from './deletion-notice.module.css';

export function DeletionNotice() {
  const id = useAppSelector((state) => state.feedback.deletionNotice);
  const logoutId = useAppSelector((state) => state.feedback.logoutNotice);
  return id ? (
    <Notice key={id} id={id} />
  ) : logoutId ? (
    <Notice key={logoutId} id={logoutId} logout />
  ) : null;
}
function Notice({ id, logout = false }: { id: number; logout?: boolean }) {
  const dispatch = useAppDispatch();
  const dismiss = logout ? logoutNoticeDismissed : deletionNoticeDismissed;
  const onDismiss = useCallback(
    () => dispatch(dismiss(id)),
    [dispatch, dismiss, id],
  );
  return (
    <ToastNotice
      title={logout ? 'Signed out' : 'Account deleted'}
      description={
        logout ? undefined : 'Your account has been successfully deleted.'
      }
      duration={logout ? 3000 : 7000}
      onDismiss={onDismiss}
    />
  );
}

export function ToastNotice({
  title,
  description,
  duration = 7000,
  onDismiss,
}: {
  title: string;
  description?: string;
  duration?: number;
  onDismiss: () => void;
}) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(onDismiss, duration);
    return () => window.clearTimeout(timer);
  }, [onDismiss, paused, duration]);
  return (
    <aside
      className={styles.notice}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setPaused(false);
      }}
    >
      <Check size={19} aria-hidden="true" className={styles.icon} />
      <div role="status" aria-live="polite" aria-atomic="true">
        <p className={styles.title}>{title}</p>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      <Button
        size="context"
        variant="ghost"
        type="button"
        aria-label="Dismiss notification"
        className={styles.dismiss}
        onClick={onDismiss}
      >
        <X size={17} aria-hidden="true" />
      </Button>
    </aside>
  );
}
