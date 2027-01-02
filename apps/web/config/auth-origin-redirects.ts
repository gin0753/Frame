import type { NextConfig } from 'next';

/** Native redirects run before auth rendering and local API rewrites. Next's
 * Proxy adapter normalizes loopback redirect URLs, so use ingress redirects. */
export function authOriginRedirects(
  raw: string | undefined,
  nodeEnv: string | undefined,
): Awaited<ReturnType<NonNullable<NextConfig['redirects']>>> {
  const value =
    raw ?? (nodeEnv === 'production' ? '' : 'http://localhost:3000');
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    throw new Error('Invalid FRAME_WEB_ORIGIN');
  }
  if (
    origin.origin !== value ||
    !['http:', 'https:'].includes(origin.protocol) ||
    (nodeEnv === 'production' && origin.protocol !== 'https:')
  )
    throw new Error('Invalid FRAME_WEB_ORIGIN');
  const missing = [
    {
      type: 'header' as const,
      key: 'host',
      value: origin.host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    },
  ];
  return [
    {
      source: '/api/v1/auth/google',
      destination: `${origin.origin}/register`,
      statusCode: 303,
      missing,
      has: [{ type: 'query', key: 'source', value: 'register' }],
    },
    {
      source: '/api/v1/auth/google',
      destination: `${origin.origin}/login`,
      statusCode: 303,
      missing,
    },
    ...['/login', '/register', '/check-email', '/verify-email', '/api/v1/auth/google/:path+'].map((source) => ({
      source,
      destination: `${origin.origin}${source}`,
      statusCode: 303,
      missing,
    })),
  ];
}
