'use client';
import dynamic from 'next/dynamic';
import { createPortal } from 'react-dom';
import { Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './account-atmosphere.module.css';

const Aurora = dynamic(
  () => import('@/components/visual/ambient-vendor/Aurora'),
  { ssr: false },
);
// Local owner review uses the accepted Aurora. Production activation remains
// gated on Phase E acceptance; production builds keep the static default.
export function AccountAtmosphere({
  paused,
  enhanced = process.env.NODE_ENV === 'development',
  controlHost,
}: {
  paused: boolean;
  enhanced?: boolean;
  controlHost?: HTMLElement | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [disabled, setDisabled] = useState(false),
    [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const activity = useAmbientActivity(root, paused, disabled);
  const onStatus = useCallback(
    (next: 'ready' | 'fallback') => setStatus(next),
    [],
  );
  useEffect(() => {
    const layer = root.current;
    const lost = () => setStatus('fallback');
    layer?.addEventListener('webglcontextlost', lost, true);
    return () => layer?.removeEventListener('webglcontextlost', lost, true);
  }, []);
  useEffect(() => {
    if (!enhanced || !activity.running || status !== 'loading') return;
    const timer = setTimeout(() => setStatus('fallback'), 10000);
    return () => clearTimeout(timer);
  }, [enhanced, activity.running, status]);
  useEffect(() => {
    if (!enhanced || !activity.running || status !== 'ready') return;
    let frame = 0,
      start = performance.now() + 1200,
      count = 0,
      slow = 0;
    const reset = () => {
      start = performance.now() + 1000;
      count = 0;
      slow = 0;
    };
    const sample = (now: number) => {
      if (now >= start) {
        count++;
        const elapsed = now - start;
        if (elapsed >= 2000) {
          slow = elapsed / count > 80 ? slow + 1 : 0;
          if (slow >= 3) {
            setStatus('fallback');
            return;
          }
          start = now;
          count = 0;
        }
      }
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    window.addEventListener('resize', reset);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
      window.removeEventListener('resize', reset);
    };
  }, [enhanced, activity.running, status]);
  // Restore over the full static underlay after motion is re-enabled, matching
  // the accepted prototype rather than inheriting its previous ready state.
  if (activity.staticOnly && status === 'ready') setStatus('loading');
  const render = enhanced && activity.mount && status !== 'fallback';
  return (
    <>
      <div
        ref={root}
        className={`${styles.layer} ${styles.calibrated}`}
        data-status={render && !activity.staticOnly ? status : 'static'}
        data-running={activity.running && enhanced}
        aria-hidden="true"
      >
        <div className={styles.gradient} />
        <div className={styles.secondary} />
        {render && (
          <div className={styles.aurora}>
            <Aurora
              colorStops={[
                '#B39B7B',
                '#B47D50',
                '#805A40',
                '#754E43',
                '#25211F',
              ]}
              amplitude={1.55}
              blend={0.5}
              speed={0.65}
              height={0.63}
              scale={1.7}
              glow={0.85}
              brightness={0.85}
              layers={2}
              opacity={0.53}
              mouseInteraction={false}
              intro={false}
              paused={!activity.running}
              dpr={0.75}
              onStatus={onStatus}
            />
          </div>
        )}
        <div className={styles.readingShade} />
      </div>
      {enhanced &&
        controlHost &&
        createPortal(
          <button
            className={styles.control}
            aria-label="Background motion"
            aria-pressed={
              !disabled && !activity.staticOnly && status !== 'fallback'
            }
            onClick={() => setDisabled((value) => !value)}
          >
            <span className={styles.motionIcon} aria-hidden="true">
              {activity.staticOnly || status === 'fallback' ? (
                <Play size={16} />
              ) : (
                <Pause size={16} />
              )}
            </span>
            <span className={styles.motionLabel}>
              Background motion ·{' '}
              {status === 'fallback'
                ? 'unavailable'
                : activity.staticOnly
                  ? 'off'
                  : 'on'}
            </span>
          </button>,
          controlHost,
        )}
    </>
  );
}
