'use client';
import { Button } from '@/components/ui/button';

import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLibraryMemberships } from './hooks';
import styles from './gallery-memberships.module.css';

const GalleryContext = createContext(false);
export const useGalleryMembershipBoundary = () => useContext(GalleryContext);

export function GalleryMemberships({
  ids,
  children,
}: {
  ids: number[];
  children: ReactNode;
}) {
  const membership = useLibraryMemberships(ids);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const failed =
    membership.available && membership.items.some((item) => item.readError);
  async function retry() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await membership.retryReads();
    } catch {
      /* Existing query error remains visible. */
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <GalleryContext.Provider value={true}>
      {failed && (
        <div className={styles.notice} role="alert">
          <span>Some collection memberships could not be confirmed.</span>
          <Button
            aria-busy={pending}
            size="context"
            variant="link"
            type="button"
            disabled={pending}
            onClick={() => void retry()}
            loadingLabel={'Refreshing…'}
          >
            {'Retry memberships'}
          </Button>
        </div>
      )}
      {children}
    </GalleryContext.Provider>
  );
}
