import { AsyncLocalStorage } from 'node:async_hooks';
import { TmdbError } from './tmdb/tmdb.error';

// Transport accounting only: no queue, retries, cache, credentials or user data.
const budget = new AsyncLocalStorage<{ attempts: number; active: number }>();
export function withProviderBudget<T>(work: () => Promise<T>): Promise<T> {
  return budget.run({ attempts: 0, active: 0 }, work);
}
export function takeProviderSlot(): () => void {
  const current = budget.getStore();
  if (!current) return () => {};
  if (current.attempts >= 40 || current.active >= 6)
    throw new TmdbError('CAPACITY');
  current.attempts++;
  current.active++;
  return () => {
    current.active--;
  };
}
