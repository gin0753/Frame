import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AuthAmbientLab } from './auth-ambient-lab';

vi.mock('./ambient-effect', () => ({
  groups: [
    {
      name: 'Atmospheric',
      effects: ['V2-B Cinematic Flow', 'V3-B — Directed Nebula Flow'],
    },
  ],
  AmbientEffect: ({
    candidate,
    starfield,
  }: {
    candidate: string;
    starfield: boolean;
  }) => (
    <canvas
      data-testid="ambient"
      data-candidate={candidate}
      data-starfield={String(starfield)}
    />
  ),
}));
vi.mock('./scene-ambient', () => ({
  SceneAmbient: ({ scene, flow }: { scene: string; flow: string }) => (
    <canvas data-testid="scene" data-scene={scene} data-flow={flow} />
  ),
}));
vi.mock('../auth-motion/advanced-overlay', () => ({
  AdvancedOverlay: ({
    background,
    mode,
    onMode,
    formGeometry,
  }: {
    background: (progress: { get: () => number }) => React.ReactNode;
    mode: string;
    onMode: (value: string) => void;
    formGeometry: string;
  }) => (
    <div data-testid="overlay" data-form-geometry={formGeometry}>
      {background({ get: () => (mode === 'register' ? 1 : 0) })}
      <button onClick={() => onMode(mode === 'login' ? 'register' : 'login')}>
        Switch scene
      </button>
    </div>
  ),
}));
it('keeps the selected background canvas mounted when the scene changes', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  try {
    render(<AuthAmbientLab />);
    expect(screen.getByTestId('overlay')).toHaveAttribute(
      'data-form-geometry',
      'baseline',
    );
    fireEvent.change(screen.getByLabelText('Curtain'), {
      target: { value: 'viewport' },
    });
    expect(screen.getByTestId('overlay')).toHaveAttribute(
      'data-form-geometry',
      'viewport',
    );
    fireEvent.change(screen.getByLabelText('Curtain'), {
      target: { value: 'boundary' },
    });
    expect(screen.getByTestId('overlay')).toHaveAttribute(
      'data-form-geometry',
      'boundary',
    );
    fireEvent.change(screen.getByLabelText('Curtain'), {
      target: { value: 'foreground' },
    });
    expect(screen.getByTestId('overlay')).toHaveAttribute(
      'data-form-geometry',
      'foreground',
    );
    fireEvent.change(screen.getByLabelText('Background'), {
      target: { value: 'V3-B — Directed Nebula Flow' },
    });
    const canvas = screen.getByTestId('ambient');
    expect(canvas.getAttribute('data-candidate')).toBe(
      'V3-B — Directed Nebula Flow',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Starfield: On' }));
    expect(screen.getByTestId('ambient')).toBe(canvas);
    expect(canvas.getAttribute('data-starfield')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Switch scene' }));
    expect(screen.getByTestId('ambient')).toBe(canvas);
    fireEvent.change(screen.getByLabelText('Scene'), {
      target: { value: 'dual-ogl' },
    });
    fireEvent.change(screen.getByLabelText('Flow'), {
      target: { value: 'orbital' },
    });
    expect(screen.getByTestId('scene').getAttribute('data-scene')).toBe(
      'dual-ogl',
    );
    expect(screen.getByTestId('scene').getAttribute('data-flow')).toBe(
      'orbital',
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
