'use client';

import { useSyncExternalStore } from 'react';

const subscribe = (notify: () => void) => {
  window.addEventListener('storage', notify);
  window.addEventListener('frame-motion-change', notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener('frame-motion-change', notify);
  };
};
const read = () => {
  try {
    return localStorage.getItem('frame.background-motion') === 'off';
  } catch {
    return false;
  }
};
const serverDisabled = () => true;

/** Reuse the existing Account Settings contract; no study-specific persistence. */
export function useStudyMotionDisabled() {
  return useSyncExternalStore(subscribe, read, serverDisabled);
}
