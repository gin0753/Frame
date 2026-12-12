'use client';

import { useState } from 'react';
import {
  approvedPersonalLibrarySideRay,
  type PersonalLibrarySideRayConfig,
} from '@/components/visual/personal-library-side-ray-config';
import styles from './library-design.module.css';

type SideRayTuning = PersonalLibrarySideRayConfig;

export const originalSideRay: SideRayTuning = {
  origin: 'top-right',
  angle: 180 - (2.48 * 180) / Math.PI,
  spread: 2.5,
  falloff: 1.3,
  intensity: 1.1,
  sharpness: 0.5,
  density: 5,
  glow: 1,
  speed: 0.22,
  opacity: 0.55,
  width: 100,
  height: 620,
  x: 0,
  y: 0,
  maskStrength: 1,
  fadeStart: 30,
  followMouse: false,
  mouseInfluence: 0.15,
};

type NumericKey = {
  [K in keyof SideRayTuning]: SideRayTuning[K] extends number ? K : never;
}[keyof SideRayTuning];
const sliders: [NumericKey, string, number, number, number, string][] = [
  ['angle', 'Ray angle below horizontal', 15, 65, 1, '°'],
  ['spread', 'Ray spread', 0.5, 6, 0.1, ''],
  ['falloff', 'Ray reach · distance falloff', 0.2, 3, 0.1, ''],
  ['intensity', 'Ray intensity', 0.3, 5, 0.1, ''],
  ['sharpness', 'Ray edge definition', 0, 1, 0.05, ''],
  ['density', 'Ray separation / density', 1, 30, 1, ''],
  ['glow', 'Source glow', 0, 1.5, 0.05, ''],
  ['speed', 'Ray motion speed', 0, 3, 0.05, ''],
  ['opacity', 'Ray opacity', 0.2, 1, 0.05, ''],
  ['width', 'Ray coverage width', 70, 130, 1, '%'],
  ['height', 'Ray coverage height', 500, 1200, 10, 'px'],
  ['x', 'Source horizontal offset', -250, 250, 10, 'px from right'],
  ['y', 'Source vertical offset', -200, 200, 10, 'px from top'],
  ['maskStrength', 'Ray masking strength', 0, 1, 0.05, ''],
  ['fadeStart', 'Bottom fade begins', 20, 85, 1, '%'],
  ['mouseInfluence', 'Pointer motion amplitude', 0, 0.5, 0.05, ''],
];

export function SideRayControls({
  value,
  onChange,
}: {
  value: SideRayTuning;
  onChange: (value: SideRayTuning) => void;
}) {
  const [copy, setCopy] = useState('');
  return (
    <section className={styles.tuning} aria-label="Side Ray atmosphere tuning">
      <div className={styles.tuningHead}>
        <span>SIDE RAY</span>
        <button
          type="button"
          onClick={() => {
            onChange(approvedPersonalLibrarySideRay);
            setCopy('');
          }}
        >
          Reset Side Ray
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                JSON.stringify(value, null, 2),
              );
              setCopy('Side Ray configuration copied.');
            } catch {
              setCopy('Copy unavailable. Select the configuration below.');
            }
          }}
        >
          Copy Side Ray configuration
        </button>
      </div>
      <label className={styles.cellComparison}>
        Light source edge
        <select
          value={value.origin}
          onChange={(e) =>
            onChange({
              ...value,
              origin: e.target.value as SideRayTuning['origin'],
            })
          }
        >
          <option value="top-right">Upper-right</option>
          <option value="right">Right edge</option>
        </select>
      </label>
      <label className={styles.cellComparison}>
        Pointer-responsive direction
        <input
          type="checkbox"
          checked={value.followMouse}
          onChange={(e) =>
            onChange({ ...value, followMouse: e.target.checked })
          }
        />
      </label>
      <div className={styles.tuningGrid}>
        {sliders.map(([key, label, min, max, step, unit]) => (
          <label key={key}>
            {label}{' '}
            <output aria-hidden="true">
              {Number(value[key].toFixed(2))}
              {unit}
            </output>
            <input
              type="range"
              aria-label={label}
              min={min}
              max={max}
              step={step}
              value={value[key]}
              disabled={key === 'mouseInfluence' && !value.followMouse}
              onChange={(e) =>
                onChange({ ...value, [key]: Number(e.target.value) })
              }
            />
          </label>
        ))}
      </div>
      <p>
        Lower falloff extends the rays. Edge definition controls softness.
        Automatic sway is fixed at about ±2° by this renderer; it has no
        independent width-motion control. Pointer amplitude applies only when
        pointer response is enabled.
      </p>
      {copy && <p role="status">{copy}</p>}
      {copy.startsWith('Copy unavailable') && (
        <textarea
          readOnly
          aria-label="Side Ray configuration"
          value={JSON.stringify(value, null, 2)}
        />
      )}
    </section>
  );
}
