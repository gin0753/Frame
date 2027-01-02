'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMotionValue } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  emailActionRequestSchema,
  emailAddressRequestSchema,
  registrationCompletionSchema,
  registrationReferenceSchema,
} from '@frame/contracts';
import { Button } from '@/components/ui/button';
import { AuthAmbient } from './auth-ambient';
import { AuthError } from './client';
import { emailClient } from './email-client';
import { useAuth } from './provider';
import { useAppDispatch, useAppSelector } from '@/state/hooks';
import { registrationEmailCleared } from '@/state/feedback';
import styles from './email-experience.module.css';
import shell from './auth-shell.module.css';
import {
  notifyRegistration,
  useRegistrationContinuation,
} from './use-registration-continuation';

type Mode = 'forgot' | 'check' | 'verify' | 'reset';
export function EmailExperience({ mode }: { mode: Mode }) {
  const progress = useMotionValue(0);
  const {
    state: authState,
    revalidate,
    confirmEmailAction,
    completeRegistration,
  } = useAuth();
  const dispatch = useAppDispatch();
  const pendingEmail = useAppSelector(
    (state) => state.feedback.registrationEmail,
  );
  const [available, setAvailable] = useState<boolean | null | 'unavailable'>(
    null,
  );
  const [availabilityAttempt, retryAvailability] = useState(0);
  const [email, setEmail] = useState(() =>
    mode === 'check' ? pendingEmail : '',
  );
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [recoveryNeeded, setRecoveryNeeded] = useState(false);
  const [done, setDone] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState('/');
  const [resent, setResent] = useState(false);
  const [continueHere, setContinueHere] = useState(false);
  const [requestingVerificationLink, setRequestingVerificationLink] =
    useState(false);
  const [checkedCompletion, setCheckedCompletion] = useState('');
  const continuation = useRegistrationContinuation(
    (mode === 'check' || mode === 'verify') &&
      !done &&
      !requestingVerificationLink,
  );
  const verified =
    !requestingVerificationLink && continuation.status?.status === 'verified';
  const setup = verified && (mode === 'check' || continueHere);
  const verificationConfirmed = mode === 'verify' && verified && !continueHere;
  const proof = mode === 'verify' && !verified;
  const completedElsewhere = continuation.status?.status === 'completed';
  const completedTransaction = completedElsewhere
    ? continuation.status?.transaction
    : undefined;
  const completedIdentityMatches =
    authState.status === 'authenticated' &&
    authState.user.id === continuation.status?.userId;
  const pending = useRef(false);
  const token = useRef('');
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const active = useRef(false);
  const action = mode === 'verify' || mode === 'reset' || setup;
  useEffect(() => {
    if (mode === 'verify' && continueHere && setup) first.current?.focus();
  }, [mode, continueHere, setup]);
  useEffect(() => {
    if (!completedTransaction) return;
    let current = true;
    // A receipt is not a session. Recheck the actual cookie once before
    // offering an authenticated continuation in this tab.
    void revalidate().then(() => {
      if (current) setCheckedCompletion(completedTransaction);
    });
    return () => {
      current = false;
    };
  }, [completedTransaction, revalidate]);
  useEffect(() => {
    if (mode === 'check' && pendingEmail) {
      dispatch(registrationEmailCleared());
    }
  }, [dispatch, mode, pendingEmail]);
  useEffect(() => {
    active.current = true;
    if (mode === 'verify' || mode === 'reset') {
      const values = new URLSearchParams(location.hash.slice(1)).getAll(
        'token',
      );
      const value = values.length === 1 ? values[0] : '';
      token.current = /^[A-Za-z0-9_-]{43}$/.test(value) ? value : token.current;
      const references = new URLSearchParams(location.search).getAll(
        'transaction',
      );
      const reference = registrationReferenceSchema.safeParse({
        transaction: references.length === 1 ? references[0] : '',
      });
      // Keep only the non-secret locator for reload reconciliation. Mailbox
      // proof and arbitrary query/fragment data never remain in history.
      history.replaceState(
        history.state,
        '',
        location.pathname +
          (mode === 'verify' && reference.success
            ? `?transaction=${encodeURIComponent(reference.data.transaction)}`
            : ''),
      );
      setHasToken(Boolean(token.current));
    }
    const controller = new AbortController();
    void emailClient
      .available(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setAvailable(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailable('unavailable');
      });
    return () => {
      active.current = false;
      controller.abort();
      request.current?.abort();
    };
  }, [mode, availabilityAttempt]);
  useEffect(() => {
    if (availabilityAttempt > 0 && available === true) first.current?.focus();
    if (availabilityAttempt > 0 && available === false)
      heading.current?.focus();
  }, [available, availabilityAttempt]);
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current || available !== true) return;
    setError('');
    setRecoveryNeeded(false);
    const parsed = setup
      ? registrationCompletionSchema.safeParse({
          transaction: continuation.status?.transaction,
          password,
        })
      : proof
        ? { success: hasToken }
        : action
          ? emailActionRequestSchema.safeParse({
              token: token.current,
              password,
            })
          : emailAddressRequestSchema.safeParse({ email });
    if (!parsed.success || (!proof && action && password !== confirm)) {
      setError(
        action
          ? password !== confirm
            ? 'Your passwords don’t match.'
            : 'Choose a password of 12–128 characters, up to 512 UTF-8 bytes.'
          : 'Enter a valid email address.',
      );
      first.current?.focus();
      return;
    }
    pending.current = true;
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      if (proof) {
        const result = await emailClient.verifyRegistration(
          token.current,
          controller.signal,
        );
        if (!active.current) return;
        continuation.accept(result);
        token.current = '';
        notifyRegistration(result.transaction);
        return;
      }
      let completedRegistration = false;
      if (setup && continuation.status) {
        const next = await completeRegistration(
          continuation.status.transaction,
          password,
        );
        if (!active.current) return;
        setDestination(next);
        completedRegistration = true;
        notifyRegistration(continuation.status.transaction);
      } else if (mode === 'verify' || mode === 'reset')
        completedRegistration = await confirmEmailAction(
          mode,
          token.current,
          password,
        );
      else {
        const result = await emailClient.send(
          mode === 'forgot' ? 'forgot' : 'resend',
          email,
          controller.signal,
          continuation.status?.next,
        );
        if (
          mode === 'check' &&
          result &&
          'transaction' in result &&
          result.transaction
        ) {
          continuation.accept({
            transaction: result.transaction,
            status: 'pending',
            next: continuation.status?.next ?? '/',
          });
        }
        if (mode === 'check') {
          setResent(true);
          setRequestingVerificationLink(false);
        }
      }
      if (!active.current) return;
      setRegistered(completedRegistration);
      if (action) {
        token.current = '';
        setPassword('');
        setConfirm('');
      }
      if (mode !== 'check' || completedRegistration) setDone(true);
      heading.current?.focus();
    } catch (failure) {
      if (!active.current) return;
      setRecoveryNeeded(
        !(failure instanceof AuthError && failure.kind === 'rate-limited'),
      );
      setError(
        failure instanceof AuthError && failure.kind === 'validation'
          ? 'This link is invalid, expired or already used. Request a fresh link below.'
          : failure instanceof AuthError && failure.kind === 'rate-limited'
            ? 'Too many requests. Please wait a minute before trying again.'
            : 'We couldn’t confirm the result. Try signing in or request a fresh link when email is available.',
      );
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  const title = done
    ? action
      ? mode === 'verify' || registered
        ? registered
          ? 'Welcome to FRAME.'
          : 'Your email. Confirmed.'
        : 'A fresh start.'
      : 'Check your inbox.'
    : available === false
      ? 'A moment out of frame.'
      : completedElsewhere
        ? 'Registration complete.'
        : verificationConfirmed
          ? 'Email verified.'
          : mode === 'forgot'
            ? 'Find your way back.'
            : setup
              ? 'Make this space yours.'
              : mode === 'check'
                ? 'Check your inbox.'
                : mode === 'verify'
                  ? 'Make this space yours.'
                  : 'A new way in.';
  return (
    <main id="main" className={shell.page} data-layout="full">
      <header className={shell.top}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Cross the document CSP boundary. */}
        <a href="/#top" aria-label="FRAME home" className={shell.brand}>
          FRAME<span>.</span>
        </a>
        {!(done && registered) && !setup && (
          <a href="/login" className={styles.back}>
            <ArrowLeft size={15} aria-hidden="true" /> Back to sign in
          </a>
        )}
      </header>
      <div className={shell.stage} data-mode="login">
        <aside className={`${shell.panel} ${shell.visual}`} aria-hidden="true">
          <div className={shell.surface}>
            <div className={shell.light} />
            <AuthAmbient progress={progress} mode="login" travelling={false} />
          </div>
          <div className={shell.visualTop}>
            <span>FRAME.</span>
            <span>YOUR WINDOW TO CINEMA</span>
          </div>
          <div className={shell.visualCopy}>
            <p className={shell.eyebrow}>A DIFFERENT KIND OF DISCOVERY</p>
            <h2>
              Your window
              <br />
              to <em>cinema.</em>
            </h2>
            <p>
              A familiar place.
              <br />A story that’s still yours.
            </p>
          </div>
          <div className={shell.visualBottom}>
            <span>CURATED FOR THE CURIOUS</span>
          </div>
        </aside>
        <section
          className={`${shell.panel} ${shell.formPanel}`}
          aria-labelledby="email-heading"
        >
          <div className={`${shell.formInner} ${styles.panel}`}>
            <div className={styles.icon} aria-hidden="true">
              {done || verificationConfirmed || completedElsewhere ? (
                <Check size={23} />
              ) : action ? (
                <ShieldCheck size={23} />
              ) : (
                <Mail size={23} />
              )}
            </div>
            <p className={shell.eyebrow}>
              {done && registered
                ? 'ACCOUNT CREATED'
                : mode === 'verify'
                  ? 'EMAIL VERIFICATION'
                  : mode === 'check'
                    ? 'ONE MORE THING'
                    : 'ACCOUNT RECOVERY'}
            </p>
            <h1 id="email-heading" tabIndex={-1} ref={heading}>
              {title}
            </h1>
            {available === null ? (
              <p role="status">
                <LoadingText>Checking email availability…</LoadingText>
              </p>
            ) : available === 'unavailable' ? (
              <>
                <p role="alert">
                  We couldn’t check email availability. Please try again. No
                  request has been sent.
                </p>
                <Button
                  className={styles.submit}
                  onClick={() => {
                    setAvailable(null);
                    retryAvailability((value) => value + 1);
                  }}
                >
                  Try again
                </Button>
              </>
            ) : available === false ? (
              <>
                <p role="status">
                  Email delivery and recovery aren’t enabled here. No email has
                  been sent. Existing sign-in methods remain available.
                </p>
                <a className={styles.textLink} href="/login">
                  Return to sign in <ArrowRight size={16} />
                </a>
              </>
            ) : completedElsewhere && !done ? (
              <>
                <p role="status">
                  {checkedCompletion !== completedTransaction ? (
                    <LoadingText>Checking your sign-in...</LoadingText>
                  ) : completedIdentityMatches ? (
                    'Your registration is complete. Continue to FRAME in this browser.'
                  ) : (
                    'This registration has already been completed. Sign in with your chosen password to continue.'
                  )}
                </p>
                {checkedCompletion === completedTransaction &&
                  (completedIdentityMatches ? (
                    <Button asChild className={styles.submit}>
                      <a href={continuation.status?.next ?? '/'}>
                        Continue to FRAME{' '}
                        <ArrowRight size={17} aria-hidden="true" />
                      </a>
                    </Button>
                  ) : (
                    <a
                      className={styles.textLink}
                      href={`/login?next=${encodeURIComponent(continuation.status?.next ?? '/')}`}
                    >
                      Continue to sign in <ArrowRight size={16} />
                    </a>
                  ))}
              </>
            ) : verificationConfirmed && !done ? (
              <>
                <p role="status">
                  Return to your original registration tab to set your password,
                  or continue here instead.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  className={styles.submit}
                  onClick={() => setContinueHere(true)}
                >
                  Continue here instead{' '}
                  <ArrowRight size={17} aria-hidden="true" />
                </Button>
              </>
            ) : done ? (
              <>
                <p role="status">
                  {registered
                    ? 'Your email is verified and your account is ready. Your next favourite film awaits.'
                    : action
                      ? 'Your password is saved and existing sessions have been signed out. Sign in with your chosen password.'
                      : mode === 'check'
                        ? 'If this address is eligible and delivery succeeds, a verification link will arrive. Open it to choose your password and complete registration. Check your spam folder, too.'
                        : 'Request received. If this address has an eligible password account and delivery succeeds, a secure link will arrive. Delivery is not confirmed here. Google accounts should continue with Google. Check your spam folder, too.'}
                </p>
                {registered ? (
                  <Button asChild className={styles.submit}>
                    <a href={destination}>
                      Start exploring{' '}
                      <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  </Button>
                ) : action ? (
                  <a className={styles.textLink} href="/login">
                    Continue to sign in <ArrowRight size={16} />
                  </a>
                ) : (
                  <form onSubmit={submit} noValidate aria-busy={busy}>
                    <Button
                      type="submit"
                      variant="link"
                      size="context"
                      className={styles.textLink}
                      aria-busy={busy}
                      disabled={busy}
                    >
                      Request another link{' '}
                      <ArrowRight size={16} aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="link"
                      size="context"
                      className={styles.textLink}
                      disabled={busy}
                      onClick={() => {
                        setError('');
                        setDone(false);
                        requestAnimationFrame(() => first.current?.focus());
                      }}
                    >
                      Use another email address
                    </Button>
                    <p
                      role={error ? 'alert' : undefined}
                      className={styles.error}
                    >
                      <span
                        className={styles.errorSizer}
                        aria-hidden="true"
                        data-reserve="We couldn’t confirm the result. Try signing in or request a fresh link when email is available."
                      />
                      <span>{error}</span>
                    </p>
                  </form>
                )}
              </>
            ) : continuation.checking &&
              mode === 'verify' &&
              !hasToken &&
              !setup ? (
              <p role="status">
                <LoadingText>Checking your registration...</LoadingText>
              </p>
            ) : action &&
              !hasToken &&
              !setup &&
              !(proof && continuation.status) ? (
              <>
                <p role="alert">
                  {continuation.error ||
                    'This link is missing or invalid. Request a fresh link to continue.'}
                </p>
                <Link
                  className={styles.textLink}
                  href={mode === 'verify' ? '/check-email' : '/forgot-password'}
                >
                  Request a new link <ArrowRight size={16} />
                </Link>
              </>
            ) : (
              <>
                <p role={setup || resent ? 'status' : undefined}>
                  {setup
                    ? mode === 'verify'
                      ? 'Your email is verified. Choose and confirm your password to complete registration here.'
                      : 'Your email is verified. Choose and confirm your password to complete registration.'
                    : action
                      ? mode === 'verify'
                        ? 'Confirm your email to continue securely. You can finish password setup in this browser, even if your original registration tab is closed.'
                        : 'Choose a new password. Confirming signs you out on every device. You’ll sign in again when you’re ready.'
                      : mode === 'check'
                        ? resent
                          ? 'If this address is eligible and delivery succeeds, a verification link will arrive. Open it to verify your email, then return here to choose your password or continue in the verification tab.'
                          : "If your email is eligible for registration, you'll receive a verification link shortly. Verify your email, then return here to choose your password or continue in the verification tab."
                        : 'Enter your email and we’ll help you return to your personal space.'}
                </p>
                <form onSubmit={submit} noValidate aria-busy={busy}>
                  {action && !proof ? (
                    <>
                      {(['password', 'confirm'] as const).map(
                        (field, index) => (
                          <div className={styles.field} key={field}>
                            <label htmlFor={field}>
                              {index ? 'Confirm password' : 'New password'}
                            </label>
                            <div className={styles.password}>
                              <input
                                ref={index ? undefined : first}
                                id={field}
                                name={field}
                                type={visible ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={index ? confirm : password}
                                onChange={(event) => {
                                  (index ? setConfirm : setPassword)(
                                    event.target.value,
                                  );
                                  setError('');
                                }}
                                readOnly={busy}
                                required
                                aria-describedby="email-help email-error"
                                aria-invalid={!!error}
                              />
                              <Button
                                size="context"
                                variant="ghost"
                                type="button"
                                aria-label={`${visible ? 'Hide' : 'Show'} passwords`}
                                aria-pressed={visible}
                                onClick={() => setVisible(!visible)}
                                disabled={busy}
                              >
                                {visible ? (
                                  <EyeOff size={18} />
                                ) : (
                                  <Eye size={18} />
                                )}
                              </Button>
                            </div>
                          </div>
                        ),
                      )}
                      <p id="email-help" className={styles.hint}>
                        12–128 characters. Spaces are preserved.
                      </p>
                    </>
                  ) : !proof ? (
                    <div className={styles.field}>
                      <label htmlFor="email">Email address</label>
                      <input
                        ref={first}
                        id="email"
                        type="email"
                        name="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          setError('');
                        }}
                        readOnly={busy}
                        required
                        aria-describedby="email-error"
                        aria-invalid={!!error}
                        placeholder="you@example.com"
                      />
                    </div>
                  ) : null}
                  <Button
                    aria-busy={busy}
                    type="submit"
                    disabled={busy}
                    className={styles.submit}
                    loadingLabel={
                      <>
                        Please wait… <ArrowRight size={17} aria-hidden="true" />
                      </>
                    }
                  >
                    {setup
                      ? 'Set password'
                      : action
                        ? mode === 'verify'
                          ? 'Verify email'
                          : 'Save new password'
                        : mode === 'check'
                          ? 'Resend verification link'
                          : 'Send recovery link'}{' '}
                    <ArrowRight size={17} aria-hidden="true" />
                  </Button>
                  <p
                    role={error || continuation.error ? 'alert' : undefined}
                    id="email-error"
                    className={styles.error}
                  >
                    <span
                      className={styles.errorSizer}
                      aria-hidden="true"
                      data-reserve="We couldn’t confirm the result. Try signing in or request a fresh link when email is available."
                    />
                    <span>{error || continuation.error}</span>
                  </p>
                  {busy && (
                    <span role="status" className="sr-only">
                      Please wait…
                    </span>
                  )}
                </form>
                {action &&
                  (continuation.error || (error && recoveryNeeded)) &&
                  (mode === 'check' ? (
                    <Button
                      type="button"
                      variant="link"
                      size="context"
                      className={styles.textLink}
                      disabled={busy}
                      onClick={() => {
                        setError('');
                        setRequestingVerificationLink(true);
                      }}
                    >
                      Need a fresh link?
                    </Button>
                  ) : (
                    <Link
                      className={styles.textLink}
                      href={
                        mode === 'verify' ? '/check-email' : '/forgot-password'
                      }
                    >
                      Need a fresh link?
                    </Link>
                  ))}
              </>
            )}
            {mode === 'check' && !registered && !setup && (
              <p className={styles.note}>
                Already have an account?{' '}
                <a href="/login" className={styles.inlineLink}>
                  Sign in
                </a>{' '}
                or{' '}
                <Link href="/forgot-password" className={styles.inlineLink}>
                  reset your password
                </Link>
                .
              </p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
