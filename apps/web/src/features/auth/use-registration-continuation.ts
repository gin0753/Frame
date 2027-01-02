'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import {
  registrationReferenceSchema,
  type registrationStatusSchema,
} from '@frame/contracts';
import { emailClient } from './email-client';
import { AuthError } from './client';

type Status = z.infer<typeof registrationStatusSchema>;
const channelName = 'frame-registration';
export function notifyRegistration(transaction: string) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage({ type: 'registration-changed', transaction });
  channel.close();
}

// The locator and cross-tab messages confer no authority. Every transition is
// reconciled against the server using the HttpOnly browser binding.
export function useRegistrationContinuation(enabled: boolean) {
  const queryClient = useQueryClient();
  const checking =
    useIsFetching({ queryKey: ['registration-continuation'] }) > 0;
  const [transaction, setTransaction] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const inFlight = useRef(
    new Map<string, { signal: AbortSignal; again: boolean }>(),
  );
  const revision = useRef(0);
  const reconcile = useCallback(
    async (id: string, signal: AbortSignal): Promise<void> => {
      const current = inFlight.current.get(id);
      if (current && !current.signal.aborted) {
        current.again = true;
        return;
      }
      const work = { signal, again: false };
      inFlight.current.set(id, work);
      try {
        do {
          work.again = false;
          const queryKey = [
            'registration-continuation',
            id,
            ++revision.current,
          ];
          try {
            const result = await queryClient.fetchQuery({
              queryKey,
              queryFn: () => emailClient.registrationStatus(id, signal),
              staleTime: 0,
              gcTime: 0,
              retry: false,
            });
            if (!signal.aborted) {
              setStatus(result);
              setError('');
            }
          } catch (failure) {
            if (!signal.aborted) {
              // Never leave an obsolete password form authorized by stale UI state.
              setStatus(null);
              setError(
                failure instanceof AuthError && failure.kind === 'validation'
                  ? 'This registration is no longer available in this browser. Continue in the browser where you verified your email, or request a fresh link.'
                  : 'We could not check your registration. Return to this tab or try again.',
              );
            }
          } finally {
            queryClient.removeQueries({ queryKey, exact: true });
          }
          // A proof notification during an older pending read schedules one
          // follow-up for that event. No timer or background polling is used.
        } while (work.again && !signal.aborted);
      } finally {
        if (inFlight.current.get(id) === work) inFlight.current.delete(id);
      }
    },
    [queryClient],
  );
  useEffect(() => {
    if (!enabled) return;
    const values = new URLSearchParams(location.search).getAll('transaction');
    const parsed = registrationReferenceSchema.safeParse({
      transaction: transaction || (values.length === 1 ? values[0] : ''),
    });
    if (!parsed.success) return;
    const id = parsed.data.transaction;
    const controller = new AbortController();
    const check = () => {
      if (document.visibilityState !== 'hidden')
        void reconcile(id, controller.signal);
    };
    check();
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel(channelName);
    if (channel)
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const message = event.data as {
          type?: unknown;
          transaction?: unknown;
        } | null;
        if (
          message?.type === 'registration-changed' &&
          message.transaction === id
        )
          check();
      };
    return () => {
      controller.abort();
      channel?.close();
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [enabled, transaction, reconcile]);
  const accept = (value: Status) => {
    setStatus(value);
    setError('');
    setTransaction(value.transaction);
    history.replaceState(
      history.state,
      '',
      `${location.pathname}?transaction=${encodeURIComponent(value.transaction)}`,
    );
  };
  return { status, error, checking, accept };
}
