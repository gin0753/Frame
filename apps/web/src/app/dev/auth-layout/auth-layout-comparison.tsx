'use client';

import { useState } from 'react';
import { AuthShell } from '@/features/auth/auth-shell';
import styles from './auth-layout-comparison.module.css';

export function AuthLayoutComparison() {
  const [layout, setLayout] = useState<'framed' | 'full'>('framed');
  return (
    <>
      <AuthShell comparison={layout} />
      <div
        className={styles.controls}
        aria-label="Development layout comparison"
      >
        <span>DEVELOPMENT / AUTH LAYOUT</span>
        <button
          type="button"
          aria-pressed={layout === 'framed'}
          onClick={() => setLayout('framed')}
        >
          Framed Fit
        </button>
        <button
          type="button"
          aria-pressed={layout === 'full'}
          onClick={() => setLayout('full')}
        >
          Full viewport
        </button>
        <span>Account actions disabled</span>
      </div>
    </>
  );
}
