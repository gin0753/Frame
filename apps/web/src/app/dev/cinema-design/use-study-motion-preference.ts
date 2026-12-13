'use client';

import { useMotionPreference } from '@/state/motion-preference';

/** Reuse the existing Account Settings contract; no study-specific persistence. */
export function useStudyMotionDisabled() {
  return useMotionPreference().disabled;
}
