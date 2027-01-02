// Existing token lifetimes, shared by issuance and email expiry descriptions.
export const EMAIL_ACTION_LIFETIME_MS = Object.freeze({
  verify: 24 * 60 * 60 * 1000,
  reset: 30 * 60 * 1000,
  delete: 10 * 60 * 1000,
});

export type EmailPurpose = keyof typeof EMAIL_ACTION_LIFETIME_MS;
