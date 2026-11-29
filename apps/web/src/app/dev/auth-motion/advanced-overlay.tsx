'use client';

import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import styles from './auth-motion.module.css';
import advanced from './advanced-overlay.module.css';

type Mode = 'login' | 'register';
type Field = 'displayName' | 'email' | 'password';
type Draft = Record<Field, string>;
type Props = {
  mode: Mode;
  reduced: boolean;
  curve: 'baseline' | 'candidate';
  drafts: Record<Mode, Draft>;
  onField: (mode: Mode, field: Field, value: string) => void;
  onMode: (mode: Mode) => void;
};
const query = '(min-width: 1024px)';
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const desktopSnapshot = () => window.matchMedia(query).matches;
const serverSnapshot = () => false;
const scenes: Mode[] = ['login', 'register'];

export function AdvancedOverlay({
  mode,
  reduced,
  curve,
  drafts,
  onField,
  onMode,
}: Props) {
  const desktop = useSyncExternalStore(
    subscribe,
    desktopSnapshot,
    serverSnapshot,
  );
  const progress = useMotionValue(mode === 'register' ? 1 : 0);
  const overlayX = useTransform(progress, [0, 1], ['0%', '81.818%']);
  const formX = useTransform(progress, [0, 1], ['0%', '-122.222%']);
  const lightX = useTransform(progress, [0, 1], ['5%', '-5%']);
  const expansion = useTransform(progress, [0, 0.5, 1], [1, 1.13, 1]);
  const loginOpacity = useTransform(
    progress,
    [0, 0.32, 0.46, 1],
    [1, 0.4, 0, 0],
  );
  const registerOpacity = useTransform(
    progress,
    [0, 0.54, 0.68, 1],
    [0, 0, 0.4, 1],
  );
  const candidateLoginOpacity = useTransform(
    progress,
    [0, 0.34, 0.5, 1],
    [1, 0.4, 0, 0],
  );
  const candidateRegisterOpacity = useTransform(
    progress,
    [0, 0.5, 0.66, 1],
    [0, 0, 0.4, 1],
  );
  const loginLabelOpacity = useTransform(progress, [0, 0.5, 1], [1, 0, 0]);
  const registerLabelOpacity = useTransform(progress, [0, 0.5, 1], [0, 0, 1]);
  const loginX = useTransform(
    progress,
    [0, 0.46, 1],
    ['0px', '-16px', '-16px'],
  );
  const registerX = useTransform(
    progress,
    [0, 0.54, 1],
    ['16px', '16px', '0px'],
  );
  const [travelling, setTravelling] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  const previousMode = useRef(mode);

  /* eslint-disable react-hooks/set-state-in-effect */
  useLayoutEffect(() => {
    const generation = run;
    const id = ++generation.current;
    const target = mode === 'register' ? 1 : 0;
    if (
      previousMode.current !== mode &&
      formRef.current?.contains(document.activeElement)
    )
      buttonRef.current?.focus();
    previousMode.current = mode;
    const remaining = Math.abs(progress.get() - target);
    if (reduced || !desktop || remaining < 0.001) {
      progress.set(target);
      setTravelling(false);
      return;
    }
    setTravelling(true);
    const animation = animate(progress, target, {
      duration: 0.82 * remaining,
      ease: [0.22, 1, 0.36, 1],
      onComplete: () => {
        if (id === generation.current) setTravelling(false);
      },
    });
    return () => {
      ++generation.current;
      animation.stop();
    };
  }, [mode, reduced, desktop, progress]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const next = mode === 'login' ? 'register' : 'login';
  const sceneStyle = (scene: Mode) => ({
    opacity: desktop
      ? scene === 'login'
        ? curve === 'baseline'
          ? loginOpacity
          : candidateLoginOpacity
        : curve === 'baseline'
          ? registerOpacity
          : candidateRegisterOpacity
      : mode === scene
        ? 1
        : 0,
    x: desktop ? (scene === 'login' ? loginX : registerX) : 0,
  });
  return (
    <div
      className={`${styles.stage} ${advanced.stage}`}
      data-mode={mode}
      data-travelling={travelling}
      data-engine="advanced"
      data-curve={curve}
      data-reduced={reduced}
    >
      <motion.section
        className={`${styles.panel} ${styles.visual} ${advanced.visual}`}
        style={{ x: desktop ? overlayX : 0 }}
      >
        <motion.div
          className={advanced.surface}
          style={{
            scaleX: desktop ? expansion : 1,
            transformOrigin: 'center center',
          }}
          aria-hidden="true"
        >
          <motion.div
            className={`${styles.light} ${advanced.light}`}
            style={{ x: desktop ? lightX : 0 }}
          />
        </motion.div>
        <div className={styles.visualTop}>
          <span>
            FRAME<span className={styles.dot}>.</span>
          </span>
          <span>YOUR WINDOW TO CINEMA</span>
        </div>
        <div className={`${styles.visualCopy} ${advanced.copy}`}>
          <div className={advanced.sceneStack}>
            {scenes.map((scene) => (
              <motion.div
                key={scene}
                className={advanced.visualScene}
                style={sceneStyle(scene)}
                aria-hidden={mode !== scene}
              >
                <p className={styles.eyebrow}>A DIFFERENT KIND OF DISCOVERY</p>
                <h2>
                  {scene === 'register' ? (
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
                  {scene === 'register'
                    ? 'Make space for the films you have yet to find.'
                    : 'Return to the stories that stay with you.'}
                </p>
              </motion.div>
            ))}
          </div>
          <button
            ref={buttonRef}
            type="button"
            className={advanced.cta}
            onClick={() => onMode(next)}
            aria-label={next === 'register' ? 'Create an account' : 'Sign in'}
          >
            <motion.span
              className={advanced.outline}
              style={{ scaleX: desktop ? expansion : 1 }}
              aria-hidden="true"
            />
            <span className={advanced.ctaLabels} aria-hidden="true">
              {scenes.map((scene) => (
                <motion.span
                  key={scene}
                  style={{
                    ...sceneStyle(scene),
                    opacity: desktop
                      ? scene === 'login'
                        ? loginLabelOpacity
                        : registerLabelOpacity
                      : mode === scene
                        ? 1
                        : 0,
                  }}
                >
                  {scene === 'login' ? 'Create an account' : 'Sign in'} {'→'}
                </motion.span>
              ))}
            </span>
          </button>
        </div>
        <div className={styles.visualBottom}>
          <span>CURATED FOR THE CURIOUS</span>
          <span>01 / 02</span>
        </div>
      </motion.section>
      <motion.section
        className={`${styles.panel} ${styles.formPanel} ${advanced.formPanel}`}
        style={{ x: desktop ? formX : 0 }}
      >
        <div
          ref={formRef}
          className={`${styles.formInner} ${advanced.sceneStack}`}
        >
          {scenes.map((scene) => {
            const register = scene === 'register';
            const inactive = travelling || mode !== scene;
            return (
              <motion.div
                key={scene}
                className={advanced.formScene}
                style={sceneStyle(scene)}
                inert={inactive || undefined}
                aria-hidden={inactive || undefined}
              >
                <p className={styles.eyebrow}>YOUR FRAME ACCOUNT</p>
                <h2>{register ? 'Create your account' : 'Welcome back'}</h2>
                <p className={styles.formLead}>
                  {register
                    ? 'Your next favourite film is waiting.'
                    : 'Sign in and pick up where you left off.'}
                </p>
                <form onSubmit={(event) => event.preventDefault()}>
                  {register && (
                    <label>
                      Display name
                      <input
                        name="displayName"
                        autoComplete="off"
                        value={drafts[scene].displayName}
                        onChange={(e) =>
                          onField(scene, 'displayName', e.target.value)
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
                      value={drafts[scene].email}
                      onChange={(e) => onField(scene, 'email', e.target.value)}
                      placeholder="you@example.com"
                    />
                  </label>
                  <label>
                    Password
                    <input
                      name="password"
                      type="password"
                      autoComplete="off"
                      value={drafts[scene].password}
                      onChange={(e) =>
                        onField(scene, 'password', e.target.value)
                      }
                      placeholder="Enter your password"
                    />
                  </label>
                  <Button type="button" className={styles.submit}>
                    {register ? 'Create account' : 'Sign in'}{' '}
                    <span aria-hidden="true">→</span>
                  </Button>
                </form>
                <p className={styles.switch}>
                  {register ? 'Already have an account?' : 'New to FRAME?'}{' '}
                  <button type="button" onClick={() => onMode(next)}>
                    {register ? 'Sign in' : 'Create an account'}{' '}
                    <span aria-hidden="true">→</span>
                  </button>
                </p>
                <p className={styles.disclaimer}>
                  DEMONSTRATION ONLY · NO ACCOUNT ACTIONS
                </p>
              </motion.div>
            );
          })}
        </div>
      </motion.section>
    </div>
  );
}
