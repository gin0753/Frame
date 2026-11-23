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
} from '@frame/contracts';
import { authClient, AuthError } from './client';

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
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const revision = useRef(0);
  const currentRequest = useRef<AbortController | null>(null);
  const mutations = useRef(0);
  const mutationRequests = useRef(new Set<AbortController>());
  const mounted = useRef(false);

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
    window.addEventListener('focus', onVisible);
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
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [revalidate]);

  const mutate = useCallback(
    async (operation: (signal: AbortSignal) => Promise<AuthState>) => {
      currentRequest.current?.abort();
      const controller = new AbortController();
      mutationRequests.current.add(controller);
      const version = ++revision.current;
      mutations.current++;
      let failed = false;
      try {
        const next = await operation(controller.signal);
        if (mounted.current && revision.current === version) setState(next);
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        mutations.current--;
        mutationRequests.current.delete(controller);
        if (failed && mounted.current && !mutations.current) void revalidate();
      }
    },
    [revalidate],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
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
