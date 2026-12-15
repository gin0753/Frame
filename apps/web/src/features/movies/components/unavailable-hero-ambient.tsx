'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import { approvedHomepageUnavailableSilk } from '@/components/visual/cinematic-design-config';
import { useMotionPreference } from '@/state/motion-preference';
import styles from './homepage-unavailable.module.css';

const Silk = dynamic(() => import('@/components/visual/gallery-vendor/Silk'), {
  ssr: false,
});
class RendererBoundary extends Component<
  { children: ReactNode; fail: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.fail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
export function UnavailableHeroAmbient() {
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>(
    'loading',
  );
  const { disabled } = useMotionPreference();
  const activity = useAmbientActivity(root, false, disabled);
  const mount = activity.mount && status !== 'fallback';
  useEffect(() => {
    const element = layer.current;
    if (!element || !mount) return;
    const check = () => {
      const canvas = element.querySelector('canvas');
      if (canvas?.dataset.galleryReady === 'true') setStatus('ready');
      if (canvas?.dataset.galleryFailed) setStatus('fallback');
    };
    const lost = (event: Event) => {
      event.preventDefault();
      setStatus('fallback');
    };
    const observer = new MutationObserver(check);
    observer.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-gallery-ready', 'data-gallery-failed'],
    });
    element.addEventListener('webglcontextlost', lost, true);
    const timer = activity.running
      ? window.setTimeout(
          () =>
            setStatus((current) =>
              current === 'loading' ? 'fallback' : current,
            ),
          10000,
        )
      : undefined;
    check();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      element.removeEventListener('webglcontextlost', lost, true);
    };
  }, [mount, activity.running]);
  return (
    <div
      ref={root}
      className={styles.ambient}
      aria-hidden="true"
      data-home-atmosphere="amethyst"
      data-status={activity.staticOnly ? 'static' : status}
    >
      <div
        ref={layer}
        className={styles.layer}
        style={{
          filter: `saturate(${approvedHomepageUnavailableSilk.saturation})`,
          opacity: status === 'ready' && mount ? 1 : 0,
        }}
      >
        {mount && (
          <RendererBoundary fail={() => setStatus('fallback')}>
            <Silk
              scale={1}
              speed={5}
              color="#5227FF"
              sheen={0.5 * approvedHomepageUnavailableSilk.highlights}
              intro={false}
              mouseInteraction={false}
              clickRipple={false}
              paused={!activity.running}
            />
          </RendererBoundary>
        )}
      </div>
    </div>
  );
}
