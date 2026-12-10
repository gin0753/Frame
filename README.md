# FRAME

A cinematic movie discovery interface built with Next.js, React and TypeScript. The Homepage displays weekly TMDB Trending, Popular movies and genre filtering over its loaded selection through the server-only NestJS Catalog. The Spring collection and verified Blender recognition selection remain static editorial content. Six licensed Blender fixtures are preserved for deterministic regression tests. Login, registration and Header account controls use the same-origin NestJS authentication API.

## Run locally

Use Node 22.13+ (validated with 24.16.0) and pnpm 10.34.9, pinned in `packageManager`. Enable pnpm through Corepack if needed (`corepack enable pnpm`), then install from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open http://127.0.0.1:3000. For a production preview, run `pnpm run build` followed by `pnpm --filter @frame/web run start`.

```sh
pnpm run lint
pnpm run typecheck
pnpm test
pnpm run build
pnpm run format:check
```

Production Homepage visual/accessibility and synthetic lab-performance checks reuse the transport harness. After `pnpm run api:build` and `pnpm run build`, set `FRAME_HOMEPAGE_ACCEPTANCE=true` and run `node --test --test-name-pattern="production Homepage" tests/transport/transport.test.cjs`. It uses owned local servers, seven viewport widths and synthetic provider data; evidence stays under ignored `tmp/stage34b`. Use `FRAME_CHROMIUM_EXECUTABLE` for an installed Chromium override when needed. These checks do not certify field Core Web Vitals, screen readers or provider rights. The separate fixture visual suite is `node --test tests/visual/catalog-images.test.cjs`.

## Architecture and scope

`apps/web`, `apps/api` and `packages/contracts` are active pnpm workspaces. Shared runtime HTTP schemas live in [contracts](packages/contracts/README.md). The web app uses App Router server rendering, small client regions for Radix navigation, Embla rails and genre filtering, and a provider-independent movie presentation model. No task orchestrator or global state library is needed.

- [Product specification](docs/product-specification.md)
- [Architecture](docs/architecture.md)
- [Data and API design](docs/data-and-api-design.md)
- [Roadmap](docs/master-roadmap.md)
- [Repository and transport ADR](docs/decisions/adr-001-repository-and-transport.md)
- [Image licensing and provenance](docs/movie-assets.md)
- [Quality debt and integration gates](docs/engineering-debt.md)
- [Representative visuals and verification context](docs/evidence/README.md)

The four architecture-baseline documents are frozen design decisions. Their dated status observations are historical; current implementation limitations and integration gates live in the maintained quality-debt document.

## Local API routing

For live Homepage data, configure server-only `FRAME_API_ORIGIN` in `apps/web/.env.local` using `apps/web/.env.example`, and start the API with private TMDB configuration described below. Missing configuration or provider outages leave honest unavailable live sections while editorial content remains usable. Server Homepage reads go directly to Nest and do not need the local browser proxy. Local browser authentication additionally requires the explicit `FRAME_LOCAL_API_PROXY=true` opt-in: the rewrite preserves `/api/v1/*` to the trusted loopback origin. Restart development or rebuild a production preview after configuration changes. The API defaults to `127.0.0.1:3001`; web defaults to port 3000.

`FRAME_API_ORIGIN` is server-only; never expose it through `NEXT_PUBLIC_*` or `next.config.env`. Future deployment ingress owns same-origin API routing; leave the local proxy disabled in deployment builds. Actual forwarding, proxy trust, cookies and cache isolation require integration verification; see the ADR and quality gates.

### Full-stack local authentication (Windows PowerShell)

Use the established two-terminal workflow from the repository root. `pnpm dev` remains a web-only alias. First prepare the normal local development database following [API database operations](apps/api/README.md#local-postgresql-and-migrations): run `pnpm db:init` only if `.env.database.local` is absent, start the development service with `docker compose --env-file .env.database.local up -d --no-deps --wait database`, then explicitly apply reviewed migrations with `pnpm db:migrate` when needed. Startup never runs migrations or resets a database. Disposable E2E runs must use their separately owned test container and isolated schema instead. Never stop an unknown port owner.

Terminal 1:

```powershell
pnpm dev:api
```

Terminal 2:

```powershell
pnpm dev:web
```

Only the development package scripts preload non-secret `config/local-development.cjs`: this enables the existing guarded browser proxy and defaults the API's allowed web origin to `http://127.0.0.1:3000`, preserving explicit operator settings. The API also loads optional root `.env.database.local` and `apps/api/.env.tmdb.local`; it preserves private catalog configuration and source watching. Inherited shell values win over these files, so an explicit isolated `DATABASE_URL` remains authoritative. Later API env files override earlier file values; the preload fills only missing settings. Remove stale shell overrides before using the normal local database.

Keep `FRAME_API_ORIGIN=http://127.0.0.1:3001` in ignored `apps/web/.env.local`, using the web example file. Next's existing env loading and custom origins remain supported; an enabled browser proxy still rejects non-loopback destinations. The development script's process-level proxy default takes precedence over `.env.local`; explicitly set `$env:FRAME_LOCAL_API_PROXY='false'` in the web terminal to opt out. Changing API/web ports requires matching origin settings in their respective terminals.

Build and production-start scripts do **not** load development defaults or local database credentials. Keep the local proxy false/unset in deployment and ordinary production builds; explicit local preview opt-in remains supported. Use `http://127.0.0.1:3000` consistently. Stop your own servers with Ctrl+C before restarting; Next reads rewrite configuration at startup.

Keep one API terminal and one web terminal. After Ctrl+C, wait for the PowerShell prompt; if Windows asks `Terminate batch job (Y/N)?`, answer `Y`. A failed API listener can leave `tsx watch` alive: another contracts build can restart it and reclaim port 3001. Stop that original watcher before retrying. If Next reports another development server or switches away from port 3000, return to the original web terminal and stop it rather than starting another instance. Background verification servers must be shut down before returning to this workflow; a successful request to an older server does not verify a fresh startup.

Before signing in, verify API `http://127.0.0.1:3001/api/v1/ready` returns **200**, and both direct and web-proxied `/api/v1/me` return **401** without a session. A web-only **404** indicates the rewrite is missing; **503** readiness indicates database configuration/connectivity needs attention. PowerShell `Invoke-WebRequest` throws for the expected 401, so inspect its response status or use `curl.exe -i`. An unavailable account connection is deliberately shown as recovery, not as confirmed logout. No TMDB credential is required for authentication.

If the prepared local database is stopped, start Docker Desktop, then run `docker compose --env-file .env.database.local start --wait database` to start only the existing development service. This preserves its volume and leaves the test service alone. If the service has never been created or migrations are missing, follow the explicit database preparation above; do not reset data to resolve a startup failure.

## Design and interaction conventions

Tokens are centralized in `apps/web/src/app/globals.css`: canvas `#101113`, surface `#1C1E22`, text `#F4F2EE` / `#A7A8AC` and accent `#D99C67`. Bundled Inter handles interface typography; Instrument Serif is reserved for editorial accents. Reuse `container-shell` and `section-space` for responsive rhythm.

Preserve the cinematic Homepage, responsive crops, 48px action controls, visible focus, native disclosure semantics, Radix focus restoration, Embla swipe behavior and genre scroll-reset correction. Feedback is restrained CSS with reduced-motion fallbacks. Blender imagery remains bundled locally with responsive Next image optimization and attribution; its poster-format artwork is disclosed still cropping, not official theatrical posters. TMDB artwork uses validated provider URLs without the retaining Next image optimizer. Header Account shows Sign In, authenticated identity/logout or connection recovery according to session state.

The live featured Hero selects up to five eligible Trending films in provider order, with one detail enrichment for the first film. Its small client crossfade uses a five-second countdown, lower-right pagination dots, a subtle Play/Pause control and horizontal touch gestures. Keyboard focus and document visibility suspend playback; pointer hover and mouse-created focus allow playback; Reduced Motion starts paused and removes transition motion. Only the first backdrop is preloaded at high priority, with one normal-priority lookahead after hydration. Backdrop, content, active pagination and accessibility position follow the displayed film together after the requested artwork loads or reaches its neutral fallback. Selection and Catalog reads remain server-only; slide navigation makes no metadata requests. The static fixture Hero remains available for deterministic regression coverage.

## Documentation policy

Keep public documentation lean: product, design, architecture, contracts, essential ADRs, licensing and concise operational guidance. Maintain current risks in one place. Internal execution reports, raw traces, collector scripts, large JSON bundles and duplicate screenshots remain local archival material rather than public documentation. Do not rewrite historical results or delete evidence to clean the repository. The evidence entry point explains local restoration and its accepted single-disk risk.

## API verification

See [API operations](apps/api/README.md) for runtime variables, security boundaries, shutdown and the health contract. API scripts: `api:dev`, `api:build`, `api:start`, `api:test`, `api:typecheck`, `api:lint`. Existing web scripts retain their purposes.

`pnpm run test:transport` runs real HTTP, Chromium through the Next rewrite, a temporary Next server-only consumer, failure cases and isolated shutdown checks. Install Chromium with `pnpm exec playwright install chromium` or set `FRAME_CHROMIUM_EXECUTABLE`. Do not run another Next process during this test. The temporary consumer is removed before the production preview build. Production server-side transport and POSIX signal delivery require separate verification; see [ADR-001](docs/decisions/adr-001-repository-and-transport.md).

Stage 1.3 provides local PostgreSQL, Prisma migrations and a DI-managed database client. `/api/v1/health` remains process liveness; `/api/v1/ready` checks real database connectivity. See [API operations](apps/api/README.md#local-postgresql-and-migrations) for `db:init`, `db:up`, `db:migrate`, `db:test` and `db:down`. Public Catalog reads, the live Homepage and session authentication are implemented.

## Package manager and delivery tooling

The TMDB adapter is disabled by default; Stage 2.2 adds normalized Trending, Popular, genre and movie-detail reads. For private configuration and the explicitly invoked live verification command, see [API provider instructions](apps/api/README.md#internal-tmdb-provider-stage-21). Frontend/contract checks require no TMDB credential. Trending provisionally accepts only omitted page/page=1 (default week); multi-page support remains UNVERIFIED. Popular supports pages 1–500. See the API README for normalized semantics, real HTTP tests and limitations. Stage 2.3 coalesces concurrent catalog/configuration reads with bounded shared ownership. Retained provider caching remains disabled and enablement is BLOCKED pending rights verification; see ADR-003 and the API README for policy/diagnostics/tests. Stage 2.4 prepares neutral missing/failed artwork and verifies fixture/presentation compatibility; Stage 3.2 connects the Homepage to live Catalog reads with independent section boundaries. The TMDB notice and linked official logo are present in Footer Credits; full applicable terms and provider rights remain unresolved. See [image and attribution preparation](apps/api/README.md#stage-24-image-and-attribution-preparation).

Use pnpm exclusively for installs and project scripts. `pnpm-workspace.yaml` includes `apps/web`, `apps/api` and `packages/contracts`; the root `pnpm-lock.yaml` is canonical. Native dependency install scripts are limited to the existing esbuild, fsevents and unrs-resolver tooling. Keep the default isolated workspace dependency layout; do not enable shameful hoisting to resolve missing declarations.

CI and deployment jobs should enable the pinned pnpm version, run `pnpm install --frozen-lockfile` from the repository root, then invoke the same web/API build commands listed above. Do not run a workspace-only install without the root lockfile. Web production preview uses `pnpm --filter @frame/web run start`; API production startup uses `pnpm run api:start` after `pnpm run api:build`. No CI workflow, deployment provider configuration or production infrastructure is currently checked in, so hosted installation/deployment remains unverified. Environment files, loopback defaults, rewrite opt-in and ingress responsibilities are unchanged.

Run `pnpm run contracts:test`, `pnpm run contracts:lint` and `pnpm run openapi:check` alongside application checks. `pnpm run openapi:generate` creates validated, deterministic OpenAPI 3.1 JSON under ignored `tmp/openapi/`; no documentation route or Swagger UI is exposed. App build/dev/typecheck scripts build the shared package first. See [contract ownership and boundaries](packages/contracts/README.md).
