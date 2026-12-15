import { expect, it } from 'vitest';
import { authPublished, authReducer, authRetired } from './slice';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.test',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};

it('retains only unverified identity during outages and retires the private scope', () => {
  const verified = authReducer(
    undefined,
    authPublished({ status: 'authenticated', user }),
  );
  const unavailable = authReducer(
    verified,
    authPublished({ status: 'unavailable' }),
  );
  expect(authReducer(unavailable, authRetired()).current).toEqual({
    status: 'unavailable',
  });
  expect(unavailable.current).toEqual({
    status: 'unavailable',
    lastVerifiedUser: user,
  });
  expect(unavailable.scope.userId).toBeNull();
  expect(unavailable.scope.generation).toBeGreaterThan(
    verified.scope.generation,
  );
  const repeated = authReducer(
    unavailable,
    authPublished({ status: 'unavailable' }),
  );
  expect(repeated.current).toEqual(unavailable.current);
  const recovered = authReducer(
    repeated,
    authPublished({ status: 'authenticated', user }),
  );
  expect(recovered.scope.userId).toBe(user.id);
  expect(recovered.scope.generation).toBeGreaterThan(
    unavailable.scope.generation,
  );
  const signedOut = authReducer(
    repeated,
    authPublished({ status: 'unauthenticated' }),
  );
  expect(signedOut.current).toEqual({ status: 'unauthenticated' });
});

it('never restores retired identity and replaces it on account change', () => {
  const verified = authReducer(
    undefined,
    authPublished({ status: 'authenticated', user }),
  );
  const retired = authReducer(verified, authRetired());
  expect(
    authReducer(retired, authPublished({ status: 'unavailable' })).current,
  ).toEqual({ status: 'unavailable' });
  const unavailable = authReducer(
    verified,
    authPublished({ status: 'unavailable' }),
  );
  const other = {
    ...user,
    id: '22222222-2222-4222-8222-222222222222',
    displayName: 'B',
  };
  const replaced = authReducer(
    unavailable,
    authPublished({ status: 'authenticated', user: other }),
  );
  expect(replaced.current).toEqual({ status: 'authenticated', user: other });
  expect(replaced.scope.userId).toBe(other.id);
});
