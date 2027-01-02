'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { isCancelledError, useQueryClient } from '@tanstack/react-query';
import type {
  LoginRequest,
  RegisterRequest,
  UpdateProfileRequest,
  ChangePasswordRequest,
  DeleteAccountRequest,
} from '@frame/contracts';
import { authClient, AuthError } from './client';
import { emailClient } from './email-client';
import { accountDeletionConfirmed, logoutConfirmed } from '@/state/feedback';
import { StateProvider } from '@/state/provider';
import { useAppDispatch, useAppSelector, useAppStore } from '@/state/hooks';
import {
  authPublished,
  authRetired,
  authResumed,
  type AuthScope,
  type AuthState,
} from './slice';
export type { AuthState } from './slice';

type AuthContextValue = {
  state: AuthState;
  scope: AuthScope;
  invalidate: (scope: AuthScope) => void;
  login: (input: LoginRequest) => Promise<void>;
  register: (input: RegisterRequest) => Promise<void>;
  completeRegistration: (
    transaction: string,
    password: string,
  ) => Promise<string>;
  logout: () => Promise<void>;
  revalidate: () => Promise<void>;
  updateProfile: (input: UpdateProfileRequest) => Promise<void>;
  changePassword: (input: ChangePasswordRequest) => Promise<void>;
  deleteAccount: (input: DeleteAccountRequest) => Promise<void>;
  confirmEmailAction: (
    purpose: 'verify' | 'reset',
    token: string,
    password: string,
  ) => Promise<boolean>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return (
    <StateProvider>
      <AuthController>{children}</AuthController>
    </StateProvider>
  );
}

function AuthController({ children }: { children: React.ReactNode }) {
  const state = useAppSelector((root) => root.auth.current);
  const scope = useAppSelector((root) => root.auth.scope);
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const retire = useCallback(() => {
    dispatch(authRetired());
  }, [dispatch]);
  const cancelRead = useCallback(() => {
    void queryClient.cancelQueries({ queryKey: ['auth', 'check'] });
  }, [queryClient]);
  const publish = useCallback(
    (next: AuthState) => {
      dispatch(authPublished(next));
    },
    [dispatch],
  );
  const revision = useRef(0);
  const mutations = useRef(0);
  const mutationRequests = useRef(new Set<AbortController>());
  const mounted = useRef(false);
  const securityMutations = useRef(0);
  const profilePending = useRef(false);
  const restoring = useRef(false);

  const revalidate = useCallback(async () => {
    if (mutations.current) return;
    cancelRead();
    const version = ++revision.current;
    const queryKey = ['auth', 'check', version];
    try {
      const result = await queryClient.fetchQuery({
        queryKey,
        queryFn: ({ signal }) => authClient.me(signal),
        retry: false,
        gcTime: 0,
        staleTime: 0,
      });
      if (mounted.current && revision.current === version)
        publish({ status: 'authenticated', user: result.user });
    } catch (error) {
      if (
        mounted.current &&
        !isCancelledError(error) &&
        revision.current === version
      )
        publish({
          status:
            error instanceof AuthError && error.kind === 'unauthenticated'
              ? 'unauthenticated'
              : 'unavailable',
        });
    } finally {
      if (revision.current === version) restoring.current = false;
      // Redux owns the auth snapshot; this is a transport-only session check.
      queryClient.removeQueries({ queryKey, exact: true });
    }
  }, [publish, cancelRead, queryClient]);

  useEffect(() => {
    mounted.current = true;
    // TanStack owns cancellation of this asynchronous session check.
    void revalidate();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void revalidate();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // A BFCache restore need not emit focus/visibility events. Retire the
      // cached identity immediately and recheck the actual cookie/session.
      restoring.current = true;
      retire();
      revision.current++;
      cancelRead();
      publish({ status: 'loading' });
      void revalidate();
    };
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted.current = false;
      retire();
      // Invalidate the current generation, including requests started after mount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      revision.current++;
      cancelRead();
      // Abort every mutation still active at cleanup time.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      for (const controller of mutationRequests.current) controller.abort();
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [revalidate, retire, cancelRead, publish]);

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
      // Retire private state before a security operation can replace the cookie.
      if (kind !== 'profile') retire();
      cancelRead();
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
          cancelRead();
          for (const pending of mutationRequests.current)
            if (pending !== controller) pending.abort();
          publish(next);
        } else if (mounted.current && revision.current === version)
          publish(next);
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
          publish({ status: 'unauthenticated' });
        }
        throw error;
      } finally {
        mutations.current--;
        if (kind === 'profile') profilePending.current = false;
        else securityMutations.current--;
        mutationRequests.current.delete(controller);
        // A rejected password check does not revoke the known session. Restore
        // access with a fresh generation without adding a background auth read.
        if (
          failed &&
          kind === 'password' &&
          mounted.current &&
          revision.current === version
        ) {
          dispatch(authResumed());
        }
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
    [revalidate, retire, cancelRead, publish, dispatch],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      scope,
      invalidate: (expected) => {
        const active = store.getState().auth.scope;
        if (
          active.userId !== expected.userId ||
          active.generation !== expected.generation ||
          !active.userId
        )
          return;
        retire();
        void revalidate();
      },
      confirmEmailAction: async (purpose, token, password) => {
        let registered = false;
        try {
          await mutate(async (signal) => {
            const result = await emailClient.consume(
              purpose,
              token,
              password,
              signal,
            );
            if (result?.status === 'registered') {
              registered = true;
              return { status: 'authenticated', user: result.user };
            }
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
          return registered;
        } catch (error) {
          // Public mail forms can submit while the initial identity read is pending.
          // A recoverable action failure must not leave that aborted read loading forever.
          void revalidate();
          throw error;
        }
      },
      completeRegistration: async (transaction, password) => {
        let next = '/';
        try {
          await mutate(async (signal) => {
            try {
              const result = await emailClient.completeRegistration(
                transaction,
                password,
                signal,
              );
              next = result.next;
              return { status: 'authenticated', user: result.user };
            } catch (failure) {
              // A concurrent tab or a lost completion response can already have
              // established a session. Only the exact completed transaction's
              // identity can reconcile that outcome; an unrelated session cannot.
              const receipt = await emailClient
                .registrationStatus(transaction, signal)
                .catch(() => null);
              if (receipt?.status !== 'completed') throw failure;
              const current = await authClient.me(signal).catch(() => null);
              if (!current || current.user.id !== receipt.userId) throw failure;
              next = receipt.next;
              return { status: 'authenticated', user: current.user };
            }
          }, 'password');
          return next;
        } catch (failure) {
          void revalidate();
          throw failure;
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
      deleteAccount: (input) => {
        if (state.status !== 'authenticated')
          return Promise.reject(new AuthError('unauthenticated'));
        return mutate(async (signal) => {
          await authClient.deleteAccount(input, signal, state.user.id);
          dispatch(accountDeletionConfirmed());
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
          dispatch(logoutConfirmed());
          return { status: 'unauthenticated' };
        }),
      revalidate,
    }),
    [state, scope, store, retire, mutate, revalidate, dispatch],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth requires AuthProvider.');
  return context;
}
