import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { AuthResponse } from '@frame/contracts';

export type AuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'unavailable'; lastVerifiedUser?: AuthResponse['user'] }
  | { status: 'authenticated'; user: AuthResponse['user'] };
export type AuthScope = { userId: string | null; generation: number };
type AuthSliceState = { current: AuthState; scope: AuthScope };
const initialState: AuthSliceState = {
  current: { status: 'loading' },
  scope: { userId: null, generation: 0 },
};
const slice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    authPublished(state, action: PayloadAction<AuthState>) {
      const previous = state.current;
      const lastVerifiedUser =
        action.payload.status === 'unavailable'
          ? previous.status === 'authenticated' &&
            state.scope.userId === previous.user.id
            ? previous.user
            : previous.status === 'unavailable'
              ? previous.lastVerifiedUser
              : undefined
          : undefined;
      state.current =
        action.payload.status === 'unavailable' && lastVerifiedUser
          ? { status: 'unavailable', lastVerifiedUser }
          : action.payload;
      const userId =
        action.payload.status === 'authenticated'
          ? action.payload.user.id
          : null;
      if (state.scope.userId !== userId) {
        state.scope = { userId, generation: state.scope.generation + 1 };
      }
    },
    authRetired(state) {
      state.scope = { userId: null, generation: state.scope.generation + 1 };
      if (state.current.status === 'unavailable')
        state.current = { status: 'unavailable' };
    },
    authResumed(state) {
      if (state.current.status === 'authenticated' && !state.scope.userId)
        state.scope = {
          userId: state.current.user.id,
          generation: state.scope.generation + 1,
        };
    },
  },
});
export const { authPublished, authRetired, authResumed } = slice.actions;
export const authReducer = slice.reducer;
