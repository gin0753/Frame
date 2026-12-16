import {
  configureStore,
  createListenerMiddleware,
  createSlice,
  type PayloadAction,
} from '@reduxjs/toolkit';
import { QueryClient } from '@tanstack/react-query';
import { authReducer } from '@/features/auth/slice';
import { feedbackReducer } from './feedback';

const preferences = createSlice({
  name: 'preferences',
  initialState: { motionDisabled: true, hydrated: false },
  reducers: {
    motionLoaded(state, action: PayloadAction<boolean | undefined>) {
      state.motionDisabled =
        action.payload ?? (state.hydrated ? state.motionDisabled : false);
      state.hydrated = true;
    },
    motionChanged(state, action: PayloadAction<boolean>) {
      state.motionDisabled = action.payload;
      state.hydrated = true;
    },
  },
});
export const { motionLoaded, motionChanged } = preferences.actions;
type State = {
  auth: ReturnType<typeof authReducer>;
  preferences: ReturnType<typeof preferences.reducer>;
  feedback: ReturnType<typeof feedbackReducer>;
};

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}
export function makeAppStore(queryClient: QueryClient) {
  const privacy = createListenerMiddleware<State>();
  privacy.startListening({
    predicate: (_action, next, previous) =>
      next.auth.scope.generation !== previous.auth.scope.generation,
    effect: () => {
      void queryClient.cancelQueries({ queryKey: ['private'] });
      queryClient.removeQueries({ queryKey: ['private'] });
      // Pending scoped mutations must settle/resume and reject obsolete intents.
      // Removing them here would strand TanStack's paused per-movie queues.
      for (const mutation of queryClient.getMutationCache().getAll())
        if (
          mutation.options.mutationKey?.[0] === 'private' &&
          mutation.state.status !== 'pending'
        )
          queryClient.getMutationCache().remove(mutation);
    },
  });
  return configureStore({
    reducer: {
      auth: authReducer,
      preferences: preferences.reducer,
      feedback: feedbackReducer,
    },
    middleware: (getDefault) => getDefault().prepend(privacy.middleware),
    devTools: false,
  });
}
export type AppStore = ReturnType<typeof makeAppStore>;
export type RootState = ReturnType<AppStore['getState']>;
export type AppDispatch = AppStore['dispatch'];
