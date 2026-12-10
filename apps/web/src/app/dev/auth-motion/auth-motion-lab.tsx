'use client';

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { AdvancedOverlay } from './advanced-overlay';
import styles from './auth-motion.module.css';

type Mode = 'login' | 'register';
type Candidate = 'css' | 'motion' | 'advanced';
type Field = 'displayName' | 'email' | 'password';
type Draft = Record<Field, string>;
const media = '(prefers-reduced-motion: reduce)';
const systemSnapshot = () => window.matchMedia(media).matches;
const serverSnapshot = () => true;

export function AuthMotionLab() {
  const [mode, setMode] = useState<Mode>('login');
  const [candidate, setCandidate] = useState<Candidate>('css');
  const [curve, setCurve] = useState<'baseline' | 'candidate'>('candidate');
  const [override, setOverride] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<Field | null>(null);
  const subscribe = useCallback((notify: () => void) => {
    const query = window.matchMedia(media);
    const onChange = () => {
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement &&
        stageRef.current?.contains(active)
      ) {
        pendingFocus.current = active.name as Field;
      }
      notify();
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  const systemReduced = useSyncExternalStore(
    subscribe,
    systemSnapshot,
    serverSnapshot,
  );
  const reduced = override || systemReduced;
  const [drafts, setDrafts] = useState<Record<Mode, Draft>>({
    login: { displayName: '', email: '', password: '' },
    register: { displayName: '', email: '', password: '' },
  });
  useLayoutEffect(() => {
    if (pendingFocus.current) {
      const inputs = stageRef.current?.querySelectorAll<HTMLInputElement>(
        'input[name=' + pendingFocus.current + ']',
      );
      Array.from(inputs ?? [])
        .find((input) => !input.closest('[inert]'))
        ?.focus();
      pendingFocus.current = null;
    }
  }, [candidate, reduced, systemReduced]);
  const rememberFocus = () => {
    const active = document.activeElement;
    pendingFocus.current =
      active instanceof HTMLInputElement && stageRef.current?.contains(active)
        ? (active.name as Field)
        : null;
  };
  const changeField = (field: Field, value: string) =>
    setDrafts((previous) => ({
      ...previous,
      [mode]: { ...previous[mode], [field]: value },
    }));
  const register = mode === 'register';
  const panel = (kind: 'visual' | 'form', children: React.ReactNode) => {
    const className = `${styles.panel} ${kind === 'visual' ? styles.visual : styles.formPanel}`;
    const x = register ? (kind === 'visual' ? '81.818%' : '-122.222%') : '0%';
    return candidate === 'motion' ? (
      <motion.section
        key={`${kind}-${reduced}`}
        className={className}
        initial={false}
        animate={{ x }}
        transition={{ duration: reduced ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.section>
    ) : (
      <section className={`${className} ${styles.cssPanel}`}>
        {children}
      </section>
    );
  };
  return (
    <>
      <header className={styles.intro}>
        <div>
          <p className={styles.eyebrow}>THE AUTHENTICATION LAB / 01</p>
          <h1>
            A little motion.
            <br />
            <em>A lasting impression.</em>
          </h1>
        </div>
        <p>
          One cinematic stage, two ways to move. Explore the transition before
          it finds its way into FRAME.
        </p>
      </header>
      <div className={styles.toolbar} aria-label="Motion laboratory controls">
        <fieldset>
          <legend>ENGINE</legend>
          {(['css', 'motion', 'advanced'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={candidate === value}
              onPointerDown={rememberFocus}
              onKeyDown={() => {
                pendingFocus.current = null;
              }}
              onClick={() => {
                if (value === candidate) pendingFocus.current = null;
                else setCandidate(value);
              }}
            >
              {value === 'css'
                ? 'CSS only'
                : value === 'motion'
                  ? 'Motion for React'
                  : 'Advanced Overlay'}
            </button>
          ))}
        </fieldset>
        {candidate === 'advanced' && (
          <fieldset>
            <legend>CONTENT CURVE</legend>
            {(['baseline', 'candidate'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={curve === value}
                onClick={() => setCurve(value)}
              >
                {value === 'baseline' ? 'Baseline' : 'Refined'}
              </button>
            ))}
          </fieldset>
        )}
        <fieldset>
          <legend>SCENE</legend>
          {(['login', 'register'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
            >
              {value === 'login' ? 'Login' : 'Register'}
            </button>
          ))}
        </fieldset>
        <label className={styles.reduce}>
          <input
            type="checkbox"
            checked={override}
            onChange={(event) => setOverride(event.target.checked)}
          />{' '}
          Reduce motion {systemReduced ? '(system on)' : ''}
        </label>
      </div>
      <div ref={stageRef}>
        {candidate === 'advanced' ? (
          <AdvancedOverlay
            mode={mode}
            reduced={reduced}
            curve={curve}
            drafts={drafts}
            onMode={setMode}
            onField={(draftMode, field, value) =>
              setDrafts((previous) => ({
                ...previous,
                [draftMode]: { ...previous[draftMode], [field]: value },
              }))
            }
          />
        ) : (
          <div
            className={styles.stage}
            data-mode={mode}
            data-reduced={reduced}
            data-system-reduced={systemReduced}
            data-engine={candidate}
          >
            {panel(
              'visual',
              <>
                <div className={styles.light} aria-hidden="true" />
                <div className={styles.visualTop}>
                  <span>
                    FRAME<span className={styles.dot}>.</span>
                  </span>
                  <span>YOUR WINDOW TO CINEMA</span>
                </div>
                <div
                  key={mode}
                  className={`${styles.visualCopy} ${styles.copyEnter}`}
                >
                  <p className={styles.eyebrow}>
                    A DIFFERENT KIND OF DISCOVERY
                  </p>
                  <h2>
                    {register ? (
                      <>
                        A world of stories
                        <br />
                        <em>awaits.</em>
                      </>
                    ) : (
                      <>
                        See cinema
                        <br />
                        <em>differently.</em>
                      </>
                    )}
                  </h2>
                  <p>
                    {register
                      ? 'Make space for the films you have yet to find.'
                      : 'Return to the stories that stay with you.'}
                  </p>
                </div>
                <div className={styles.visualBottom}>
                  <span>CURATED FOR THE CURIOUS</span>
                  <span>01 / 02</span>
                </div>
              </>,
            )}
            {panel(
              'form',
              <div className={styles.formInner}>
                <p className={styles.eyebrow}>YOUR FRAME ACCOUNT</p>
                <div key={mode} className={styles.copyEnter}>
                  <h2>{register ? 'Create your account' : 'Welcome back'}</h2>
                  <p className={styles.formLead}>
                    {register
                      ? 'Your next favourite film is waiting.'
                      : 'Sign in and pick up where you left off.'}
                  </p>
                </div>
                <form onSubmit={(event) => event.preventDefault()}>
                  {register && (
                    <label>
                      Display name
                      <input
                        name="displayName"
                        type="text"
                        autoComplete="off"
                        value={drafts[mode].displayName}
                        onChange={(event) =>
                          changeField('displayName', event.target.value)
                        }
                        placeholder="How should we call you?"
                      />
                    </label>
                  )}
                  <label>
                    Email address
                    <input
                      name="email"
                      type="email"
                      autoComplete="off"
                      value={drafts[mode].email}
                      onChange={(event) =>
                        changeField('email', event.target.value)
                      }
                      placeholder="you@example.com"
                    />
                  </label>
                  <label>
                    Password
                    <input
                      name="password"
                      type="password"
                      autoComplete="off"
                      value={drafts[mode].password}
                      onChange={(event) =>
                        changeField('password', event.target.value)
                      }
                      placeholder="Enter your password"
                    />
                  </label>
                  <Button type="button" className={styles.submit}>
                    {register ? 'Create account' : 'Sign in'}{' '}
                    <span aria-hidden="true">&rarr;</span>
                  </Button>
                </form>
                <p className={styles.switch}>
                  {register ? 'Already have an account?' : 'New to FRAME?'}{' '}
                  <button
                    type="button"
                    onClick={() => setMode(register ? 'login' : 'register')}
                  >
                    {register ? 'Sign in' : 'Create an account'}{' '}
                    <span aria-hidden="true">&rarr;</span>
                  </button>
                </p>
                <p className={styles.disclaimer}>
                  DEMONSTRATION ONLY · NO ACCOUNT ACTIONS
                </p>
              </div>,
            )}
          </div>
        )}
      </div>
      <div className={styles.notes}>
        <p>
          <strong>Try the transition.</strong> Switch scenes repeatedly while
          the panels are moving to test reversal.
        </p>
        <p>
          Resize your browser to compare desktop and mobile. System
          reduced-motion preferences are always respected.
        </p>
      </div>
    </>
  );
}
