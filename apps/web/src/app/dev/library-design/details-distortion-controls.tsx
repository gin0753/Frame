'use client';

import { useState } from 'react';
import {
  detailsDistortionPresets,
  recoveryRetention,
  type DetailsDistortionConfig,
} from './details-distortion-config';
import styles from './library-design.module.css';

export type DetailsVariant = 'static' | 'subtle' | 'standard';
export function DetailsDistortionControls({
  variant,
  onVariant,
  value,
  onChange,
  backdrop,
  onBackdrop,
}: {
  variant: DetailsVariant;
  onVariant: (variant: DetailsVariant) => void;
  value: DetailsDistortionConfig;
  onChange: (config: DetailsDistortionConfig) => void;
  backdrop: string;
  onBackdrop: (backdrop: string) => void;
}) {
  const [status, setStatus] = useState('');
  const configuration = JSON.stringify(
    {
      variant,
      backdrop,
      ...value,
      relaxation: recoveryRetention(value.recoveryMs),
      softness: 0.95,
      chroma: 0,
      idle: 0,
      clickRipple: false,
      intro: false,
    },
    null,
    2,
  );
  return (
    <section
      className={`${styles.tuning} ${styles.detailsControls}`}
      aria-label="Movie Details distortion controls"
    >
      <div className={styles.tuningHead}>
        <span>MOVIE DETAILS BACKDROP</span>
        <button
          type="button"
          onClick={() => {
            onChange(
              detailsDistortionPresets[
                variant === 'static' ? 'subtle' : variant
              ],
            );
            setStatus('Defaults restored.');
          }}
        >
          Reset distortion
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(configuration);
              setStatus('Configuration copied.');
            } catch {
              setStatus('Copy unavailable. Select the configuration below.');
            }
          }}
        >
          Copy distortion configuration
        </button>
      </div>
      <div className={styles.tuningGrid}>
        <label>
          Backdrop variant
          <select
            value={variant}
            onChange={(event) => {
              const next = event.target.value as DetailsVariant;
              onVariant(next);
              if (next !== 'static') onChange(detailsDistortionPresets[next]);
              setStatus('');
            }}
          >
            <option value="static">Original Static Backdrop</option>
            <option value="subtle">Subtle Grid Distortion</option>
            <option value="standard">Standard Grid Distortion</option>
          </select>
        </label>
        <label>
          Comparison artwork
          <select
            value={backdrop}
            onChange={(event) => onBackdrop(event.target.value)}
          >
            <option value="selected">Current movie</option>
            <option value="spring">Spring · character</option>
            <option value="charge">Charge · architecture</option>
            <option value="sintel">Sintel · cinematic panorama</option>
            <option value="cosmos-laundromat">
              Cosmos Laundromat · character close-up
            </option>
            <option value="sprite-fright">Sprite Fright · ensemble</option>
            <option value="tears-of-steel">Tears of Steel · city</option>
          </select>
        </label>
        {(
          [
            ['grid', 'Grid density', 4, 100, 1, ' columns'],
            ['strength', 'Distortion strength', 0, 0.3, 0.005, ''],
            [
              'radius',
              'Pointer influence radius',
              0.03,
              0.5,
              0.01,
              ' × image surface width',
            ],
            ['recoveryMs', 'Recovery half-life', 50, 1200, 10, 'ms'],
          ] as const
        ).map(([key, label, min, max, step, unit]) => (
          <label key={key}>
            {label}{' '}
            <output>
              {value[key]}
              {unit}
            </output>
            <input
              type="range"
              aria-label={label}
              aria-valuetext={`${value[key]}${unit}`}
              min={min}
              max={max}
              step={step}
              value={value[key]}
              disabled={variant === 'static'}
              onChange={(event) =>
                onChange({ ...value, [key]: Number(event.target.value) })
              }
            />
          </label>
        ))}
        <label>
          Pointer responsiveness
          <select
            value={value.response}
            disabled={variant === 'static'}
            onChange={(event) =>
              onChange({
                ...value,
                response: event.target
                  .value as DetailsDistortionConfig['response'],
              })
            }
          >
            <option value="off">Off · recover to static</option>
            <option value="drag">Drag · follow pointer</option>
            <option value="push">Push · outward response</option>
            <option value="swirl">Swirl · tangential response</option>
          </select>
        </label>
      </div>
      <p>
        Recovery is the field half-life; lower values settle faster. Radius uses
        the full image surface. Strength controls pointer gain. No idle
        animation or click ripples.
      </p>
      <p role="status">{status}</p>
      {status.startsWith('Copy unavailable') && (
        <textarea
          readOnly
          aria-label="Details distortion configuration"
          value={configuration}
        />
      )}
    </section>
  );
}
