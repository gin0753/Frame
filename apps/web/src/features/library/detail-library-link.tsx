'use client';
import Link from 'next/link';
import type { ComponentProps } from 'react';
import { Library, LockKeyhole } from 'lucide-react';
import { useAuth } from '../auth/provider';
import { Tooltip } from '@/components/ui/tooltip';

export function DetailLibraryLink({
  iconOnly = true,
  className = '',
  ...props
}: Omit<ComponentProps<typeof Link>, 'href' | 'children'> & {
  iconOnly?: boolean;
}) {
  const { state } = useAuth();
  const guest =
    state.status !== 'authenticated' &&
    !(state.status === 'unavailable' && state.lastVerifiedUser);
  const description = 'Sign in to access your personal library.';
  return (
    <Tooltip
      label={guest ? description : 'My Library'}
      side={iconOnly ? 'right' : 'bottom'}
    >
      <Link
        {...props}
        href={guest ? '/login?next=%2Flibrary' : '/library'}
        className={`library-navigation ${className}`}
        data-locked={guest || undefined}
        aria-label={iconOnly ? 'My Library' : undefined}
        aria-description={guest ? description : undefined}
      >
        {iconOnly ? <Library aria-hidden="true" /> : 'My Library'}
        {guest && <LockKeyhole className="library-lock" aria-hidden="true" />}
      </Link>
    </Tooltip>
  );
}
