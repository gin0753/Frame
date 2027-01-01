'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import { LogOut, Settings, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/provider';
import styles from './header-account.module.css';
import { Avatar } from '@/components/identity/avatar';

export function useHeaderAccount() {
  const { state, logout, revalidate } = useAuth();
  const [pending, setPending] = useState<'logout' | 'retry' | null>(null);
  const [failure, setFailure] = useState<{
    userId: string;
    message: string;
  } | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const focusSignIn = useRef(false);
  const desktopSignInRef = useRef<HTMLAnchorElement>(null);
  const mobileSignInRef = useRef<HTMLAnchorElement>(null);
  const recoveryRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (state.status === 'unauthenticated' && !pending && focusSignIn.current) {
      focusSignIn.current = false;
      (mobileSignInRef.current ?? desktopSignInRef.current)?.focus();
    }
  }, [state.status, pending]);
  const signOut = async () => {
    if (busy.current || state.status !== 'authenticated') return;
    busy.current = true;
    setPending('logout');
    setFailure(null);
    try {
      await logout();
      focusSignIn.current = true;
    } catch {
      if (mounted.current)
        setFailure({
          userId: state.user.id,
          message: 'We could not log you out. Please try again.',
        });
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  };
  const retry = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending('retry');
    try {
      await revalidate();
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  };
  const error =
    failure &&
    state.status === 'authenticated' &&
    failure.userId === state.user.id
      ? failure.message
      : null;
  return {
    state,
    pending,
    error,
    signOut,
    retry,
    desktopSignInRef,
    mobileSignInRef,
    recoveryRef,
  };
}
type Account = ReturnType<typeof useHeaderAccount>;

export function DesktopAccount({
  account,
  signInHref = '/login',
  className,
  sidebar = false,
}: {
  account: Account;
  signInHref?: string;
  className?: string;
  sidebar?: boolean;
}) {
  const { state, pending, error, desktopSignInRef, recoveryRef } = account;
  return (
    <div
      className={`${styles.desktop} ${sidebar ? styles.sidebar : ''} ${className ?? ''}`}
    >
      {state.status === 'unauthenticated' ? (
        <Button variant="header" size="icon" asChild>
          <Link href={signInHref} aria-label="Sign in" ref={desktopSignInRef}>
            <UserRound aria-hidden="true" />
          </Link>
        </Button>
      ) : state.status === 'authenticated' ? (
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <Button variant="header" size="icon" aria-label="Open account menu">
              <Avatar
                name={state.user.displayName}
                avatarUrl={state.user.avatarUrl}
                small
              />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className={styles.menu}
              aria-label="Account"
              align="end"
              side={sidebar ? 'right' : 'bottom'}
              sideOffset={10}
              onCloseAutoFocus={(event) => {
                const destination =
                  desktopSignInRef.current ?? recoveryRef.current;
                if (destination) {
                  event.preventDefault();
                  destination.focus();
                }
              }}
            >
              <DropdownMenu.Label className={styles.identity}>
                <span>{state.user.displayName}</span>
                <span>{state.user.email}</span>
              </DropdownMenu.Label>
              <DropdownMenu.Separator className={styles.separator} />
              <DropdownMenu.Item className={styles.item} asChild>
                <Link href="/profile">
                  <UserRound aria-hidden="true" /> My profile
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={styles.item} asChild>
                <Link href="/settings/account">
                  <Settings aria-hidden="true" /> Account settings
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Separator className={styles.separator} />
              <DropdownMenu.Item
                data-account-action="logout"
                className={styles.item}
                disabled={pending !== null}
                onSelect={(event) => {
                  event.preventDefault();
                  void account.signOut();
                }}
              >
                <LogOut aria-hidden="true" />
                {pending === 'logout' ? 'Logging out…' : 'Log out'}
              </DropdownMenu.Item>
              {pending === 'logout' && (
                <p className={styles.feedback} role="status">
                  Logging out…
                </p>
              )}
              {error && (
                <p className={styles.feedback} role="alert">
                  {error}
                </p>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : (
        <>
          <Button
            ref={recoveryRef}
            variant="header"
            size="icon"
            disabled={state.status === 'loading' || pending !== null}
            aria-label={
              state.status === 'loading' || pending
                ? 'Checking account'
                : 'Retry account connection'
            }
            title={
              state.status === 'unavailable'
                ? 'Account connection unavailable. Try again.'
                : 'Checking your account'
            }
            onClick={() => void account.retry()}
          >
            {state.status === 'unavailable' && state.lastVerifiedUser ? (
              <Avatar
                name={state.lastVerifiedUser.displayName}
                avatarUrl={state.lastVerifiedUser.avatarUrl}
                small
              />
            ) : (
              <UserRound aria-hidden="true" />
            )}
          </Button>
          {state.status === 'unavailable' && (
            <span className="sr-only" role="status">
              Account connection unavailable. Try again.
            </span>
          )}
        </>
      )}
    </div>
  );
}

export function SidebarAccount() {
  const account = useHeaderAccount();
  return <DesktopAccount account={account} sidebar />;
}

export function MobileAccount({
  account,
  signInHref = '/login',
}: {
  account: Account;
  signInHref?: string;
}) {
  const { state, pending, error, mobileSignInRef } = account;
  return (
    <div className={styles.mobile}>
      {state.status === 'unauthenticated' ? (
        <Dialog.Close asChild>
          <Link
            href={signInHref}
            className={styles.mobileAction}
            ref={mobileSignInRef}
          >
            <UserRound aria-hidden="true" /> Sign in
          </Link>
        </Dialog.Close>
      ) : state.status === 'authenticated' ? (
        <>
          <Avatar
            name={state.user.displayName}
            avatarUrl={state.user.avatarUrl}
            small
          />
          <div className={styles.identity}>
            <span>{state.user.displayName}</span>
            <span>{state.user.email}</span>
          </div>
          <Dialog.Close asChild>
            <Link href="/profile" className={styles.mobileAction}>
              <UserRound aria-hidden="true" /> My profile
            </Link>
          </Dialog.Close>
          <Dialog.Close asChild>
            <Link href="/settings/account" className={styles.mobileAction}>
              <Settings aria-hidden="true" /> Account settings
            </Link>
          </Dialog.Close>
          <button
            data-account-action="logout"
            type="button"
            className={styles.mobileAction}
            disabled={pending !== null}
            onClick={() => void account.signOut()}
          >
            <LogOut aria-hidden="true" />
            {pending === 'logout' ? 'Logging out…' : 'Log out'}
          </button>
          {pending === 'logout' && (
            <p role="status" className={styles.feedback}>
              Logging out…
            </p>
          )}
          {error && (
            <p role="alert" className={styles.feedback}>
              {error}
            </p>
          )}
        </>
      ) : state.status === 'loading' ? (
        <p role="status" className={styles.feedback}>
          Checking your account…
        </p>
      ) : (
        <>
          {state.lastVerifiedUser && (
            <p className={styles.feedback}>
              Last verified account: {state.lastVerifiedUser.displayName}
            </p>
          )}
          <p className={styles.feedback} role="status">
            Account connection unavailable.
          </p>
          <button
            type="button"
            className={styles.mobileAction}
            disabled={pending !== null}
            onClick={() => void account.retry()}
          >
            {pending ? 'Checking account…' : 'Try again'}
          </button>
        </>
      )}
    </div>
  );
}
