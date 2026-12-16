'use client';

import { useState } from 'react';
import { Provider } from 'react-redux';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeAppStore, makeQueryClient } from './store';
import { DeletionNotice } from '@/components/ui/deletion-notice';

/** Fresh instances per mounted application / server render, never module singletons. */
export function StateProvider({ children }: { children: React.ReactNode }) {
  const [runtime] = useState(() => {
    const queryClient = makeQueryClient();
    return { queryClient, store: makeAppStore(queryClient) };
  });
  return (
    <Provider store={runtime.store}>
      <QueryClientProvider client={runtime.queryClient}>
        {children}
        <DeletionNotice />
      </QueryClientProvider>
    </Provider>
  );
}
