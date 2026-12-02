'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useRef, useState } from 'react';
import { orbitalNebulaFragment } from '@/components/visual/nebula-v3-shader';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import {
  AmbientEffect,
  type Candidate as GalleryCandidate,
} from '../auth-ambient/ambient-effect';
import styles from './unavailable-lab.module.css';

const Nebula = dynamic(
  () =>
    import('@/components/visual/cinematic-ambient-background').then(
      (module) => module.CinematicAmbientBackground,
    ),
  { ssr: false },
);
const SoftAurora = dynamic(
  () => import('@/components/visual/gallery-vendor/SoftAurora'),
  { ssr: false },
);
const SideRays = dynamic(
  () => import('@/components/visual/gallery-vendor/SideRays'),
  { ssr: false },
);
const Silk = dynamic(() => import('@/components/visual/gallery-vendor/Silk'), {
  ssr: false,
});

type Candidate =
  'nebula' | 'aurora' | 'baseline' | Exclude<GalleryCandidate, 'Soft Aurora'>;
type SectionState = 'available' | 'empty' | 'unavailable';
type Visibility = 'original' | 'balanced' | 'subtle';
type SilkPresentation = 'current' | 'official' | 'refined';
type Matrix = {
  hero: SectionState;
  trending: SectionState;
  popular: SectionState;
};
const effectGroups: {
  name: string;
  effects: { value: Candidate; label: string }[];
}[] = [
  {
    name: 'Atmospheric',
    effects: [
      { value: 'nebula', label: 'Cinematic Nebula (orbital)' },
      { value: 'Original OGL', label: 'Original OGL' },
      { value: 'Dark Veil', label: 'Dark Veil' },
      { value: 'Aurora', label: 'Aurora' },
      { value: 'Ghost Fibers', label: 'Ghost Fibers' },
      { value: 'Silk', label: 'Silk' },
      { value: 'aurora', label: 'Soft Aurora (muted)' },
    ],
  },
  {
    name: 'Cosmic & Light',
    effects: [
      'Orb',
      'Light Pillar',
      'Side Rays',
      'Galaxy',
      'Lightning',
      'Magic Rings',
    ].map((value) => ({ value: value as Candidate, label: value })),
  },
  {
    name: 'Content & Interaction',
    effects: ['Grid Distortion', 'Grid Motion', 'Radar'].map((value) => ({
      value: value as Candidate,
      label: value,
    })),
  },
  { name: 'Static', effects: [{ value: 'baseline', label: 'CSS Baseline' }] },
];
const previews = [
  { title: 'Sintel', image: '/images/films/sintel-poster.webp' },
  { title: 'Spring', image: '/images/films/spring-poster.webp' },
  {
    title: 'Tears of Steel',
    image: '/images/films/tears-of-steel-poster.webp',
  },
];
const nebulaSettings = {
  speed: 0.2,
  intensity: 0.55,
  stars: 0.16,
  palette: 'indigo',
} as const;
const nebulaOriginal = {
  ...nebulaSettings,
  speed: 0.35,
  intensity: 0.8,
  stars: 0.35,
} as const;
const nebulaBalanced = {
  ...nebulaSettings,
  intensity: 0.7,
  stars: 0.25,
} as const;

function HeroAmbient({
  candidate,
  visibility,
  silkPresentation,
}: {
  candidate: Candidate;
  visibility: Visibility;
  silkPresentation: SilkPresentation;
}) {
  const root = useRef<HTMLDivElement>(null);
  const activity = useAmbientActivity(root, false, false);
  const [nebulaStatus, setNebulaStatus] = useState<
    'ready' | 'fallback' | 'initializing'
  >('initializing');
  const onStatus = useCallback((status: 'ready' | 'fallback') => {
    setNebulaStatus(status);
  }, []);

  return (
    <div
      ref={root}
      className={styles.ambient}
      aria-hidden="true"
      data-ambient={candidate}
      data-running={activity.running}
    >
      {candidate === 'Silk' && activity.running && (
        <Silk
          scale={1}
          speed={silkPresentation === 'current' ? 1 : 5}
          color={silkPresentation === 'current' ? '#464c85' : '#5227FF'}
          dpr={silkPresentation === 'current' ? 0.75 : undefined}
          intro={silkPresentation === 'official'}
          mouseInteraction={silkPresentation === 'official'}
          clickRipple={silkPresentation === 'official'}
        />
      )}
      {activity.mount &&
        candidate === 'nebula' &&
        nebulaStatus !== 'fallback' && (
          <div className={styles.effect} data-ready={nebulaStatus === 'ready'}>
            <Nebula
              settings={
                visibility === 'original'
                  ? nebulaOriginal
                  : visibility === 'balanced'
                    ? nebulaBalanced
                    : nebulaSettings
              }
              running={activity.running}
              onStatus={onStatus}
              fragmentSource={orbitalNebulaFragment}
            />
          </div>
        )}
      {activity.mount && candidate === 'aurora' && (
        <div className={`${styles.effect} ${styles.aurora}`}>
          <SoftAurora
            color1={visibility === 'original' ? '#f7f7f7' : '#727aa8'}
            color2={visibility === 'original' ? '#e100ff' : '#555078'}
            speed={
              activity.running ? (visibility === 'original' ? 0.3 : 0.18) : 0
            }
            brightness={
              visibility === 'original'
                ? 1
                : visibility === 'balanced'
                  ? 0.85
                  : 0.65
            }
            spectrum={visibility === 'original' ? 1 : 0.45}
            intro={false}
            enableMouseInteraction={false}
            clickPulse={false}
          />
        </div>
      )}
      {candidate === 'Side Rays' &&
        visibility === 'balanced' &&
        activity.mount && (
          <div className={styles.effect}>
            <SideRays
              origin="right"
              spread={3.6}
              intensity={2.3}
              falloff={0.7}
              speed={activity.running ? 0.3 : 0}
              maxDevicePixelRatio={1}
              intro={false}
              followMouse={false}
            />
          </div>
        )}
      {candidate !== 'nebula' &&
        candidate !== 'Silk' &&
        candidate !== 'aurora' &&
        candidate !== 'baseline' &&
        !(candidate === 'Side Rays' && visibility === 'balanced') && (
          <AmbientEffect key={candidate} candidate={candidate} />
        )}
    </div>
  );
}

function Collection({ title, state }: { title: string; state: SectionState }) {
  return (
    <section
      className={`film-section container-shell ${styles.collection}`}
      aria-label={title}
    >
      <div className="rail-heading">
        <h2>{title}</h2>
      </div>
      {state === 'available' ? (
        <div
          className={`${styles.cards} ${title === 'Popular Films' ? styles.posters : ''}`}
        >
          {previews.map((film) => (
            <article className={styles.card} key={film.title}>
              {/* Local mock artwork is used only in the lab's available state. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={film.image} alt="" />
              <p>{film.title}</p>
            </article>
          ))}
        </div>
      ) : (
        <div className={styles.collectionState}>
          <span aria-hidden="true" className={styles.marker} />
          <p>
            {state === 'unavailable'
              ? 'This collection is temporarily unavailable.'
              : 'No films are available in this selection yet.'}
          </p>
        </div>
      )}
    </section>
  );
}

export function HomeUnavailableLab() {
  const [candidate, setCandidate] = useState<Candidate>('nebula');
  const [visibility, setVisibility] = useState<Visibility>('balanced');
  const [silkPresentation, setSilkPresentation] =
    useState<SilkPresentation>('current');
  const [states, setStates] = useState<Matrix>({
    hero: 'unavailable',
    trending: 'unavailable',
    popular: 'unavailable',
  });
  const setSection = (section: keyof Matrix, value: SectionState) =>
    setStates((current) => ({ ...current, [section]: value }));
  return (
    <main id="main" className={styles.page}>
      <div className={styles.toolbar}>
        <Link href="/">FRAME home</Link>
        <span>DEVELOPMENT LAB / UNAVAILABLE STATES</span>
        <label>
          Hero atmosphere{' '}
          <select
            value={candidate}
            onChange={(event) => setCandidate(event.target.value as Candidate)}
          >
            {effectGroups.map((group) => (
              <optgroup key={group.name} label={group.name}>
                {group.effects.map((effect) => (
                  <option key={effect.value} value={effect.value}>
                    {effect.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {candidate === 'Silk' && (
          <label>
            Silk presentation{' '}
            <select
              value={silkPresentation}
              onChange={(event) =>
                setSilkPresentation(event.target.value as SilkPresentation)
              }
            >
              <option value="current">Current Balanced</option>
              <option value="official">Official Reference</option>
              <option value="refined">Refined Cinematic</option>
            </select>
          </label>
        )}
        <label>
          Visibility{' '}
          <select
            value={visibility}
            onChange={(event) =>
              setVisibility(event.target.value as Visibility)
            }
          >
            <option value="original">Original</option>
            <option value="balanced">Balanced</option>
            <option value="subtle">Subtle</option>
          </select>
        </label>
        {(
          [
            ['hero', 'Featured Hero'],
            ['trending', 'Trending Now'],
            ['popular', 'Popular Films'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}{' '}
            <select
              value={states[key]}
              onChange={(event) =>
                setSection(key, event.target.value as SectionState)
              }
            >
              <option value="available">Available</option>
              <option value="empty">Empty</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </label>
        ))}
        <fieldset>
          <legend>Presets</legend>
          <button
            type="button"
            onClick={() =>
              setStates({
                hero: 'available',
                trending: 'available',
                popular: 'available',
              })
            }
          >
            All Available
          </button>
          <button
            type="button"
            onClick={() =>
              setStates({
                hero: 'unavailable',
                trending: 'unavailable',
                popular: 'unavailable',
              })
            }
          >
            All Unavailable
          </button>
          <button
            type="button"
            onClick={() =>
              setStates({
                hero: 'unavailable',
                trending: 'available',
                popular: 'available',
              })
            }
          >
            Hero Unavailable Only
          </button>
          <button
            type="button"
            onClick={() =>
              setStates({
                hero: 'available',
                trending: 'unavailable',
                popular: 'unavailable',
              })
            }
          >
            Collections Unavailable Only
          </button>
        </fieldset>
      </div>
      <section
        className={`cinema-hero ${styles.hero}`}
        aria-labelledby="hero-heading"
        data-visibility={
          states.hero === 'unavailable'
            ? candidate === 'Silk'
              ? 'balanced'
              : visibility
            : undefined
        }
        data-silk={
          candidate === 'Silk' && states.hero === 'unavailable'
            ? silkPresentation
            : undefined
        }
      >
        {states.hero === 'unavailable' ? (
          <HeroAmbient
            key={candidate}
            candidate={candidate}
            visibility={visibility}
            silkPresentation={silkPresentation}
          />
        ) : (
          <div className={styles.ambient} aria-hidden="true">
            {states.hero === 'available' && (
              <div className={styles.featureArtwork} />
            )}
          </div>
        )}
        <div className={styles.shade} aria-hidden="true" />
        <div className="hero-content container-shell">
          <p className="hero-kicker">
            {states.hero === 'available' ? 'FEATURED FILM' : 'THE FRAME EDIT'}
          </p>
          <h1 id="hero-heading">
            {states.hero === 'available'
              ? 'Sintel'
              : states.hero === 'empty'
                ? 'More stories to come.'
                : 'A moment between stories.'}
          </h1>
          <p className="hero-overview">
            {states.hero === 'available'
              ? 'An independent animated short from the Blender open movie project.'
              : states.hero === 'empty'
                ? 'No featured film is available in this selection yet.'
                : 'The featured film is temporarily unavailable. Please check back soon.'}
          </p>
        </div>
      </section>
      <div className="discovery-content">
        <Collection title="Trending Now" state={states.trending} />
        <Collection title="Popular Films" state={states.popular} />
      </div>
    </main>
  );
}
