'use client';

import {
  animate,
  motion,
  useMotionValue,
  useTransform,
  type MotionValue,
} from 'motion/react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import styles from './auth-motion.module.css';
import advanced from './advanced-overlay.module.css';
import {
  boundaryOpacity,
  sceneOffset,
  type HandoffGeometry,
  type HandoffGroup,
} from './boundary-handoff';

type Mode = 'login' | 'register';
type Field = 'displayName' | 'email' | 'password';
type Draft = Record<Field, string>;
type Props = {
  background?: ReactNode | ((progress: MotionValue<number>) => ReactNode);
  visualOnly?: boolean;
  mode: Mode;
  reduced: boolean;
  curve: 'baseline' | 'candidate';
  formGeometry?: 'baseline' | 'viewport' | 'boundary' | 'foreground';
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

function HandoffGroupView({
  children,
  scene,
  group,
  progress,
  geometry,
  enabled,
}: {
  children: ReactNode;
  scene: Mode;
  group: HandoffGroup;
  progress: MotionValue<number>;
  geometry: MotionValue<HandoffGeometry | null>;
  enabled: boolean;
}) {
  const opacity = useTransform(() =>
    boundaryOpacity(progress.get(), geometry.get(), scene, group),
  );
  return (
    <motion.div
      data-handoff-scene={scene}
      data-handoff-group={group}
      style={{ opacity: enabled ? opacity : 1 }}
    >
      {children}
    </motion.div>
  );
}

export function AdvancedOverlay({
  background,
  visualOnly = false,
  mode,
  reduced,
  curve,
  formGeometry = 'baseline',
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
  const foreground = desktop && formGeometry === 'foreground';
  const overlayX = useTransform(progress, [0, 1], ['0%', '81.818%']);
  const formX = useTransform(progress, [0, 1], ['0%', '-122.222%']);
  const lightX = useTransform(progress, [0, 1], ['5%', '-5%']);
  const expansion = useTransform(progress, [0, 0.5, 1], [1, 1.13, 1]);
  // The prototype steers content toward the exposed side of the curtain.
  const formContentX = useTransform(
    progress,
    [0, 0.15, 0.3, 0.5, 0.7, 0.85, 1],
    ['0%', '20%', '90%', '0%', '-55%', '-20%', '0%'],
  );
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
  const foregroundLoginOpacity = useTransform(
    progress,
    [0, 0.42, 0.5, 1],
    [1, 1, 0, 0],
  );
  const foregroundRegisterOpacity = useTransform(
    progress,
    [0, 0.5, 0.58, 1],
    [0, 0, 1, 1],
  );
  const visualCopyOpacity = useTransform(
    progress,
    [0, 0.045, 0.955, 1],
    [1, 0, 0, 1],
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
  const stageRef = useRef<HTMLDivElement>(null);
  const visualRef = useRef<HTMLElement>(null);
  const formPanelRef = useRef<HTMLElement>(null);
  const handoffGeometry = useMotionValue<HandoffGeometry | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  const previousMode = useRef(mode);

  useEffect(() => {
    const stage = stageRef.current;
    const visual = visualRef.current;
    const panel = formPanelRef.current;
    if (formGeometry !== 'boundary' || !desktop || !stage || !visual || !panel)
      return;
    let active = true;
    const groups = Array.from(
      panel.querySelectorAll<HTMLElement>('[data-handoff-group]'),
    );
    const measure = () => {
      if (!active) return;
      const panelRect = panel.getBoundingClientRect();
      const data = {} as HandoffGeometry['bounds'];
      for (const scene of scenes) {
        data[scene] = {} as HandoffGeometry['bounds'][Mode];
        for (const group of ['heading', 'controls', 'secondary'] as const) {
          const el = groups.find(
            (node) =>
              node.dataset.handoffScene === scene &&
              node.dataset.handoffGroup === group,
          );
          if (!el) return;
          let left = Infinity;
          let right = -Infinity;
          if (group === 'controls') {
            const rect = el.getBoundingClientRect();
            left = rect.left;
            right = rect.right;
          } else {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              if (!walker.currentNode.textContent?.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(walker.currentNode);
              for (const rect of range.getClientRects()) {
                if (rect.width > 0) {
                  left = Math.min(left, rect.left);
                  right = Math.max(right, rect.right);
                }
              }
            }
          }
          if (!Number.isFinite(left) || !Number.isFinite(right)) return;
          const offset = panelRect.left + sceneOffset(progress.get(), scene);
          data[scene][group] = [left - offset - 2, right - offset + 2];
        }
      }
      handoffGeometry.set({
        visualLeft: visual.offsetLeft,
        visualWidth: visual.offsetWidth,
        formLeft: panel.offsetLeft,
        formWidth: panel.offsetWidth,
        bounds: data,
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    groups.forEach((group) => observer.observe(group));
    document.fonts.ready.then(measure);
    measure();
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [desktop, formGeometry, handoffGeometry, progress]);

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
      ease: foreground ? [0.42, 0, 0.58, 1] : [0.22, 1, 0.36, 1],
      onComplete: () => {
        if (id === generation.current) setTravelling(false);
      },
    });
    return () => {
      ++generation.current;
      animation.stop();
    };
  }, [mode, reduced, desktop, progress, foreground]);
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
  const visualCta = (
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
              x: foreground ? 0 : sceneStyle(scene).x,
              opacity: foreground
                ? Number(mode === scene)
                : desktop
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
  );
  return (
    <div
      ref={stageRef}
      className={`${styles.stage} ${advanced.stage}`}
      data-mode={mode}
      data-travelling={travelling}
      data-engine="advanced"
      data-curve={curve}
      data-reduced={reduced}
      data-form-geometry={formGeometry}
    >
      <motion.section
        ref={visualRef}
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
          {typeof background === 'function' ? background(progress) : background}
        </motion.div>
        <motion.div
          className={styles.visualTop}
          style={{ opacity: foreground ? visualCopyOpacity : 1 }}
        >
          <span>
            FRAME<span className={styles.dot}>.</span>
          </span>
          <span>YOUR WINDOW TO CINEMA</span>
        </motion.div>
        <motion.div
          className={`${styles.visualCopy} ${advanced.copy}`}
          style={{ opacity: foreground ? visualCopyOpacity : 1 }}
        >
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
          {!foreground && visualCta}
        </motion.div>
        <motion.div
          className={styles.visualBottom}
          style={{ opacity: foreground ? visualCopyOpacity : 1 }}
        >
          <span>CURATED FOR THE CURIOUS</span>
          <span>01 / 02</span>
        </motion.div>
      </motion.section>
      {foreground && (
        <motion.div className={advanced.rail} style={{ x: overlayX }}>
          {visualCta}
        </motion.div>
      )}
      <motion.section
        ref={formPanelRef}
        className={`${styles.panel} ${styles.formPanel} ${advanced.formPanel} ${foreground ? advanced.foregroundForm : ''}`}
        style={{ x: desktop ? formX : 0 }}
      >
        <motion.div
          ref={formRef}
          className={`${styles.formInner} ${advanced.sceneStack}`}
          style={{
            x: desktop && formGeometry === 'viewport' ? formContentX : 0,
          }}
        >
          {scenes.map((scene) => {
            const register = scene === 'register';
            const inactive = travelling || mode !== scene;
            return (
              <motion.div
                key={scene}
                className={advanced.formScene}
                style={
                  foreground
                    ? {
                        ...sceneStyle(scene),
                        opacity:
                          scene === 'login'
                            ? foregroundLoginOpacity
                            : foregroundRegisterOpacity,
                      }
                    : sceneStyle(scene)
                }
                inert={inactive || undefined}
                aria-hidden={inactive || undefined}
              >
                <HandoffGroupView
                  scene={scene}
                  group="heading"
                  progress={progress}
                  geometry={handoffGeometry}
                  enabled={desktop && formGeometry === 'boundary'}
                >
                  <p className={styles.eyebrow}>YOUR FRAME ACCOUNT</p>
                  <h2>{register ? 'Create your account' : 'Welcome back'}</h2>
                  <p className={styles.formLead}>
                    {register
                      ? 'Your next favourite film is waiting.'
                      : 'Sign in and pick up where you left off.'}
                  </p>
                </HandoffGroupView>
                <HandoffGroupView
                  scene={scene}
                  group="controls"
                  progress={progress}
                  geometry={handoffGeometry}
                  enabled={desktop && formGeometry === 'boundary'}
                >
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
                        onChange={(e) =>
                          onField(scene, 'email', e.target.value)
                        }
                        placeholder="you@example.com"
                      />
                    </label>
                    <label>
                      Password
                      <input
                        name="password"
                        type="password"
                        disabled={visualOnly}
                        autoComplete="off"
                        value={drafts[scene].password}
                        onChange={(e) =>
                          onField(scene, 'password', e.target.value)
                        }
                        placeholder={
                          visualOnly
                            ? 'Disabled in visual lab'
                            : 'Enter your password'
                        }
                      />
                    </label>
                    <Button type="button" className={styles.submit}>
                      {register ? 'Create account' : 'Sign in'}{' '}
                      <span aria-hidden="true">→</span>
                    </Button>
                  </form>
                </HandoffGroupView>
                <HandoffGroupView
                  scene={scene}
                  group="secondary"
                  progress={progress}
                  geometry={handoffGeometry}
                  enabled={desktop && formGeometry === 'boundary'}
                >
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
                </HandoffGroupView>
              </motion.div>
            );
          })}
        </motion.div>
      </motion.section>
    </div>
  );
}
