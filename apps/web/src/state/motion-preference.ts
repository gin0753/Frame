'use client';

import { useEffect } from 'react';
import { useAppDispatch, useAppSelector } from './hooks';
import { motionChanged, motionLoaded } from './store';

export function useMotionPreference() {
  const disabled = useAppSelector((state) => state.preferences.motionDisabled);
  const dispatch = useAppDispatch();
  useEffect(() => {
    const read = () => {
      try {
        dispatch(
          motionLoaded(
            localStorage.getItem('frame.background-motion') === 'off',
          ),
        );
      } catch {
        dispatch(motionLoaded(undefined));
      }
    };
    read();
    window.addEventListener('storage', read);
    window.addEventListener('frame-motion-change', read);
    return () => {
      window.removeEventListener('storage', read);
      window.removeEventListener('frame-motion-change', read);
    };
  }, [dispatch]);
  return {
    disabled,
    toggle: () => {
      dispatch(motionChanged(!disabled));
      try {
        localStorage.setItem(
          'frame.background-motion',
          disabled ? 'on' : 'off',
        );
        window.dispatchEvent(new Event('frame-motion-change'));
      } catch {
        /* Redux retains this visit's preference. */
      }
    },
  };
}
