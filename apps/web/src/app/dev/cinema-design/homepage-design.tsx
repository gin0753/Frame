'use client';

import { useEffect, useState } from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { SectionState } from '@/features/movies/components/homepage-sections';
import { CinemaAtmosphere } from './cinema-atmosphere';
import { StudyLinks } from './study-links';
import { StudyRange } from './study-range';
import { mutedPurpleSilk, originalPurpleSilk } from './ambient-study-config';
import unavailable from '@/features/movies/components/homepage-unavailable.module.css';
import styles from './cinema-design.module.css';

export function HomepageDesign() {
  const [variant, setVariant] = useState('refined');
  const [settings, setSettings] = useState(mutedPurpleSilk);
  const [quiet, setQuiet] = useState(false);
  const [clean, setClean] = useState(false);
  const refined = variant === 'refined';
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setClean((current) => !current);
      }
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, []);
  return (
    <div className={styles.homeStudy} data-home-variant={variant}>
      <Header />
      <main id="main">
        <section
          id="discover"
          className={`cinema-hero ${styles.homeHero}`}
          aria-labelledby="home-study-heading"
        >
          <CinemaAtmosphere
            mode="purple-silk"
            compact={false}
            quiet={quiet}
            purpleSilk={refined ? settings : originalPurpleSilk}
          />
          <div className={unavailable.shade} aria-hidden="true" />
          <div className="hero-content container-shell">
            <p className="hero-kicker">THE FRAME EDIT</p>
            <h1 id="home-study-heading">
              {refined ? (
                <>
                  A moment <em>between stories.</em>
                </>
              ) : (
                'A moment between stories.'
              )}
            </h1>
            <p className="hero-overview">
              The featured film is temporarily unavailable. Please check back
              soon.
            </p>
          </div>
        </section>
        <SectionState id="trending" title="Trending Now" unavailable />
        <SectionState id="films" title="Popular Films" unavailable />
      </main>
      <Footer homeHref="/#discover" />
      <aside
        className={styles.dock}
        aria-label="Homepage atmosphere controls"
        hidden={clean}
      >
        <div className={styles.dockHeading}>HOMEPAGE · UNAVAILABLE STUDY</div>
        <StudyLinks />
        <label>
          Purple Silk variant
          <select
            value={variant}
            onChange={(event) => setVariant(event.target.value)}
          >
            <option value="original">Original purple Silk</option>
            <option value="refined">Refined Amethyst Silk · approved</option>
          </select>
        </label>
        {refined && (
          <>
            <StudyRange
              label="Color saturation"
              value={settings.saturation}
              min={0.7}
              max={0.8}
              onChange={(saturation) =>
                setSettings((current) => ({ ...current, saturation }))
              }
            />
            <StudyRange
              label="Highlight intensity"
              value={settings.highlights}
              min={0.85}
              max={0.9}
              step={0.005}
              onChange={(highlights) =>
                setSettings((current) => ({ ...current, highlights }))
              }
            />
            <button onClick={() => setSettings(mutedPurpleSilk)}>
              Reset muted Silk
            </button>
          </>
        )}
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={quiet}
            onChange={(event) => setQuiet(event.target.checked)}
          />
          Preview static fallback
        </label>
        <button onClick={() => setClean(true)}>
          Clean view · Alt+D to restore
        </button>
        <details>
          <summary>Comparison &amp; provenance</summary>
          <p>
            Original uses the production purple Silk calibration. The comparison
            retains scale 1, speed 5 and direction, reduces saturation by 25%,
            and reduces native sheen strength by 12.5%. Highlight percentages
            describe the renderer parameter, not measured display luminance.
          </p>
          <p>
            Existing React Bits port, MIT + Commons Clause notice and
            shader-provenance production gate retained. No new shader, asset,
            provider request or production behavior.
          </p>
        </details>
      </aside>
    </div>
  );
}
