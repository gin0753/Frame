import { afterEach, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('@/features/community/moderation-page', () => ({
  ModerationPage: () => null,
}));
import Page from './page';
afterEach(() => vi.unstubAllEnvs());
it('keeps moderation UI unavailable in production without a client override', () => {
  vi.stubEnv('NODE_ENV', 'production');
  expect(() => Page()).toThrow('NOT_FOUND');
});
