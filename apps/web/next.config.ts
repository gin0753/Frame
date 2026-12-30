import { apiOrigin } from './config/api-origin.ts';
import type { NextConfig } from 'next';
import { localApiRewrites } from './config/local-api-rewrites.ts';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';
import { authOriginRedirects } from './config/auth-origin-redirects.ts';

apiOrigin(process.env.FRAME_API_ORIGIN);
const nextConfig: NextConfig = {
  async redirects() {
    return authOriginRedirects(
      process.env.FRAME_WEB_ORIGIN,
      process.env.NODE_ENV,
    );
  },
  images: {
    remotePatterns: ['w185', 'w500', 'w1280'].map((size) => ({
      protocol: 'https' as const,
      hostname: 'image.tmdb.org',
      port: '',
      pathname: `/t/p/${size}/*`,
      search: '',
    })),
  },
  experimental: { proxyTimeout: 3000 },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value:
              "img-src 'self' data: https://image.tmdb.org https://lh3.googleusercontent.com https://lh4.googleusercontent.com",
          },
        ],
      },
      {
        source:
          '/:path(forgot-password|check-email|verify-email|reset-password)',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: localApiRewrites({
        FRAME_LOCAL_API_PROXY: process.env.FRAME_LOCAL_API_PROXY,
        FRAME_API_ORIGIN: process.env.FRAME_API_ORIGIN,
      }),
      afterFiles: [],
      fallback: [],
    };
  },
};

export default function config(phase: string): NextConfig {
  return {
    ...nextConfig,
    async headers() {
      const rules = await nextConfig.headers!();
      // React's development diagnostics use eval. Never relax build/start CSP.
      if (
        phase !== PHASE_DEVELOPMENT_SERVER ||
        process.env.NODE_ENV === 'production'
      )
        return rules;
      return rules.map((rule) => ({
        ...rule,
        headers: rule.headers.map((header) =>
          header.key === 'Content-Security-Policy'
            ? {
                ...header,
                value: header.value.replace(
                  "script-src 'self' 'unsafe-inline'",
                  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
                ),
              }
            : header,
        ),
      }));
    },
    experimental: {
      ...nextConfig.experimental,
      // Email requests intentionally wait 2.5s. Cold development registration
      // exceeded the old 3s proxy budget and failed after mail was delivered.
      // Leave processing headroom locally; production and backend limits stay.
      proxyTimeout: phase === PHASE_DEVELOPMENT_SERVER ? 5000 : 3000,
    },
    // Prototype entries are not routes (or bundle entry points) in production.
    pageExtensions: [
      'tsx',
      'ts',
      'jsx',
      'js',
      ...(phase === PHASE_DEVELOPMENT_SERVER ? ['dev.tsx'] : []),
    ],
  };
}
