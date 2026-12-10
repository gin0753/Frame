'use client';
import { useState, useSyncExternalStore } from 'react';
import { AdvancedOverlay } from '../auth-motion/advanced-overlay';
import { AmbientEffect, groups, type Candidate } from './ambient-effect';
import { SceneAmbient, type SceneMode, type FlowMode } from './scene-ambient';
import motionStyles from '../auth-motion/auth-motion.module.css';
import styles from './auth-ambient.module.css';

type Mode = 'login' | 'register';
type Field = 'displayName' | 'email' | 'password';
type Draft = Record<Field, string>;
const empty = (): Record<Mode, Draft> => ({
  login: { displayName: '', email: '', password: '' },
  register: { displayName: '', email: '', password: '' },
});
const subscribe = (notify: () => void) => {
  const m = window.matchMedia('(prefers-reduced-motion: reduce)');
  m.addEventListener('change', notify);
  return () => m.removeEventListener('change', notify);
};
const snapshot = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const serverSnapshot = () => true;
export function AuthAmbientLab() {
  const [candidate, setCandidate] = useState<
    Candidate | 'None / Current Gradient'
  >('None / Current Gradient');
  const [mode, setMode] = useState<Mode>('login');
  const [drafts, setDrafts] = useState(empty);
  const [preview, setPreview] = useState(false);
  const [starfield, setStarfield] = useState(true);
  const [scene, setScene] = useState<SceneMode>('single');
  const [flow, setFlow] = useState<FlowMode>('directional');
  const [formGeometry, setFormGeometry] = useState<
    'baseline' | 'viewport' | 'boundary' | 'foreground'
  >('baseline');
  const reduced = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return (
    <main id="main" className={`${motionStyles.page} ${styles.page}`}>
      <div className={motionStyles.top}>
        <span className={motionStyles.brand}>
          FRAME<span>.</span>
        </span>
        <span>DEVELOPMENT / AMBIENT STUDY</span>
      </div>
      <div className={styles.controls}>
        <label>
          Curtain{' '}
          <select
            value={formGeometry}
            onChange={(e) =>
              setFormGeometry(e.target.value as typeof formGeometry)
            }
          >
            <option value="baseline">Refined baseline</option>
            <option value="viewport">Geometry prototype</option>
            <option value="boundary">Boundary-aware handoff</option>
            <option value="foreground">Foreground Form Stage</option>
          </select>
        </label>
        <label>
          Background{' '}
          <select
            value={candidate}
            onChange={(e) => setCandidate(e.target.value as typeof candidate)}
          >
            <option>None / Current Gradient</option>
            {groups.map((group) => (
              <optgroup key={group.name} label={group.name}>
                {group.effects.map((effect) => (
                  <option key={effect}>{effect}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Scene{' '}
          <select
            value={scene}
            onChange={(e) => setScene(e.target.value as SceneMode)}
          >
            <option value="single">Single background</option>
            <option value="dual-ogl">Dual OGL</option>
            <option value="veil">OGL + Dark Veil</option>
            <option value="soft-aurora">OGL + Soft Aurora</option>
          </select>
        </label>
        {(scene !== 'single' ||
          candidate === 'V3-B — Directed Nebula Flow') && (
          <label>
            Flow{' '}
            <select
              value={flow}
              onChange={(e) => setFlow(e.target.value as FlowMode)}
            >
              <option value="directional">Directional Flow</option>
              <option value="orbital">Off-center Orbital Flow</option>
            </select>
          </label>
        )}
        {(scene !== 'single' ||
          candidate === 'V3-B — Directed Nebula Flow') && (
          <button
            type="button"
            aria-pressed={starfield}
            onClick={() => setStarfield(!starfield)}
          >
            Starfield: {starfield ? 'On' : 'Off'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
        >
          Play {mode === 'login' ? 'forward / Register' : 'reverse / Login'}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setDrafts(empty());
            setCandidate('None / Current Gradient');
            setStarfield(true);
            setScene('single');
            setFlow('directional');
            setFormGeometry('baseline');
          }}
        >
          Reset comparison
        </button>
        <button
          type="button"
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          {preview ? 'Show controls' : 'Distraction-free preview'}
        </button>
        <span role="status">
          {reduced
            ? 'Reduced motion: static gradient'
            : 'Visual only · do not enter real credentials'}
        </span>
      </div>
      {preview && (
        <button
          className={styles.restore}
          type="button"
          onClick={() => setPreview(false)}
        >
          Show controls
        </button>
      )}
      <div className={preview ? styles.preview : undefined}>
        <AdvancedOverlay
          mode={mode}
          onMode={setMode}
          reduced={reduced}
          curve="candidate"
          formGeometry={formGeometry}
          drafts={drafts}
          visualOnly
          onField={(scene, field, value) =>
            setDrafts((previous) => ({
              ...previous,
              [scene]: { ...previous[scene], [field]: value },
            }))
          }
          background={(progress) =>
            scene !== 'single' ||
            (candidate === 'V3-B — Directed Nebula Flow' &&
              flow === 'orbital') ? (
              <SceneAmbient
                key={scene + flow}
                progress={progress}
                scene={scene}
                flow={flow}
                starfield={starfield}
                mode={mode}
              />
            ) : candidate === 'None / Current Gradient' ? null : (
              <AmbientEffect
                key={candidate}
                candidate={candidate}
                starfield={starfield}
              />
            )
          }
        />
      </div>
    </main>
  );
}
