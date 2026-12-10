'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UpdateProfileRequest,
  ChangePasswordRequest,
} from '@frame/contracts';
import { authClient, AuthError } from './client';
import { emailClient } from './email-client';

type User = AuthResponse['user'];
export type AuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'unavailable' }
  | { status: 'authenticated'; user: User };

type AuthContextValue = {
  state: AuthState;
  login: (input: LoginRequest) => Promise<void>;
  register: (input: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
  revalidate: () => Promise<void>;
  updateProfile: (input: UpdateProfileRequest) => Promise<void>;
  changePassword: (input: ChangePasswordRequest) => Promise<void>;
  confirmEmailAction: (
    purpose: 'verify' | 'reset',
    token: string,
    password: string,
  ) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const revision = useRef(0);
  const currentRequest = useRef<AbortController | null>(null);
  const mutations = useRef(0);
  const mutationRequests = useRef(new Set<AbortController>());
  const mounted = useRef(false);
  const securityMutations = useRef(0);
  const profilePending = useRef(false);
  const restoring = useRef(false);

  const revalidate = useCallback(async () => {
    if (mutations.current) return;
    currentRequest.current?.abort();
    const controller = new AbortController();
    currentRequest.current = controller;
    const version = ++revision.current;
    try {
      const result = await authClient.me(controller.signal);
      if (mounted.current && revision.current === version)
        setState({ status: 'authenticated', user: result.user });
    } catch (error) {
      if (
        mounted.current &&
        !controller.signal.aborted &&
        revision.current === version
      )
        setState({
          status:
            error instanceof AuthError && error.kind === 'unauthenticated'
              ? 'unauthenticated'
              : 'unavailable',
        });
    } finally {
      if (revision.current === version) restoring.current = false;
      if (currentRequest.current === controller) currentRequest.current = null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    // This starts an asynchronous identity request; it does not synchronously set state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void revalidate();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void revalidate();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // A BFCache restore need not emit focus/visibility events. Retire the
      // cached identity immediately and recheck the actual cookie/session.
      restoring.current = true;
      revision.current++;
      currentRequest.current?.abort();
      setState({ status: 'loading' });
      void revalidate();
    };
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted.current = false;
      // Invalidate the current generation, including requests started after mount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      revision.current++;
      currentRequest.current?.abort();
      // Abort every mutation still active at cleanup time.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      for (const controller of mutationRequests.current) controller.abort();
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [revalidate]);

  const mutate = useCallback(
    async (
      operation: (signal: AbortSignal) => Promise<AuthState>,
      kind: 'auth' | 'profile' | 'password' = 'auth',
    ) => {
      if (
        kind === 'profile'
          ? securityMutations.current || profilePending.current
          : securityMutations.current
      )
        throw new AuthError('unavailable');
      if (kind === 'profile') profilePending.current = true;
      else securityMutations.current++;
      currentRequest.current?.abort();
      const controller = new AbortController();
      mutationRequests.current.add(controller);
      const version = ++revision.current;
      mutations.current++;
      let failed = false;
      try {
        const next = await operation(controller.signal);
        if (kind === 'password' && mounted.current) {
          // A confirmed revocation is authoritative even if another request
          // started while it was pending. Retire every earlier identity operation.
          revision.current++;
          currentRequest.current?.abort();
          for (const pending of mutationRequests.current)
            if (pending !== controller) pending.abort();
          setState(next);
        } else if (mounted.current && revision.current === version)
          setState(next);
        else if (kind !== 'auth') throw new AuthError('unavailable');
      } catch (error) {
        failed = true;
        if (
          kind !== 'auth' &&
          mounted.current &&
          revision.current === version &&
          error instanceof AuthError &&
          error.kind === 'unauthenticated'
        ) {
          revision.current++;
          setState({ status: 'unauthenticated' });
        }
        throw error;
      } finally {
        mutations.current--;
        if (kind === 'profile') profilePending.current = false;
        else securityMutations.current--;
        mutationRequests.current.delete(controller);
        if (restoring.current && mounted.current && !mutations.current)
          void revalidate();
        if (
          failed &&
          kind === 'auth' &&
          mounted.current &&
          !mutations.current &&
          revision.current === version
        )
          void revalidate();
      }
    },
    [revalidate],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      confirmEmailAction: async (purpose, token, password) => {
        try {
          await mutate(async (signal) => {
            await emailClient.consume(purpose, token, password, signal);
            // Mailbox proof can concern a different account than the current cookie.
            // Re-read the cookie rather than inventing a session or signing out another user.
            try {
              return {
                status: 'authenticated',
                user: (await authClient.me(signal)).user,
              };
            } catch (error) {
              return {
                status:
                  error instanceof AuthError && error.kind === 'unauthenticated'
                    ? 'unauthenticated'
                    : 'unavailable',
              };
            }
          }, 'password');
        } catch (error) {
          // Public mail forms can submit while the initial identity read is pending.
          // A recoverable action failure must not leave that aborted read loading forever.
          void revalidate();
          throw error;
        }
      },
      updateProfile: (input) => {
        if (state.status !== 'authenticated')
          return Promise.reject(new AuthError('unauthenticated'));
        return mutate(
          async (signal) => ({
            status: 'authenticated',
            user: (await authClient.updateProfile(input, signal, state.user.id))
              .user,
          }),
          'profile',
        );
      },
      changePassword: (input) => {
        if (state.status !== 'authenticated')
          return Promise.reject(new AuthError('unauthenticated'));
        return mutate(async (signal) => {
          await authClient.changePassword(input, signal, state.user.id);
          return { status: 'unauthenticated' };
        }, 'password');
      },
      login: (input) =>
        mutate(async (signal) => ({
          status: 'authenticated',
          user: (await authClient.login(input, signal)).user,
        })),
      register: (input) =>
        mutate(async (signal) => ({
          status: 'authenticated',
          user: (await authClient.register(input, signal)).user,
        })),
      logout: () =>
        mutate(async (signal) => {
          await authClient.logout(signal);
          return { status: 'unauthenticated' };
        }),
      revalidate,
    }),
    [state, mutate, revalidate],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth requires AuthProvider.');
  return context;
}
