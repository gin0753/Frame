import {
  emailContracts,
  emailStatusSchema,
  emailVerificationResponseSchema,
  registrationStatusSchema,
  registrationCompletedSchema,
} from '@frame/contracts';
import { AuthError } from './client';

async function request(
  name: keyof typeof emailContracts,
  body?: unknown,
  signal?: AbortSignal,
) {
  const contract = emailContracts[name];
  const input =
    'request' in contract ? contract.request.safeParse(body) : undefined;
  if (input && !input.success) throw new AuthError('validation', input.error);
  let response: Response;
  try {
    response = await fetch(contract.path, {
      method: contract.method.toUpperCase(),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      ...(input?.success
        ? {
            headers: {
              'Content-Type': 'application/json',
              'X-Frame-Client': 'web',
            },
            body: JSON.stringify(input.data),
          }
        : {}),
    });
  } catch {
    throw new AuthError('unavailable');
  }
  if (!response.ok) {
    if (response.status === 400) throw new AuthError('validation');
    if (response.status === 429) throw new AuthError('rate-limited');
    throw new AuthError('unavailable');
  }
  if (response.status !== contract.successStatus) throw new AuthError('server');
  if ('response' in contract) {
    try {
      return contract.response.parse(await response.json());
    } catch {
      throw new AuthError('server');
    }
  }
}
export const emailClient = {
  async available(signal?: AbortSignal) {
    const result = await request('availability', undefined, signal);
    return !!result && 'available' in result && result.available;
  },
  send(
    name: 'forgot' | 'resend',
    email: string,
    signal?: AbortSignal,
    next?: string,
  ) {
    return request(
      name,
      { email, ...(name === 'resend' && next ? { next } : {}) },
      signal,
    );
  },
  async registrationStatus(transaction: string, signal?: AbortSignal) {
    return registrationStatusSchema.parse(
      await request('registrationStatus', { transaction }, signal),
    );
  },
  async verifyRegistration(token: string, signal?: AbortSignal) {
    return registrationStatusSchema.parse(
      await request('registrationVerify', { token }, signal),
    );
  },
  async completeRegistration(
    transaction: string,
    password: string,
    signal?: AbortSignal,
  ) {
    return registrationCompletedSchema.parse(
      await request('registrationComplete', { transaction, password }, signal),
    );
  },
  async consume(
    name: 'verify' | 'reset',
    token: string,
    password: string,
    signal?: AbortSignal,
  ) {
    const result = await request(name, { token, password }, signal);
    if (name === 'verify') return emailVerificationResponseSchema.parse(result);
  },
  async status(signal?: AbortSignal) {
    return emailStatusSchema.parse(await request('status', undefined, signal));
  },
};
