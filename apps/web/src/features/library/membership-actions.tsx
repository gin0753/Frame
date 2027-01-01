'use client';
import { Spinner, LoadingText } from '@/components/ui/loading-indicator';
import { Button } from '@/components/ui/button';

import { useRef, useState, useSyncExternalStore } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { authReturnDestination } from '../auth/return-destination';
import ui from './membership-actions.module.css';
import {
  Bookmark,
  Heart,
  Eye,
  MoreHorizontal,
  CalendarDays,
  Check,
  CircleCheck,
} from 'lucide-react';
import type { LibraryPatch } from '@frame/contracts';
import { useAuth } from '../auth/provider';
import { useLibraryMembership } from './hooks';
import { collectionLabels, type Collection } from './navigation';
import { ViewingDateDialog, formatViewingDate } from './viewing-date-dialog';
import styles from './personal-library.module.css';
import { useGalleryMembershipBoundary } from './gallery-memberships';

const fields = {
  watchlist: 'inWatchlist',
  favorites: 'isFavorite',
  watched: 'isWatched',
} as const;
const icons = { watchlist: Bookmark, favorites: Heart, watched: Eye };
const subscribeHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;
type Props = {
  movieId: number;
  title: string;
  primary?: Collection;
  presentation?: 'gallery' | 'compact' | 'detail' | 'watchlist';
  focusFallbackId?: string;
};

/** Shared consumer for Library now and movie surfaces in Stage 7.3B. */
export function MembershipActions(props: Props) {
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
  presentation = 'gallery',
  focusFallbackId,
}: Props) {
  // Streamed cards can hydrate after the account check has already settled.
  // Match the server's unknown state for hydration, then publish live state.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientSnapshot,
    serverSnapshot,
  );
  const membership = useLibraryMembership(movieId);
  const galleryBoundary = useGalleryMembershipBoundary();
  const { state, revalidate } = useAuth();
  const anonymous = hydrated && state.status === 'unauthenticated';
  const unavailable = hydrated && state.status === 'unavailable';
  const [guidance, setGuidance] = useState(false);
  const primaryButton = useRef<HTMLButtonElement>(null);
  const dateButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [message, setMessage] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const guidanceTrigger = useRef<HTMLElement | null>(null);
  const value = hydrated ? membership.value : undefined;
  const pending = hydrated && membership.status === 'pending';
  const pendingField = (field: keyof LibraryPatch) =>
    pending && membership.pendingFields?.includes(field);
  const morePending =
    pending &&
    !pendingField(fields[primary]) &&
    membership.pendingFields?.some((field) => field !== 'viewedOn');
  const disabled =
    !hydrated ||
    pending ||
    membership.locked ||
    !!membership.readError ||
    (!anonymous && !unavailable && (!membership.available || !value));
  const Icon =
    primary === 'watched' && value?.isWatched ? CircleCheck : icons[primary];
  const actionLabel = (collection: Collection) =>
    !value && !anonymous && !unavailable
      ? `Checking ${collectionLabels[collection]}: ${title}`
      : `${value?.[fields[collection]] ? 'Remove from' : 'Add to'} ${collectionLabels[collection]}: ${title}`;
  const restoreFocus = () => {
    (trigger.current?.isConnected
      ? trigger.current
      : primaryButton.current?.isConnected
        ? primaryButton.current
        : focusFallbackId
          ? document.getElementById(focusFallbackId)
          : null
    )?.focus();
  };
  function attempt(patch: LibraryPatch) {
    if (anonymous || unavailable) {
      guidanceTrigger.current = document.activeElement as HTMLElement;
      setGuidance(true);
      return;
    }
    void change(patch);
  }
  async function change(patch: LibraryPatch) {
    setMessage('');
    try {
      await membership.mutate(patch);
      setMessage('Collection updated.');
      // A successful removal can unmount the focused card after collection reconciliation.
      requestAnimationFrame(() => {
        if (!primaryButton.current?.isConnected && focusFallbackId)
          document.getElementById(focusFallbackId)?.focus();
      });
    } catch {
      setMessage(
        'Your change could not be confirmed. Refresh this film’s memberships before trying again.',
      );
    }
  }
  return (
    <div
      className={presentation === 'gallery' ? undefined : ui[presentation]}
      data-membership={hydrated ? membership.status : 'unknown'}
    >
      <div
        className={
          presentation === 'detail' || presentation === 'watchlist'
            ? ui.buttons
            : `${ui.overlayButtons} ${presentation === 'gallery' ? styles.finalActions : ui.buttons}`
        }
        aria-label={`Collections for ${title}`}
        role="group"
        aria-busy={pending}
      >
        <Button
          size="context"
          variant={
            presentation === 'gallery' || presentation === 'compact'
              ? 'control'
              : 'secondary'
          }
          ref={primaryButton}
          type="button"
          data-collection={primary}
          disabled={disabled}
          aria-label={actionLabel(primary)}
          aria-pressed={value ? value[fields[primary]] : undefined}
          onClick={() =>
            attempt({ [fields[primary]]: !value?.[fields[primary]] })
          }
        >
          {pendingField(fields[primary]) && presentation !== 'gallery' ? (
            <Spinner />
          ) : (
            <Icon size={17} aria-hidden="true" />
          )}
          {(presentation === 'detail' || presentation === 'watchlist') && (
            <span>Watchlist</span>
          )}
        </Button>
        {presentation === 'detail' &&
          (['favorites', 'watched'] as const).map((collection) => {
            const DirectIcon = icons[collection];
            return (
              <Button
                size="context"
                variant="secondary"
                key={collection}
                type="button"
                data-collection={collection}
                disabled={disabled}
                aria-label={actionLabel(collection)}
                aria-pressed={value ? value[fields[collection]] : undefined}
                onClick={() =>
                  attempt({
                    [fields[collection]]: !value?.[fields[collection]],
                  })
                }
              >
                {pendingField(fields[collection]) ? (
                  <Spinner />
                ) : (
                  <DirectIcon size={17} aria-hidden="true" />
                )}
                <span>
                  {collection === 'favorites' ? 'Favorite' : 'Watched'}
                </span>
              </Button>
            );
          })}
        {presentation !== 'detail' && presentation !== 'watchlist' && (
          <Menu.Root
            modal={false}
            open={anonymous || unavailable ? false : menuOpen}
            onOpenChange={setMenuOpen}
          >
            <Menu.Trigger asChild>
              <Button
                size="context"
                variant="control"
                type="button"
                ref={trigger}
                disabled={disabled}
                onClick={(event) => {
                  if (anonymous || unavailable) {
                    event.preventDefault();
                    guidanceTrigger.current = event.currentTarget;
                    setGuidance(true);
                  }
                }}
                onKeyDown={(event) => {
                  if (
                    (anonymous || unavailable) &&
                    ['Enter', ' ', 'ArrowDown'].includes(event.key)
                  ) {
                    event.preventDefault();
                    guidanceTrigger.current = event.currentTarget;
                    setGuidance(true);
                  }
                }}
                aria-label={`More collection actions: ${title}`}
              >
                {morePending && presentation === 'compact' ? (
                  <Spinner />
                ) : (
                  <MoreHorizontal size={18} aria-hidden="true" />
                )}
              </Button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content
                className={styles.menu}
                align={presentation === 'compact' ? 'start' : 'end'}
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
                          attempt({ [fields[collection]]: checked === true })
                        }
                      >
                        <ItemIcon size={16} aria-hidden="true" />
                        {collectionLabels[collection]}
                        <span className={styles.menuIndicator}>
                          <Menu.ItemIndicator>
                            <Check size={15} aria-hidden="true" />
                          </Menu.ItemIndicator>
                        </span>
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
        )}
      </div>
      <div
        className={
          presentation === 'gallery' ? styles.membershipFeedback : ui.feedback
        }
      >
        {value?.isWatched &&
          (presentation === 'detail' ||
            (presentation === 'gallery' && primary === 'watched')) && (
            <Button
              size="context"
              variant="link"
              ref={dateButton}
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
            </Button>
          )}
        <span
          role="status"
          className={
            pending && presentation === 'gallery' ? styles.saving : 'sr-only'
          }
        >
          {pending ? (
            presentation === 'gallery' ? (
              <LoadingText>Saving…</LoadingText>
            ) : (
              'Saving…'
            )
          ) : (
            message
          )}
        </span>
        {((hydrated &&
          membership.error &&
          (!galleryBoundary || membership.error !== membership.readError)) ||
          message.startsWith('Your change')) && (
          <div role="alert" className={styles.itemError}>
            <p>
              {message.startsWith('Your change')
                ? message
                : 'Memberships could not be confirmed.'}
            </p>
            <Button
              size="context"
              variant="link"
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
            </Button>
          </div>
        )}
      </div>
      {editing && value?.isWatched && membership.available && (
        <ViewingDateDialog
          title={title}
          value={value.viewedOn}
          disabled={disabled}
          onClose={() => setEditing(false)}
          restoreFocus={
            presentation === 'detail'
              ? () => dateButton.current?.focus()
              : restoreFocus
          }
          onSave={(viewedOn) => membership.mutate({ viewedOn })}
        />
      )}
      {guidance && (
        <Dialog.Root open onOpenChange={setGuidance}>
          <Dialog.Portal>
            <Dialog.Overlay className={styles.dialogOverlay} />
            <Dialog.Content
              className={ui.guidance}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (guidanceTrigger.current?.isConnected)
                  guidanceTrigger.current.focus();
                else restoreFocus();
              }}
            >
              <Dialog.Title>
                {unavailable ? 'Let’s reconnect.' : 'Keep your films close.'}
              </Dialog.Title>
              <Dialog.Description>
                {unavailable
                  ? 'We couldn’t confirm your account. Check it again to manage your collections.'
                  : 'Sign in to save films to your private Watchlist, Favorites and Watched collections. Your selection will not be added automatically.'}
              </Dialog.Description>
              {unavailable ? (
                <Button
                  size="context"
                  variant="link"
                  onClick={() => void revalidate()}
                >
                  Check account again
                </Button>
              ) : (
                <Link
                  href={`/login?next=${encodeURIComponent(authReturnDestination('?next=' + encodeURIComponent(window.location.pathname + window.location.search)))}`}
                >
                  Sign in
                </Link>
              )}
              <Dialog.Close>Cancel</Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}
