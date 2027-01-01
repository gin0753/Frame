'use client';
import { Button } from '@/components/ui/button';

import { useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { LibraryRemoval } from '@frame/contracts';
import { collectionLabels } from './navigation';
import styles from './personal-library.module.css';

export function RemovalDialog({
  removal,
  total,
  pending,
  disabled,
  close,
  confirm,
  restoreFocus,
}: {
  removal: LibraryRemoval;
  total?: number;
  pending: boolean;
  disabled: boolean;
  close: () => void;
  confirm: () => void;
  restoreFocus: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const label = collectionLabels[removal.collection];
  const all = removal.scope === 'all';
  const count = all ? total : removal.movieIds.length;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.dialogOverlay} />
        <Dialog.Content
          className={`${styles.dateDialog} ${styles.removalDialog}`}
          aria-busy={pending}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancel.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
          onEscapeKeyDown={(event) => {
            if (pending) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (pending) event.preventDefault();
          }}
        >
          <Dialog.Title>
            {all ? `Clear ${label}?` : `Remove from ${label}?`}
          </Dialog.Title>
          <Dialog.Description asChild>
            <div>
              <p className={styles.removalScope}>
                {all
                  ? `Remove ${total === undefined ? 'every film' : `all ${total} films`} from ${label} across every page, including films outside your current filters.`
                  : `Remove ${removal.movieIds.length} selected ${removal.movieIds.length === 1 ? 'film' : 'films'} on this page from ${label}.`}
              </p>
              <p>
                {removal.collection === 'watched'
                  ? 'Watchlist and Favorites are kept. Viewing dates for the removed films will be cleared.'
                  : `${removal.collection === 'watchlist' ? 'Favorites' : 'Watchlist'}, Watched and viewing dates are kept.`}
              </p>
              <p className={styles.removalWarning}>
                This cannot be undone automatically.
              </p>
            </div>
          </Dialog.Description>
          <div className={styles.dateButtons}>
            <Button
              size="context"
              variant="secondary"
              ref={cancel}
              type="button"
              disabled={pending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              aria-busy={pending}
              size="context"
              variant="destructive"
              className={styles.destructiveAction}
              type="button"
              disabled={disabled}
              onClick={confirm}
              loadingLabel={'Removing…'}
            >
              {count !== undefined
                ? `Remove ${count} ${count === 1 ? 'film' : 'films'}`
                : 'Clear collection'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
