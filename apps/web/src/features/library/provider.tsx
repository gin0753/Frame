'use client';

import { createContext, useContext, useState } from 'react';
import { createMembershipBatcher, type MembershipBatcher } from './batch';

const BatchContext = createContext<MembershipBatcher | null>(null);
/** Provides a one-microtask transport batcher, not a store or query cache. */
export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const [batch] = useState(() => createMembershipBatcher());
  return (
    <BatchContext.Provider value={batch}>{children}</BatchContext.Provider>
  );
}
export function useMembershipBatcher() {
  const batch = useContext(BatchContext);
  if (!batch) throw new Error('Library hooks require LibraryProvider.');
  return batch;
}
export {
  useLibraryMembership,
  useLibraryMemberships,
  useLibraryCollection,
} from './hooks';
