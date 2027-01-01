'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMotionPreference } from '@/state/motion-preference';
import { useRouter } from 'next/navigation';
import { ArrowRight, KeyRound, LockKeyhole } from 'lucide-react';
import { StandardShell } from '@/components/layout/standard-shell';
import { Avatar } from '@/components/identity/avatar';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/provider';
import { DisplayNameEditor } from './display-name-editor';
import { EmailStatus } from './email-status';
import { PasswordDialog } from './password-dialog';
import { DeleteAccountDialog } from './delete-account-dialog';
import { AccountAtmosphere } from './account-atmosphere';
import { CommunityProfile } from './community-profile';
import styles from './account.module.css';

export function AccountPage({ view }: { view: 'profile' | 'account' }) {
  const { state, revalidate, scope } = useAuth();
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deletionOpen, setDeletionOpen] = useState(false);
  const { disabled: motionDisabled, toggle: toggleMotion } =
    useMotionPreference();
  useEffect(() => {
    if (state.status === 'unauthenticated')
      router.replace(deletionOpen ? '/' : '/login');
  }, [state.status, router, deletionOpen]);
  const account = view === 'account';
  return (
    <StandardShell context="account" className={styles.page}>
      <div className={styles.stage}>
        <AccountAtmosphere
          paused={dialogOpen || deletionOpen}
          motionDisabled={motionDisabled}
        />
        <main id="main" className={styles.main}>
          {state.status !== 'authenticated' ? (
            <div
              className={styles.protectedState}
              aria-busy={state.status === 'loading'}
            >
              <p className="eyebrow">YOUR FRAME</p>
              <h1>
                {state.status === 'loading'
                  ? 'Opening your personal space.'
                  : state.status === 'unavailable'
                    ? 'A moment out of frame.'
                    : 'Sign in to your personal space.'}
              </h1>
              <p role="status">
                {state.status === 'loading' ? (
                  <LoadingText>Checking your account…</LoadingText>
                ) : state.status === 'unavailable' ? (
                  'We couldn’t reach your account. Your details are safely out of view.'
                ) : (
                  'Taking you to sign in…'
                )}
              </p>
              {state.status === 'unavailable' && (
                <Button onClick={() => void revalidate()}>Try again</Button>
              )}
              {state.status === 'unauthenticated' && (
                <Link href="/login">
                  Sign in <ArrowRight size={15} />
                </Link>
              )}
            </div>
          ) : (
            <div className={styles.composition}>
              <aside
                className={styles.identityPanel}
                aria-label="Personal identity"
              >
                <div
                  className={styles.identityIntro}
                  data-long={Array.from(state.user.displayName).length > 28}
                >
                  <Avatar
                    name={state.user.displayName}
                    avatarUrl={state.user.avatarUrl}
                  />
                  <div className={styles.identityText}>
                    <h2 className={styles.personName}>
                      {state.user.displayName}
                    </h2>
                    <p className={styles.identitySubtitle}>
                      Your personal space.
                    </p>
                  </div>
                </div>
                <nav
                  className={styles.personalNav}
                  aria-label="Personal navigation"
                >
                  <Link
                    href="/profile"
                    aria-current={!account ? 'page' : undefined}
                  >
                    My profile <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                  <Link
                    href="/settings/account"
                    aria-current={account ? 'page' : undefined}
                  >
                    Account settings <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </nav>
              </aside>
              <div className={styles.content}>
                <div className={styles.contentHeading}>
                  <div>
                    <h1>{account ? 'Account settings' : 'My profile'}</h1>
                    <p>
                      {account
                        ? 'Your details and sign-in options, thoughtfully kept.'
                        : 'Your private account identity and public community name.'}
                    </p>
                  </div>
                  {account && (
                    <span className={styles.privateLabel}>
                      <LockKeyhole size={13} aria-hidden="true" />
                      Only visible to you
                    </span>
                  )}
                </div>
                {!account && (
                  <>
                    <DisplayNameEditor
                      key={`${state.user.id}:${scope?.generation}`}
                      name={state.user.displayName}
                      avatarUrl={state.user.avatarUrl}
                    />
                    <CommunityProfile />
                    <Link
                      className={styles.settingsLink}
                      href="/settings/account"
                    >
                      Manage account settings{' '}
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </>
                )}
                {account && (
                  <>
                    <Link className={styles.settingsLink} href="/profile">
                      Manage identities in My profile{' '}
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                    <section
                      className={styles.accountDetails}
                      aria-label="Account information"
                    >
                      <h2>Account information</h2>
                      <div className={styles.emailRow}>
                        <span className={styles.label}>Email address</span>
                        <strong>{state.user.email}</strong>
                        <p>Your sign-in email · read only</p>
                      </div>
                    </section>
                    <section
                      className={styles.appearanceSection}
                      aria-labelledby="appearance-heading"
                    >
                      <h2 id="appearance-heading">Appearance</h2>
                      <div className={styles.preferenceRow}>
                        <div>
                          <span id="motion-label">Background motion</span>
                          <p>
                            Animate the background when your device allows it.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-labelledby="motion-label"
                          aria-checked={!motionDisabled}
                          onClick={toggleMotion}
                          className={styles.switch}
                        >
                          <span />
                        </button>
                      </div>
                    </section>
                    <section
                      className={styles.securitySection}
                      aria-labelledby="security-heading"
                    >
                      <h2 id="security-heading">Sign-in &amp; security</h2>
                      {state.user.authentication.providers.map((provider) => (
                        <div className={styles.providerRow} key={provider}>
                          <span
                            className={styles.providerMark}
                            aria-hidden="true"
                          >
                            {provider === 'google' ? (
                              // Bundled official asset; no remote provider request.
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src="/google-g.png"
                                width={20}
                                height={20}
                                alt=""
                              />
                            ) : (
                              <KeyRound size={20} />
                            )}
                          </span>
                          <div>
                            <strong>
                              {provider === 'google'
                                ? 'Google'
                                : 'Email & password'}
                            </strong>
                            <p>
                              {provider === 'google'
                                ? state.user.authentication.canChangePassword
                                  ? 'Google is connected to your FRAME account.'
                                  : 'You sign in through Google. No FRAME password is set.'
                                : 'Your password keeps your FRAME account private.'}
                            </p>
                          </div>
                        </div>
                      ))}
                      <EmailStatus key={state.user.id} />
                      {state.user.authentication.canChangePassword && (
                        <div className={styles.passwordIntro}>
                          <div>
                            <h3>Password</h3>
                            <p>
                              A password change signs you out on every device.
                            </p>
                          </div>
                          <PasswordDialog
                            open={dialogOpen}
                            onOpenChange={setDialogOpen}
                          />
                        </div>
                      )}
                      <div className={styles.passwordIntro}>
                        <div>
                          <h3>Delete account</h3>
                          <p>
                            Permanently remove your account and personal
                            collection.
                          </p>
                        </div>
                        <DeleteAccountDialog
                          userId={state.user.id}
                          passwordAccount={
                            state.user.authentication.canChangePassword
                          }
                          onOpenChange={setDeletionOpen}
                        />
                      </div>
                    </section>
                  </>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </StandardShell>
  );
}
