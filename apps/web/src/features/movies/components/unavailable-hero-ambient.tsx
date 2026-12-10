'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './homepage-unavailable.module.css';

const Silk = dynamic(() => import('@/components/visual/gallery-vendor/Silk'), {
  ssr: false,
});

export function UnavailableHeroAmbient() {
  const root = useRef<HTMLDivElement>(null);
  const [lost, setLost] = useState(false);
  const activity = useAmbientActivity(root, false, false);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onLost = (event: Event) => {
      event.preventDefault();
      setLost(true);
    };
    element.addEventListener('webglcontextlost', onLost, true);
    return () => element.removeEventListener('webglcontextlost', onLost, true);
  }, []);

  return (
    <div ref={root} className={styles.ambient} aria-hidden="true">
      {activity.running && !lost && (
        <Silk
          scale={1}
          speed={5}
          color="#5227FF"
          intro={false}
          mouseInteraction={false}
          clickRipple={false}
        />
      )}
    </div>
  );
}
