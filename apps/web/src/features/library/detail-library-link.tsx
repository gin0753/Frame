'use client';
import Link from 'next/link';
import { Library } from 'lucide-react';
import { useAuth } from '../auth/provider';

export function DetailLibraryLink() {
  const { state } = useAuth();
  if (state.status !== 'authenticated') return null;
  return (
    <Link href="/library" aria-label="My library">
      <Library aria-hidden="true" />
    </Link>
  );
}
