import {
  authContracts,
  registrationResponseSchema,
  googleOAuthContracts,
  loginRequestSchema,
  registerRequestSchema,
  updateProfileRequestSchema,
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  userContracts,
  apiErrorSchema,
  type UpdateProfileRequest,
  type ChangePasswordRequest,
  type DeleteAccountRequest,
  type ApiError,
  type AuthResponse,
  type LoginRequest,
  type RegisterRequest,
} from '@frame/contracts';
type AuthValidationError = Pick<
  Extract<
    ReturnType<typeof loginRequestSchema.safeParse>,
    { success: false }
  >['error'],
  'issues'
>;

export type AuthErrorKind =
  | 'verification-pending'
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
    readonly code?: ApiError['error']['code'],
    readonly transaction?: string,
  ) {
    super('Authentication request failed.');
    this.name = 'AuthError';
  }
}

async function request(
  path: string,
  body?:
    | LoginRequest
    | RegisterRequest
    | UpdateProfileRequest
    | ChangePasswordRequest
    | DeleteAccountRequest
    | Record<string, never>,
  signal?: AbortSignal,
  method = body === undefined ? 'GET' : 'POST',
  expectedUserId?: string,
): Promise<AuthResponse | undefined> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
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
              ...(expectedUserId ? { 'X-Frame-User': expectedUserId } : {}),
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
    let code: ApiError['error']['code'] | undefined;
    try {
      const parsed = apiErrorSchema.safeParse(await response.json());
      if (parsed.success) code = parsed.data.error.code;
    } catch {}
    throw new AuthError(
      code === 'EMAIL_VERIFICATION_REQUIRED'
        ? 'verification-pending'
        : (kind[response.status] ?? 'server'),
      undefined,
      code,
    );
  }
  if (
    path === authContracts.logout.path ||
    path === userContracts.changePassword.path ||
    (path === userContracts.deleteAccount.path && method === 'DELETE')
  ) {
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
    const body: unknown = await response.json();
    if (path === authContracts.register.path) {
      const pending = registrationResponseSchema.parse(body);
      throw new AuthError(
        'verification-pending',
        undefined,
        undefined,
        pending.transaction,
      );
    }
    return authContracts.me.response.parse(body);
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError('server');
  }
}

export const authClient = {
  async deleteAccount(
    input: DeleteAccountRequest,
    signal?: AbortSignal,
    expectedUserId?: string,
  ) {
    const parsed = deleteAccountRequestSchema.safeParse(input);
    if (!parsed.success) throw new AuthError('validation', parsed.error);
    await request(
      userContracts.deleteAccount.path,
      parsed.data,
      signal,
      'DELETE',
      expectedUserId,
    );
  },
  async updateProfile(
    input: UpdateProfileRequest,
    signal?: AbortSignal,
    expectedUserId?: string,
  ) {
    const parsed = updateProfileRequestSchema.safeParse(input);
    if (!parsed.success) throw new AuthError('validation', parsed.error);
    return (await request(
      userContracts.updateProfile.path,
      parsed.data,
      signal,
      'PATCH',
      expectedUserId,
    ))!;
  },
  async changePassword(
    input: ChangePasswordRequest,
    signal?: AbortSignal,
    expectedUserId?: string,
  ) {
    const parsed = changePasswordRequestSchema.safeParse(input);
    if (!parsed.success) throw new AuthError('validation', parsed.error);
    await request(
      userContracts.changePassword.path,
      parsed.data,
      signal,
      'POST',
      expectedUserId,
    );
  },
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
