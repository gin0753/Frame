'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { emailClient } from '@/features/auth/email-client';
import styles from './account.module.css';
export function EmailStatus() {
  const [status, setStatus] = useState<Awaited<
    ReturnType<typeof emailClient.status>
  > | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void emailClient
      .status(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setStatus(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);
  return (
    <div className={styles.passwordIntro}>
      <div>
        <h3>Email ownership</h3>
        <p>
          {!status ? (
            failed ? (
              'Email status is not available right now.'
            ) : (
              <LoadingText>Checking email status…</LoadingText>
            )
          ) : !status.passwordAccount ? (
            'Sign-in identity is managed by Google.'
          ) : status.verified ? (
            'Your email address is verified.'
          ) : (
            'Your email address has not been verified.'
          )}
        </p>
      </div>
      {status?.passwordAccount &&
        !status.verified &&
        (status.available ? (
          <Link className={styles.settingsLink} href="/check-email">
            Verify email & secure password →
          </Link>
        ) : (
          <p>Email verification and recovery are not enabled here.</p>
        ))}
    </div>
  );
}
