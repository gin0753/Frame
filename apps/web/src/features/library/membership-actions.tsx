'use client';
import { useRef, useState } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  Bookmark,
  Heart,
  Eye,
  MoreHorizontal,
  CalendarDays,
  Check,
} from 'lucide-react';
import type { LibraryPatch } from '@frame/contracts';
import { useAuth } from '../auth/provider';
import { useLibraryMembership } from './hooks';
import { collectionLabels, type Collection } from './navigation';
import { ViewingDateDialog, formatViewingDate } from './viewing-date-dialog';
import styles from './personal-library.module.css';

const fields = {
  watchlist: 'inWatchlist',
  favorites: 'isFavorite',
  watched: 'isWatched',
} as const;
const icons = { watchlist: Bookmark, favorites: Heart, watched: Eye };

/** Shared consumer for Library now and movie surfaces in Stage 7.3B. */
export function MembershipActions(props: {
  movieId: number;
  title: string;
  primary?: Collection;
}) {
  const { scope } = useAuth();
  return (
    <Actions
      key={`${scope.userId}:${scope.generation}:${props.movieId}`}
      {...props}
    />
  );
}

function Actions({
  movieId,
  title,
  primary = 'watchlist',
}: {
  movieId: number;
  title: string;
  primary?: Collection;
}) {
  const membership = useLibraryMembership(movieId);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const value = membership.value;
  const pending = membership.status === 'pending';
  const disabled = !membership.available || !value || pending;
  const Icon = icons[primary];
  const restoreFocus = () => {
    (trigger.current?.isConnected
      ? trigger.current
      : document.getElementById('library-heading')
    )?.focus();
  };
  async function change(patch: LibraryPatch) {
    setMessage('');
    try {
      await membership.mutate(patch);
      setMessage('Collection updated.');
      // A successful removal can unmount the focused card after collection reconciliation.
      requestAnimationFrame(() => {
        if (!trigger.current?.isConnected)
          document.getElementById('library-heading')?.focus();
      });
    } catch {
      setMessage(
        'Your change could not be confirmed. Refresh this film’s memberships before trying again.',
      );
    }
  }
  return (
    <>
      <div
        className={styles.finalActions}
        aria-label={`Collections for ${title}`}
        aria-busy={pending}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={`${value?.[fields[primary]] ? 'Remove from' : 'Add to'} ${collectionLabels[primary]}: ${title}`}
          aria-pressed={value?.[fields[primary]] ?? false}
          onClick={() =>
            void change({ [fields[primary]]: !value?.[fields[primary]] })
          }
        >
          <Icon size={17} aria-hidden="true" />
        </button>
        <Menu.Root modal={false}>
          <Menu.Trigger asChild>
            <button
              type="button"
              ref={trigger}
              disabled={disabled}
              aria-label={`More collection actions: ${title}`}
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              className={styles.menu}
              align="end"
              sideOffset={6}
              onCloseAutoFocus={(event) => {
                if (editing) event.preventDefault();
              }}
            >
              {(Object.keys(collectionLabels) as Collection[]).map(
                (collection) => {
                  const ItemIcon = icons[collection];
                  return (
                    <Menu.CheckboxItem
                      className={styles.menuItem}
                      key={collection}
                      checked={value?.[fields[collection]] ?? false}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        void change({ [fields[collection]]: checked === true })
                      }
                    >
                      <ItemIcon size={16} aria-hidden="true" />
                      {collectionLabels[collection]}
                      <Menu.ItemIndicator>
                        <Check size={15} aria-hidden="true" />
                      </Menu.ItemIndicator>
                    </Menu.CheckboxItem>
                  );
                },
              )}
              {value?.isWatched && (
                <Menu.Item
                  className={styles.menuItem}
                  disabled={disabled}
                  onSelect={() => setEditing(true)}
                >
                  <CalendarDays size={16} aria-hidden="true" />
                  Viewing date
                </Menu.Item>
              )}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
      <div className={styles.membershipFeedback}>
        {value?.isWatched && (
          <button
            className={styles.dateLink}
            type="button"
            disabled={disabled}
            onClick={() => setEditing(true)}
            aria-label={`Edit viewing date: ${title}`}
          >
            <CalendarDays size={13} aria-hidden="true" />
            {value.viewedOn
              ? formatViewingDate(value.viewedOn)
              : 'Add viewing date'}
          </button>
        )}
        <span role="status" className={pending ? styles.saving : 'sr-only'}>
          {pending ? 'Saving…' : message}
        </span>
        {(membership.error || message.startsWith('Your change')) && (
          <div role="alert" className={styles.itemError}>
            <p>
              {message.startsWith('Your change')
                ? message
                : 'Memberships could not be confirmed.'}
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setMessage('');
                void membership
                  .retry()
                  .catch(() =>
                    setMessage(
                      'Your change could not be confirmed. Try refreshing again.',
                    ),
                  );
              }}
            >
              Refresh memberships
            </button>
          </div>
        )}
      </div>
      {editing && value?.isWatched && membership.available && (
        <ViewingDateDialog
          title={title}
          value={value.viewedOn}
          onClose={() => setEditing(false)}
          restoreFocus={restoreFocus}
          onSave={(viewedOn) => membership.mutate({ viewedOn })}
        />
      )}
    </>
  );
}
