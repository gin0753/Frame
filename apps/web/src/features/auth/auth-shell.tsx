'use client';

import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import {
  startTransition,
  useCallback,
  Suspense,
  useEffect,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  googleOAuthErrorSchema,
  loginRequestSchema,
  registerRequestSchema,
} from '@frame/contracts';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { AuthError, authClient } from './client';
import { GoogleAuthentication } from './google-authentication';
import { AuthAmbient } from './auth-ambient';
import { useAuth } from './provider';
import { authReturnDestination } from './return-destination';
import styles from './auth-shell.module.css';
import { useAppDispatch } from '@/state/hooks';
import { registrationEmailRemembered } from '@/state/feedback';

type Mode = 'login' | 'register';
type Field = 'displayName' | 'email' | 'password';
type Draft = Record<Field, string>;
type FieldErrors = Partial<Record<Field, string>>;
type Feedback = {
  fields: FieldErrors;
  message?: string;
};
const query = '(min-width: 1024px)';
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const desktopSnapshot = () => window.matchMedia(query).matches;
const serverSnapshot = () => true;
const motionQuery = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (notify: () => void) => {
  const m = window.matchMedia(motionQuery);
  m.addEventListener('change', notify);
  return () => m.removeEventListener('change', notify);
};
const motionSnapshot = () => window.matchMedia(motionQuery).matches;
const motionServerSnapshot = () => true;
const scenes: Mode[] = ['login', 'register'];
type OAuthError = (typeof googleOAuthErrorSchema.options)[number];
const oauthMessages: Record<OAuthError, string> = {
  oauth_cancelled: 'Google sign-in was cancelled. You can try again anytime.',
  oauth_expired: 'Your sign-in request is no longer valid. Please try again.',
  oauth_conflict:
    'An account with this email already exists. Please use your existing sign-in method.',
  oauth_failed:
    "We couldn't sign you in with Google. Please try again or use another sign-in method.",
  oauth_unavailable:
    'Google sign-in is temporarily unavailable. Please try again later.',
};

function OAuthFeedbackListener({
  onError,
}: {
  onError: (error: OAuthError | undefined) => void;
}) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const cleaned = useRef<string | null>(null);
  useEffect(() => {
    const read = () => {
      const url = new URL(window.location.href);
      const values = url.searchParams.getAll('error');
      const parsed =
        values.length === 1
          ? googleOAuthErrorSchema.safeParse(values[0])
          : null;
      if (parsed?.success) {
        url.searchParams.delete('error');
        cleaned.current = `${url.pathname}${url.search}`;
        onError(parsed.data);
        window.history.replaceState(
          window.history.state,
          '',
          `${url.pathname}${url.search}${url.hash}`,
        );
      } else if (cleaned.current !== `${url.pathname}${url.search}`) {
        cleaned.current = null;
        onError(undefined);
      }
    };
    read();
  }, [pathname, search, onError]);
  return null;
}

export function AuthShell({
  comparison,
}: { comparison?: 'framed' | 'full' } = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { state: authState, login, register, revalidate } = useAuth();
  const [googleAvailable, setGoogleAvailable] = useState<boolean | null>(null);
  const [oauthError, setOauthError] = useState<OAuthError>();
  const oauthFailure = useRef(false);
  const receiveOAuthError = useCallback((error: OAuthError | undefined) => {
    // Update synchronously before the listener removes the query parameter.
    // An older session must never turn a callback failure into navigation.
    oauthFailure.current = error !== undefined;
    setOauthError(error);
  }, []);
  useEffect(() => {
    const onPopState = () => {
      const url = new URL(window.location.href);
      const values = url.searchParams.getAll('error');
      const parsed =
        values.length === 1
          ? googleOAuthErrorSchema.safeParse(values[0])
          : null;
      if (parsed?.success) {
        url.searchParams.delete('error');
        window.history.replaceState(
          window.history.state,
          '',
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
      receiveOAuthError(parsed?.success ? parsed.data : undefined);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [receiveOAuthError]);
  useEffect(() => {
    if (comparison) return;
    const controller = new AbortController();
    void authClient
      .googleAvailability(controller.signal)
      .then((available) => {
        if (!controller.signal.aborted) setGoogleAvailable(available);
      })
      .catch(() => {
        if (!controller.signal.aborted) setGoogleAvailable(false);
      });
    return () => controller.abort();
  }, [comparison]);
  const [comparisonMode, setComparisonMode] = useState<Mode>('login');
  const routeMode: Mode = comparison
    ? comparisonMode
    : pathname === '/register'
      ? 'register'
      : 'login';
  // Preview the requested scene while App Router commits the canonical URL.
  const [mode, requestMode] = useOptimistic(routeMode);
  const reduced = useSyncExternalStore(
    subscribeMotion,
    motionSnapshot,
    motionServerSnapshot,
  );
  const [drafts, setDrafts] = useState<Record<Mode, Draft>>({
    login: { displayName: '', email: '', password: '' },
    register: { displayName: '', email: '', password: '' },
  });
  const [feedback, setFeedback] = useState<Record<Mode, Feedback>>({
    login: { fields: {} },
    register: { fields: {} },
  });
  const [pending, setPending] = useState<Mode | null>(null);
  const pendingRef = useRef(false);
  const mounted = useRef(false);
  const sceneRevision = useRef(0);
  const modeRef = useRef(mode);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (
      !comparison &&
      authState.status === 'authenticated' &&
      !oauthFailure.current &&
      !new URLSearchParams(window.location.search).has('error')
    )
      router.replace(authReturnDestination(window.location.search));
  }, [authState.status, router, comparison, oauthError]);
  const onField = (scene: Mode, field: Field, value: string) => {
    setFeedback((previous) => ({
      ...previous,
      [scene]: {
        ...previous[scene],
        message: undefined,
        fields: { ...previous[scene].fields, [field]: undefined },
      },
    }));
    setDrafts((previous) => ({
      ...previous,
      [scene]: { ...previous[scene], [field]: value },
    }));
  };
  const submit = async (
    scene: Mode,
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const form = event.currentTarget;
    setOauthError(undefined);
    if (
      pendingRef.current ||
      (!comparison && authState.status !== 'unauthenticated')
    )
      return;
    // A new explicit credential attempt can succeed independently of the
    // failed OAuth flow. Merely discovering an old session cannot clear it.
    oauthFailure.current = false;
    const draft = drafts[scene];
    const parsed =
      scene === 'register'
        ? registerRequestSchema.safeParse({
            email: draft.email,
            displayName: draft.displayName,
            next: authReturnDestination(window.location.search),
          })
        : loginRequestSchema.safeParse({
            email: draft.email,
            password: draft.password,
          });
    if (!parsed.success) {
      const fields: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field;
        if (!fields[field])
          fields[field] =
            field === 'email'
              ? 'Enter a valid email address.'
              : field === 'displayName'
                ? 'Enter a display name of at most 100 characters.'
                : 'Enter a valid password of 1–128 characters (up to 512 UTF-8 bytes).';
      }
      setFeedback((previous) => ({ ...previous, [scene]: { fields } }));
      const first = (['displayName', 'email', 'password'] as Field[]).find(
        (field) => fields[field],
      );
      if (first)
        event.currentTarget
          .querySelector<HTMLInputElement>(`input[name="${first}"]`)
          ?.focus();
      return;
    }
    if (comparison) return;
    pendingRef.current = true;
    setPending(scene);
    setFeedback((previous) => ({ ...previous, [scene]: { fields: {} } }));
    const revision = sceneRevision.current;
    try {
      if (scene === 'register')
        await register(
          registerRequestSchema.parse({
            email: draft.email,
            displayName: draft.displayName,
            next: authReturnDestination(window.location.search),
          }),
        );
      else
        await login(
          loginRequestSchema.parse({
            email: draft.email,
            password: draft.password,
          }),
        );
    } catch (error) {
      if (
        mounted.current &&
        modeRef.current === scene &&
        sceneRevision.current === revision
      ) {
        const kind = error instanceof AuthError ? error.kind : 'server';
        if (
          scene === 'register' &&
          kind === 'conflict' &&
          error instanceof AuthError &&
          error.code === 'EMAIL_ALREADY_REGISTERED'
        ) {
          setFeedback((previous) => ({
            ...previous,
            register: {
              fields: { email: 'This email is already registered.' },
            },
          }));
          form.querySelector<HTMLInputElement>('input[name="email"]')?.focus();
          return;
        }
        if (kind === 'verification-pending') {
          dispatch(registrationEmailRemembered(parsed.data.email));
          router.push(
            error instanceof AuthError && error.transaction
              ? `/check-email?transaction=${encodeURIComponent(error.transaction)}`
              : '/check-email',
          );
          return;
        }
        const message =
          kind === 'unauthenticated'
            ? 'Email or password is incorrect.'
            : kind === 'conflict'
              ? 'We could not complete this request. Try signing in or resetting your password.'
              : kind === 'validation'
                ? 'We could not validate these details. Please check them and try again.'
                : kind === 'rate-limited'
                  ? 'Too many attempts. Please wait and try again.'
                  : kind === 'forbidden'
                    ? 'This request could not be completed. Please try again.'
                    : 'The service is unavailable right now. Please try again.';
        setFeedback((previous) => ({
          ...previous,
          [scene]: { fields: {}, message },
        }));
      }
    } finally {
      pendingRef.current = false;
      if (mounted.current) setPending(null);
    }
  };
  const onMode = (scene: Mode) => {
    setOauthError(undefined);
    if (comparison) {
      setComparisonMode(scene);
      return;
    }
    startTransition(() => {
      requestMode(scene);
      const destination = authReturnDestination(window.location.search);
      const suffix =
        destination === '/' ? '' : `?next=${encodeURIComponent(destination)}`;
      router.push(`${scene === 'register' ? '/register' : '/login'}${suffix}`);
    });
  };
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
    modeRef.current = mode;
    const generation = run;
    const id = ++generation.current;
    const target = mode === 'register' ? 1 : 0;
    if (
      previousMode.current !== mode &&
      formRef.current?.contains(document.activeElement)
    )
      buttonRef.current?.focus();
    if (previousMode.current !== mode) sceneRevision.current++;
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
        ? candidateLoginOpacity
        : candidateRegisterOpacity
      : mode === scene
        ? 1
        : 0,
    x: desktop ? (scene === 'login' ? loginX : registerX) : 0,
  });
  return (
    <main id="main" className={styles.page} data-layout={comparison ?? 'full'}>
      {!comparison && (
        <Suspense fallback={null}>
          <OAuthFeedbackListener onError={receiveOAuthError} />
        </Suspense>
      )}
      <div className={styles.top}>
        <Link href="/#top" className={styles.brand}>
          FRAME<span>.</span>
        </Link>
        <span>YOUR WINDOW TO CINEMA</span>
      </div>
      <div className={styles.stage} data-mode={mode}>
        <motion.section
          className={`${styles.panel} ${styles.visual}`}
          style={{ x: desktop ? overlayX : 0 }}
        >
          <motion.div
            className={styles.surface}
            style={{
              scaleX: desktop ? expansion : 1,
              transformOrigin: 'center center',
            }}
            aria-hidden="true"
          >
            <motion.div
              className={styles.light}
              style={{ x: desktop ? lightX : 0 }}
            />
            <AuthAmbient
              progress={progress}
              mode={mode}
              travelling={travelling}
            />
          </motion.div>
          <div className={styles.visualTop}>
            <span>
              FRAME<span className={styles.dot}>.</span>
            </span>
            <span>YOUR WINDOW TO CINEMA</span>
          </div>
          <div className={`${styles.visualCopy} ${styles.copy}`}>
            <div className={styles.sceneStack}>
              {scenes.map((scene) => (
                <motion.div
                  key={scene}
                  className={styles.visualScene}
                  data-scene={scene}
                  style={sceneStyle(scene)}
                  aria-hidden={mode !== scene}
                >
                  <p className={styles.eyebrow}>
                    A DIFFERENT KIND OF DISCOVERY
                  </p>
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
            <Button
              variant="secondary"
              size="context"
              ref={buttonRef}
              type="button"
              className={`${styles.cta} border-0! bg-transparent!`}
              onClick={() => onMode(next)}
              aria-label={next === 'register' ? 'Create an account' : 'Sign in'}
            >
              <motion.span
                className={styles.outline}
                style={{ scaleX: desktop ? expansion : 1 }}
                aria-hidden="true"
              />
              <span className={styles.ctaLabels} aria-hidden="true">
                {scenes.map((scene) => (
                  <motion.span
                    key={scene}
                    data-scene={scene}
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
            </Button>
          </div>
          <div className={styles.visualBottom}>
            <span>CURATED FOR THE CURIOUS</span>
          </div>
        </motion.section>
        <motion.section
          className={`${styles.panel} ${styles.formPanel}`}
          style={{ x: desktop ? formX : 0 }}
        >
          <div
            ref={formRef}
            className={`${styles.formInner} ${styles.sceneStack}`}
          >
            {scenes.map((scene) => {
              const register = scene === 'register';
              const inactive =
                travelling || mode !== scene || mode !== routeMode;
              return (
                <motion.div
                  key={scene}
                  className={styles.formScene}
                  data-scene={scene}
                  style={sceneStyle(scene)}
                  inert={inactive || undefined}
                  aria-hidden={inactive || undefined}
                >
                  <p className={styles.eyebrow}>YOUR FRAME ACCOUNT</p>
                  <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
                  <p className={styles.formLead}>
                    {register
                      ? 'Verify your email, then choose your password.'
                      : 'Sign in and pick up where you left off.'}
                  </p>
                  {mode === scene && oauthError && (
                    <p
                      className={styles.oauthFeedback}
                      role={
                        oauthError === 'oauth_cancelled' ? 'status' : 'alert'
                      }
                    >
                      {oauthMessages[oauthError]}
                    </p>
                  )}
                  <Suspense fallback={null}>
                    <GoogleAuthentication
                      source={scene}
                      available={comparison ? false : googleAvailable}
                      onNavigate={() => setOauthError(undefined)}
                    />
                  </Suspense>
                  <form
                    noValidate
                    className={
                      !comparison && googleAvailable !== false
                        ? styles.googleForm
                        : undefined
                    }
                    onSubmit={(event) => void submit(scene, event)}
                    aria-busy={pending === scene}
                  >
                    {register && (
                      <div className={styles.field}>
                        <label>
                          Display name
                          <input
                            name="displayName"
                            required
                            aria-invalid={!!feedback[scene].fields.displayName}
                            aria-describedby={
                              feedback[scene].fields.displayName
                                ? `${scene}-displayName-error`
                                : undefined
                            }
                            autoComplete="nickname"
                            value={drafts[scene].displayName}
                            onChange={(e) =>
                              onField(scene, 'displayName', e.target.value)
                            }
                            placeholder="How should we call you?"
                          />
                        </label>
                        {feedback[scene].fields.displayName && (
                          <span
                            className={styles.fieldError}
                            id={`${scene}-displayName-error`}
                          >
                            {feedback[scene].fields.displayName}
                          </span>
                        )}
                      </div>
                    )}
                    <div className={styles.field}>
                      <label>
                        Email address
                        <input
                          name="email"
                          type="email"
                          required
                          aria-invalid={!!feedback[scene].fields.email}
                          aria-describedby={
                            feedback[scene].fields.email
                              ? `${scene}-email-error`
                              : undefined
                          }
                          autoComplete="email"
                          value={drafts[scene].email}
                          onChange={(e) =>
                            onField(scene, 'email', e.target.value)
                          }
                          placeholder="you@example.com"
                        />
                      </label>
                      {feedback[scene].fields.email && (
                        <span
                          className={styles.fieldError}
                          id={`${scene}-email-error`}
                          role="alert"
                        >
                          {feedback[scene].fields.email}
                        </span>
                      )}
                    </div>
                    {!register && (
                      <div className={styles.field}>
                        <div className={styles.passwordLabel}>
                          <label htmlFor={`${scene}-password`}>Password</label>
                          <Link
                            href="/forgot-password"
                            className={styles.forgot}
                          >
                            Forgot password?
                          </Link>
                        </div>
                        <input
                          id={`${scene}-password`}
                          name="password"
                          type="password"
                          required
                          aria-invalid={!!feedback[scene].fields.password}
                          aria-describedby={
                            feedback[scene].fields.password
                              ? `${scene}-password-error`
                              : undefined
                          }
                          autoComplete="current-password"
                          value={drafts[scene].password}
                          onChange={(e) =>
                            onField(scene, 'password', e.target.value)
                          }
                          placeholder="Enter your password"
                        />
                        {feedback[scene].fields.password && (
                          <span
                            className={styles.fieldError}
                            id={`${scene}-password-error`}
                          >
                            {feedback[scene].fields.password}
                          </span>
                        )}
                      </div>
                    )}
                    <Button
                      aria-busy={
                        pending === scene ||
                        (!comparison && authState.status === 'loading')
                      }
                      type="submit"
                      disabled={
                        pending !== null ||
                        (!comparison && authState.status !== 'unauthenticated')
                      }
                      className={styles.submit}
                    >
                      {pending === scene
                        ? register
                          ? 'Sending verification link…'
                          : 'Signing in…'
                        : !comparison && authState.status === 'loading'
                          ? 'Checking your account…'
                          : register
                            ? 'Continue with email'
                            : 'Sign in'}{' '}
                      <span aria-hidden="true">→</span>
                    </Button>
                    {!comparison && authState.status === 'loading' && (
                      <span role="status" className="sr-only">
                        Checking your account…
                      </span>
                    )}
                  </form>
                  <div className={styles.formFeedback}>
                    <span
                      className={styles.feedbackSizer}
                      aria-hidden="true"
                      data-reserve="We could not complete this request. Try signing in or resetting your password."
                    />
                    {pending === scene && (
                      <p role="status" className={styles.feedback}>
                        Please wait…
                      </p>
                    )}
                    {feedback[scene].message && (
                      <p role="alert" className={styles.formError}>
                        {feedback[scene].message}
                      </p>
                    )}
                  </div>
                  <p className={styles.switch}>
                    {register ? 'Already have an account?' : 'New to FRAME?'}{' '}
                    <Button
                      size="context"
                      variant="link"
                      type="button"
                      onClick={() => onMode(next)}
                    >
                      {register ? 'Sign in' : 'Create an account'}{' '}
                      <span aria-hidden="true">→</span>
                    </Button>
                  </p>
                  {!comparison && authState.status === 'unavailable' && (
                    <div role="alert" className={styles.disclaimer}>
                      We can’t check your account right now.{' '}
                      <Button
                        size="context"
                        variant="link"
                        type="button"
                        className={styles.retry}
                        onClick={() => void revalidate()}
                      >
                        Try again
                      </Button>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        </motion.section>
      </div>
    </main>
  );
}
