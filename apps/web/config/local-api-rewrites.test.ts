// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { localApiRewrites } from './local-api-rewrites';
import nextConfig from '../next.config';
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from 'next/constants';

it('allows the intentional email response floor in development without changing the production proxy budget', () => {
  expect(nextConfig(PHASE_DEVELOPMENT_SERVER).experimental?.proxyTimeout).toBe(
    5000,
  );
  expect(nextConfig(PHASE_PRODUCTION_BUILD).experimental?.proxyTimeout).toBe(
    3000,
  );
});

const require = createRequire(import.meta.url);
const nextEnv = require.resolve('@next/env', {
  paths: [require.resolve('next/package.json')],
});
const developmentDefaults = resolve('../../config/local-development.cjs');

function startupEnvironment(
  development: boolean,
  overrides: Record<string, string> = {},
) {
  const directory = mkdtempSync(join(tmpdir(), 'frame-local-dev-'));
  try {
    writeFileSync(
      join(directory, '.env.local'),
      'FRAME_LOCAL_API_PROXY=false\nFRAME_API_ORIGIN=http://127.0.0.1:3999\n',
    );
    const env = { ...process.env };
    for (const key of [
      'FRAME_LOCAL_API_PROXY',
      'FRAME_API_ORIGIN',
      'FRAME_WEB_ORIGIN',
      '__NEXT_PROCESSED_ENV',
    ])
      delete env[key];
    const output = execFileSync(
      process.execPath,
      [
        ...(development ? [`--require=${developmentDefaults}`] : []),
        '-e',
        `require(${JSON.stringify(nextEnv)}).loadEnvConfig(process.cwd(), ${development}, {info(){}, error(){}}); process.stdout.write(JSON.stringify({FRAME_LOCAL_API_PROXY:process.env.FRAME_LOCAL_API_PROXY,FRAME_API_ORIGIN:process.env.FRAME_API_ORIGIN,FRAME_WEB_ORIGIN:process.env.FRAME_WEB_ORIGIN}));`,
      ],
      {
        cwd: directory,
        env: {
          ...env,
          NODE_ENV: development ? 'development' : 'production',
          ...overrides,
        },
        encoding: 'utf8',
      },
    );
    return JSON.parse(output);
  } finally {
    if (!directory.startsWith(join(tmpdir(), 'frame-local-dev-')))
      throw new Error('Unexpected temporary directory; preserved.');
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('development script environment boundary', () => {
  it('enables browser routing while retaining the configured local API origin', () => {
    const environment = startupEnvironment(true);
    expect(environment.FRAME_WEB_ORIGIN).toBe('http://127.0.0.1:3000');
    expect(localApiRewrites(environment)).toEqual([
      {
        source: '/api/v1/:path*',
        destination: 'http://127.0.0.1:3999/api/v1/:path*',
      },
    ]);
  });

  it('preserves explicit shell opt-out and origin overrides', () => {
    const overrides = {
      FRAME_LOCAL_API_PROXY: 'false',
      FRAME_API_ORIGIN: 'http://127.0.0.1:4001',
      FRAME_WEB_ORIGIN: 'http://127.0.0.1:4000',
    };
    expect(startupEnvironment(true, overrides)).toEqual(overrides);
  });

  it('does not enable the proxy for a production process', () => {
    const environment = startupEnvironment(false);
    expect(environment.FRAME_WEB_ORIGIN).toBeUndefined();
    expect(localApiRewrites(environment)).toEqual([]);
  });
});

describe('local API transport configuration', () => {
  it('leaves routing to deployment ingress unless explicitly enabled', () => {
    expect(localApiRewrites({})).toEqual([]);
    expect(
      localApiRewrites({
        FRAME_LOCAL_API_PROXY: 'false',
        FRAME_API_ORIGIN: 'https://api.internal.example',
      }),
    ).toEqual([]);
  });

  it.each([
    'http://127.0.0.1:3001',
    'http://localhost:3001/',
    'http://[::1]:3001',
    'https://localhost:3001',
  ])('preserves the API prefix for %s', (origin) => {
    expect(
      localApiRewrites({
        FRAME_LOCAL_API_PROXY: 'true',
        FRAME_API_ORIGIN: origin,
      }),
    ).toEqual([
      {
        source: '/api/v1/:path*',
        destination: `${new URL(origin).origin}/api/v1/:path*`,
      },
    ]);
  });

  it.each([
    undefined,
    '',
    'not-an-origin',
    'https://api.example.com',
    'file:///tmp/api',
    'http://127.0.0.1:3001/api/v1',
    'http://127.0.0.1:3001/../',
    'http://127.0.0.1:3001?target=other',
    'http://127.0.0.1:3001#fragment',
    'http://operator:private-value@localhost:3001',
    ' http://localhost:3001',
    'http://localhost:3001\\api',
  ])('fails closed for an unsafe local origin (%s)', (origin) => {
    expect(() =>
      localApiRewrites({
        FRAME_LOCAL_API_PROXY: 'true',
        FRAME_API_ORIGIN: origin,
      }),
    ).toThrow('requires FRAME_API_ORIGIN');
  });

  it('does not echo credentials supplied in invalid configuration', () => {
    expect(() =>
      localApiRewrites({
        FRAME_LOCAL_API_PROXY: 'true',
        FRAME_API_ORIGIN: 'http://operator:private-value@localhost:3001',
      }),
    ).toThrow(
      /^Local API proxy requires FRAME_API_ORIGIN as a loopback HTTP\(S\) origin without credentials, path, query or fragment\.$/,
    );
  });

  it('rejects ambiguous enablement rather than enabling accidentally', () => {
    expect(() => localApiRewrites({ FRAME_LOCAL_API_PROXY: '1' })).toThrow(
      'must be true or false',
    );
  });
});

it('allows React eval only in development email-page CSP and preserves every production directive', async () => {
  const dev = await nextConfig(PHASE_DEVELOPMENT_SERVER).headers!();
  const prod = await nextConfig(PHASE_PRODUCTION_BUILD).headers!();
  const { PHASE_PRODUCTION_SERVER } = await import('next/constants');
  const server = await nextConfig(PHASE_PRODUCTION_SERVER).headers!();
  expect(server).toEqual(prod);
  const productionEmail = prod.find((rule) =>
    rule.source.includes('forgot-password'),
  )!;
  const developmentEmail = dev.find(
    (rule) => rule.source === productionEmail.source,
  )!;
  const productionCsp = productionEmail.headers.find(
    (h) => h.key === 'Content-Security-Policy',
  )!.value;
  const developmentCsp = developmentEmail.headers.find(
    (h) => h.key === 'Content-Security-Policy',
  )!.value;
  expect(productionCsp).not.toContain('unsafe-eval');
  expect(developmentCsp).toContain(
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  );
  expect(developmentCsp.replace(" 'unsafe-eval'", '')).toBe(productionCsp);
  expect(
    dev.map((rule) => ({
      ...rule,
      headers: rule.headers.map((h) => ({
        ...h,
        value: h.value.replace(" 'unsafe-eval'", ''),
      })),
    })),
  ).toEqual(prod);
  vi.stubEnv('NODE_ENV', 'production');
  try {
    expect(await nextConfig(PHASE_DEVELOPMENT_SERVER).headers!()).toEqual(prod);
  } finally {
    vi.unstubAllEnvs();
  }
});
