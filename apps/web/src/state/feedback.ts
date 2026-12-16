import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

const slice = createSlice({
  name: 'feedback',
  initialState: {
    registrationEmail: '',
    deletionNotice: 0,
    logoutNotice: 0,
    sequence: 0,
  },
  reducers: {
    registrationEmailRemembered(state, action: PayloadAction<string>) {
      state.registrationEmail = action.payload;
    },
    registrationEmailCleared(state) {
      state.registrationEmail = '';
    },
    accountDeletionConfirmed(state) {
      state.registrationEmail = '';
      state.logoutNotice = 0;
      state.deletionNotice = ++state.sequence;
    },
    logoutConfirmed(state) {
      state.deletionNotice = 0;
      state.logoutNotice = ++state.sequence;
    },
    logoutNoticeDismissed(state, action: PayloadAction<number>) {
      if (state.logoutNotice === action.payload) state.logoutNotice = 0;
    },
    deletionNoticeDismissed(state, action: PayloadAction<number>) {
      if (state.deletionNotice === action.payload) state.deletionNotice = 0;
    },
  },
});
export const {
  registrationEmailRemembered,
  registrationEmailCleared,
  accountDeletionConfirmed,
  logoutConfirmed,
  logoutNoticeDismissed,
  deletionNoticeDismissed,
} = slice.actions;
export const feedbackReducer = slice.reducer;
