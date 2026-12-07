import {
  authContracts,
  googleOAuthContracts,
  loginRequestSchema,
  registerRequestSchema,
  type AuthResponse,
  type LoginRequest,
  type RegisterRequest,
} from '@frame/contracts';
type AuthValidationError = Extract<
  ReturnType<typeof loginRequestSchema.safeParse>,
  { success: false }
>['error'];

export type AuthErrorKind =
  | 'validation'
  | 'unauthenticated'
  | 'conflict'
  | 'rate-limited'
  | 'forbidden'
  | 'server'
  | 'unavailable';

export class AuthError extends Error {
  constructor(
    readonly kind: AuthErrorKind,
    readonly validation?: AuthValidationError,
  ) {
    super('Authentication request failed.');
    this.name = 'AuthError';
  }
}

async function request(
  path: string,
  body?: LoginRequest | RegisterRequest | Record<string, never>,
  signal?: AbortSignal,
): Promise<AuthResponse | undefined> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      ...(body === undefined
        ? {}
        : {
            headers: {
              'Content-Type': 'application/json',
              'X-Frame-Client': 'web',
            },
            body: JSON.stringify(body),
          }),
    });
  } catch {
    throw new AuthError('unavailable');
  }
  if (!response.ok) {
    const kind: Record<number, AuthErrorKind> = {
      400: 'validation',
      401: 'unauthenticated',
      403: 'forbidden',
      409: 'conflict',
      429: 'rate-limited',
      500: 'server',
      503: 'unavailable',
    };
    throw new AuthError(kind[response.status] ?? 'server');
  }
  if (path === authContracts.logout.path) {
    if (response.status !== authContracts.logout.successStatus)
      throw new AuthError('server');
    return;
  }
  const expected =
    path === authContracts.register.path
      ? authContracts.register.successStatus
      : authContracts.login.successStatus;
  if (response.status !== expected) throw new AuthError('server');
  try {
    return authContracts.me.response.parse(await response.json());
  } catch {
    throw new AuthError('server');
  }
}

export const authClient = {
  async googleAvailability(signal?: AbortSignal) {
    try {
      const response = await fetch(googleOAuthContracts.availability.path, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal,
      });
      if (!response.ok) throw new Error();
      return googleOAuthContracts.availability.response.parse(
        await response.json(),
      ).available;
    } catch {
      throw new AuthError('unavailable');
    }
  },
  async register(input: RegisterRequest, signal?: AbortSignal) {
    const parsed = registerRequestSchema.safeParse(input);
    if (!parsed.success) throw new AuthError('validation', parsed.error);
    return (await request(authContracts.register.path, parsed.data, signal))!;
  },
  async login(input: LoginRequest, signal?: AbortSignal) {
    const parsed = loginRequestSchema.safeParse(input);
    if (!parsed.success) throw new AuthError('validation', parsed.error);
    return (await request(authContracts.login.path, parsed.data, signal))!;
  },
  async logout(signal?: AbortSignal) {
    await request(authContracts.logout.path, {}, signal);
  },
  async me(signal?: AbortSignal) {
    return (await request(authContracts.me.path, undefined, signal))!;
  },
};
