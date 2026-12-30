import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { authReturnDestination } from './return-destination';
import styles from './google-authentication.module.css';

type Props = {
  source: 'login' | 'register';
  available: boolean | null;
  onNavigate: () => void;
};

// The Google G is the official standalone asset, used without recoloring.
export function GoogleAuthentication({ source, available, onNavigate }: Props) {
  const destination = authReturnDestination(useSearchParams().toString());
  const suffix =
    destination === '/' ? '' : `&next=${encodeURIComponent(destination)}`;
  const navigating = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const restore = () => {
      navigating.current = false;
      window.clearTimeout(timer.current);
    };
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pageshow', restore);
      window.clearTimeout(timer.current);
    };
  }, []);
  if (available === null)
    return <div className={styles.placeholder} aria-hidden="true" />;
  if (!available) return null;
  return (
    <div className={styles.google}>
      <a
        href={`/api/v1/auth/google?source=${source}${suffix}`}
        className={styles.link}
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          if (navigating.current) event.preventDefault();
          else {
            navigating.current = true;
            timer.current = window.setTimeout(() => {
              navigating.current = false;
            }, 2000);
            onNavigate();
          }
        }}
      >
        <span className={styles.logo} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/google-g.png" width="20" height="20" alt="" />
        </span>
        <span>Continue with Google</span>
      </a>
      <div className={styles.separator} aria-hidden="true">
        <span>or continue with email</span>
      </div>
    </div>
  );
}
