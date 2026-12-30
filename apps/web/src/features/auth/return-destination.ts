import { validatedAuthDestination } from '@frame/contracts';

/** Only validated FRAME browsing views are accepted; no mutation intent is retained. */
export function authReturnDestination(search: string): string {
  const values = new URLSearchParams(search).getAll('next');
  return values.length === 1
    ? (validatedAuthDestination(values[0]) ?? '/')
    : '/';
}
