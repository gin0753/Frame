# FRAME — Technical Architecture (V1)

**Status:** Stage 0.3 baseline, amended by the approved Stage 7.2B frontend state decision on 13 December 2026 · **Baseline date:** 2026-10-23

## 1. Design goals

Independent, maintainable backend; high-end front-end; typed API boundaries; explicit TMDB dependency; secure account-scoped data; clear SSR/cache choices; affordable and understandable deployment. Avoid premature distribution, complexity and vendor lock-in.

## 2. Logical architecture

```text
Browser
  └─ Next.js / React web app (SSR/RSC where helpful; client islands for interactions)
       ├─ UI/design system/motion
       ├─ URL search/filter/pagination state
       ├─ client query/mutation + optimistic feedback
       └─ typed FRAME API client
                │ HTTPS, credentials where applicable
                ▼
         NestJS API (modular monolith)
           ├─ Auth / Sessions
           ├─ Catalog / TMDB adapter ─────► TMDB API
           ├─ Library (watchlist/favorites/watched)
           ├─ Ratings / Reviews
           ├─ Recommendations (explainable rules)
           └─ Health / Observability
                │
         Prisma data access
                │
         PostgreSQL (FRAME-owned user data + operational records)
```

**Principle:** The browser must not directly use a private TMDB token. Movie metadata comes from TMDB via a backend adapter; user data belongs to FRAME. Avoid persisting a parallel full movie catalog unless a demonstrated product need arises.

## 3. Repository and module boundaries

Target monorepo layout (adapt current repository rather than replacing the existing visual prototype):

```text
apps/web/            # Next.js frontend
apps/api/            # NestJS REST API
packages/contracts/  # versioned DTO schemas and API types, no ORM leakage
packages/ui/         # only if genuine cross-app reuse; otherwise apps/web
infra/               # deploy/env templates
docs/                # four Stage 0.3 documents; future decision records
```

NestJS modules: `auth`, `users`, `catalog`, `library`, `ratings-reviews`, `recommendations`, `health`. Modules communicate through application services/interfaces, not by reaching into another module's internal Prisma tables. Controllers validate inputs and map response DTOs; services enforce business rules; repositories/adapters contain persistence/external calls.

**Current state:** the pnpm workspace includes the Next.js web application, NestJS API, PostgreSQL/Prisma and shared runtime contracts. Stage 7.2A supplies the conditionally accepted, production-disabled Library API. Stage 7.2B establishes the Redux Toolkit and TanStack Query foundation described below. Preserve existing shadcn/Radix primitives, Embla, Motion and frontend organization. Do not add a CMS, extra service or `packages/ui` without a demonstrated need.

## 4. Rendering, state and performance

**Frozen project-wide decision, Stage 7.2B — completed with conditions, owner accepted on 13 December 2026:** FRAME prioritizes commercially adopted, job-relevant tools, maintainability and delivery value. Redux Toolkit with React Redux owns global client state; TanStack Query owns client-side server state; React local state owns component-local interactions; URLs own navigation/search/filter/sort/page state; appropriate public server-rendered data continues through the existing Next.js architecture. All subsequent features must follow these boundaries. Material deviations require owner approval. Do not add RTK Query, Zustand, custom global stores or parallel query-cache frameworks, or duplicate authoritative server state. This supersedes the original baseline's instruction to defer global-state dependencies. Local acceptance is not production release certification.

- Use Next.js server rendering for discoverable public pages and metadata when feasible. Limit client components to genuinely interactive controls, carousels, user actions, and forms.
- **URL state:** `q`, genres, years, sort, page; support refresh/back/share.
- **Global client state:** Redux owns the canonical client authentication snapshot, account/lifecycle scope and shared background-motion preference. Context hooks may project Redux values or expose auth actions, but must not keep another authoritative copy. Credentials and session tokens never enter Redux. Background-motion persistence retains the existing public preference key; it is not private Library storage.
- **Client server state:** TanStack Query owns membership/collection data, loading/error state, in-flight query deduplication, cancellation, mutations and invalidation. Confirmed memberships live only in per-movie Query entries, never Redux. Collection Query data retains metadata, order and pagination; membership fields are normalized into the same per-movie entries, and collection consumers read their shared membership state. Private keys begin `['private', feature, userId, generation, ...]`; Library keys include all collection query inputs. Public client query keys must use a separate feature namespace and explicit freshness policy.
- **Local UI state:** drawers, dialogs, drafts, hover and renderer interactions stay local. Native browser signals such as visibility, media queries, intersections and third-party carousel subscriptions are external inputs, not competing global stores. Their existing hooks and renderer-owned resources remain appropriate.
- **Forms:** local form state with shared runtime validation for submitted API input.
- Images: responsive sizing, lazy load below fold, correctly configured allowed sources, fallbacks; no uncontrolled request fan-out.
- Performance: measure LCP/INP/CLS, hydration cost, JS bundles and animation smoothness; accommodate reduced motion.

`StateProvider` creates a fresh Redux store and QueryClient for each mounted application/server render; there are no module-singleton stores or Query clients. AuthProvider composes it while retaining the existing `useAuth` action interface. Typed Redux hooks live in `apps/web/src/state/hooks.ts`. Server Components neither read nor mutate these client stores, and passing server-rendered children through the provider does not turn public page composition into client fetching. This follows the [Redux App Router guidance](https://redux.js.org/usage/nextjs).

Authentication publication is authoritative in Redux. TanStack performs cancellable, non-retained session checks; results publish to Redux and the transport Query is removed. AuthProvider retains only necessary security-action coordination: serialization of cookie-changing actions, ordering of profile/password responses, abort signals for security actions and confirmed revocation handling. These are auth business safeguards, not a second cache or global store. Redux listener middleware synchronously cancels/removes private queries on account/lifecycle retirement. Pending TanStack mutations retain their original scoped intent until they settle; every queued send and response publication checks the captured account/generation. They cannot be retargeted to a new account. The expected-account API header remains the actual cross-account server boundary.

Library uses [TanStack mutation scopes](https://tanstack.com/query/latest/docs/framework/react/guides/mutations) for per-movie serialization and cross-movie concurrency. Pending mutation variables supply optimistic partial patches over confirmed Query data, following the [shared optimistic-state model](https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates). There are no whole-object rollback snapshots or manual queue registries. Required domain logic is limited to one-microtask membership transport batching (at most 100 IDs), independent flag/date invariants, stale-scope checks and ambiguous-write reconciliation before the queue continues. PATCH is never blindly retried. Queries are invalidated through TanStack; only the last pending Library mutation refetches active collections, preserving backend filtering, order and totals. See the [Library consumer contract](../apps/web/src/features/library/README.md).

Stage 7.3B.1 adds URL-driven reactive filter drafts without changing state ownership or public Discover fetching. Library bulk removal uses a scoped TanStack mutation, excludes conflicting local single/bulk writes, cancels older reads, and resets/refetches canonical memberships and collection queries after settlement. It does not project bulk optimistic snapshots. The API performs one collection-specific transaction without catalog resolution; a per-owner transaction advisory lock orders single and bulk Library writes, including first inserts. Whole clearing is independent of filters/pages and the catalog candidate limit. No new tables, dependencies, queues or cache frameworks are introduced.

Stage 7.3C reuses the accepted C+B2 diverse Grid Motion renderer and seeded row allocator for populated Library atmosphere. A component-local, account/generation-scoped visual derivation reads only already acquired Library Query metadata and canonical memberships across all three collections. It contains at most 24 validated decorative artwork URLs, prefers backdrops with poster fallback, and retains seed/row assignments through sparse populated navigation, filters/no-results, sorting, pagination, membership changes, Query reset, revalidation and ordinary garbage collection. Artwork derivation performs no metadata transport or persistence and introduces no authoritative state. The pool observes existing canonical membership Queries through `useLibraryMemberships` for at most 24 scoped IDs; bulk reset therefore refetches those memberships via the shared batcher even outside the visible page. Confirmed all-false data retires artwork, while other memberships, optimistic pending intents and unknown/failed reads preserve the appropriate eligibility rules. No membership copy, endpoint or metadata fetch is added. Query acquisition age, staleness, inactivity and GC are not provider retention deadlines; the erroneous five-minute artwork cutoff is removed without changing Query timing. Current contracts expose no timed artwork expiry; actual expired/unavailable images retire through the existing image-failure path. Known all-false memberships exclude their artwork; account retirement and view unmount release the local visual pool. One eligible film uses a static cinematic backdrop, two use a static diptych and three or more use Grid Motion. Reduced motion uses a personalized static composition where artwork is available; initial loading, no usable artwork, actual failure and renderer failure use the static warm fallback. Confirmed genuinely empty current collections retain Side Ray independently of other collections and Query freshness. The renderer pauses resources during transient navigation and hidden/offscreen activity, and unmounts on account retirement or motion restriction. Provider rights/retention and production activation gates remain unresolved; no provider residency limit or backend cache policy is extended by this frontend lifecycle correction.

The account header is not exact server-session binding. Same-account session replacement in another tab and already authenticated/committed requests remain documented limitations; no cross-tab session coordination or private-state persistence is introduced. Stage 7.2B adds no production Library UI, and the backend production access restriction remains intact.

## 5. API and trust boundaries

The browser calls FRAME REST endpoints under `/api/v1`. Backend authenticates/authorizes independently of the UI, validates all input at runtime and never trusts client-supplied ownership IDs. TMDB adapter handles key storage, request timeouts, upstream failures, response normalization, image URL policies, attribution and constrained retries. Client does not depend on raw TMDB response shapes.

**Security baseline:** HTTPS, CSRF protection for cookie-authenticated mutations, HttpOnly/Secure/SameSite session cookies, throttled auth endpoints, password hashing by established library, session revocation/logout, access-control checks on every personal resource, redaction of tokens and private content in logs, safe error payloads. The same-origin cookie topology below is settled; record environment-specific ingress and session-security details before the relevant implementation gates. Restrict CORS to explicitly required trusted origins; V1 browser access uses same origin.

### Settled routing design; deployment behavior requires verification

Deployment ingress routes same-origin browser `/api/v1/*` requests to NestJS, preserving the prefix, and all other web requests to Next.js. NestJS owns validation and business logic; do not duplicate it in Next route handlers. Local integration must provide equivalent routing before browser API work. CORS is not a substitute for this design and need not enable arbitrary origins.

Server Components use a **server-only `FRAME_API_ORIGIN`** plus `/api/v1`; never expose that origin or TMDB credentials through `NEXT_PUBLIC_*`. Use a fixed trusted origin, not a request-controlled URL. Public catalogue fetches forward no session cookies. Owner-scoped server fetches forward only the FRAME session cookie to that trusted API, use `cache: 'no-store'`, and do not enter shared Next caches. Session issuance/logout occurs through browser same-origin endpoints; do not rely on an RSC fetch to relay `Set-Cookie` to the browser.

Use an opaque session cookie with HttpOnly/Secure and SameSite=Lax in deployment, host-only, Path=/; enforce Origin/CSRF checks for unsafe browser methods. Stage 7 specifies expiry, rotation and revocation details before auth code. Stage 1 must verify ingress prefix/headers, server connectivity, trusted proxy handling, local parity and secret isolation; Stage 7 verifies cookie forwarding, issuance/deletion and CSRF end-to-end; Stage 14 repeats against the chosen deployment. These are verification requirements, not assertions of working infrastructure.

## 6. Data and caching ownership

| Data                        | System of record                       | Cache strategy                                                                                |
| --------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Movie metadata/images       | TMDB                                   | Backend bounded TTL/stale policy, provider-aware; frontend server/client cache where suitable |
| User/account/session        | FRAME PostgreSQL                       | Never public-cache credentials or session resources                                           |
| Watchlist/Favorites/Watched | FRAME PostgreSQL                       | Private query cache, invalidate after mutation                                                |
| Ratings/private reviews     | FRAME PostgreSQL                       | Private query cache, owner authorization                                                      |
| Recommendations             | Derived from TMDB + FRAME user signals | Short, private cache; invalidate when user signals change                                     |

Suggested initial catalog TTLs are configuration, not invariants: discovery lists 15–60 minutes; film details 6–24 hours; negative cache short. Control requests, document staleness and honour TMDB's then-current license/attribution/cache rules. Never blindly share personalized cache responses.

The backend bounded cache is the public catalogue freshness authority. Begin public Next server fetches with `cache: 'no-store'` to avoid stacked TTLs; add Next revalidation only with an explicit combined staleness budget. Anonymous catalogue responses alone may be shared. All `/auth`, `/me` and personalized responses send `Cache-Control: private, no-store`; ingress/CDN must bypass them and responses carrying session cookies. Do not persist private data in shared RSC caches, browser storage or a public service-worker cache. An in-memory client cache is optional, user/session-scoped and cleared on logout/account switch. Invalidate affected private views after mutations; never add Redis or three cache layers by default.

### Homepage composition and progressive failure

**Decision:** keep `apps/web/src/app/page.tsx` as server composition with existing Hero/MovieRail/MovieCard and narrow interactive islands. Add a small server-side composition function beside the existing movie data boundary; it calls typed FRAME endpoints and adapts DTOs to presentation models. It is not a generic content engine and needs no CMS or Homepage microservice.

| Existing section | Source and fallback                                                                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Hero             | First eligible trending candidate with usable title/artwork; fetch one detail for overview/runtime. Try at most one alternate if absent. Partial detail failure uses summary/omitted optional metadata; if no eligible movie exists, preserve the region with an honest unavailable/retry state. |
| Trending Now     | Weekly trending endpoint, de-duplicated within the rail; permitted stale backend data before section error state.                                                                                                                                                                                |
| Popular Films    | Popular endpoint, independent of trending; do not reorder trending and call it popularity.                                                                                                                                                                                                       |
| Editorial banner | Retain the existing local Spring artwork, copy and genre anchor with Blender provenance; no automatic conversion to a different film.                                                                                                                                                            |
| Recognition rail | Small source-controlled, verified editorial selection using existing recognition evidence; retained fixtures are allowed and clearly described. New TMDB associations require verified IDs. Never infer awards/critics from votes.                                                               |
| Genre Browser    | Genre names/IDs from the genre dictionary and a bounded, labeled Homepage preview pool from successful rails. Counts mean loaded preview matches, not catalogue totals. Preserve filtering/disclosure; full remote discovery belongs to Stage 4.                                                 |

Fetch independent sources concurrently with bounded timeouts, catching failures per section; avoid a single rejecting `Promise.all` or card-by-card detail requests. Give each async section a Suspense/loading boundary with stable artwork geometry and its own typed empty/error/retry state. Keep route-level loading as a coarse fallback. Header, footer, editorial content and healthy sections remain usable during an outage. Retry only the failed section where feasible. Hero delay does not block rails; maintain heading semantics when a section is unavailable. No invented fixture-as-live ranking or fabricated metadata.

### Image and attribution policy

Allow HTTPS `image.tmdb.org` only for provider image URLs, with explicit supported size/path patterns in Next image configuration and backend URL construction; retain local `/images/films/*` assets. No arbitrary upstream hosts/SVGs or hotlinked third-party posters. Select bounded poster/backdrop sizes, reserve 2:3 and 16:9 geometry, provide responsive `sizes`, preload only the Hero, and lazy-load below fold. Missing/failed artwork uses a designed local neutral fallback at the same dimensions, never unrelated film artwork. Preserve existing object-fit/crop conventions and optional editorial focal positions; verify Hero crops at mobile widths rather than inventing provider focal points.

**Stage 6.7 C4 Google-avatar exception (separate from movie artwork):** Only an optional `picture` from successfully validated Google OIDC claims may populate nullable OAuthIdentity.avatarUrl and canonical PublicUser.avatarUrl. FRAME accepts HTTPS URLs parsed by the shared URL schema, with exact hosts `lh3.googleusercontent.com` or `lh4.googleusercontent.com`, default HTTPS port (omitted or explicit 443), no userinfo, fragments, whitespace, control characters, backslashes or malformed percent escapes, and at most 2048 characters. Opaque path and query are preserved, including provider sizing suffixes; no undocumented path rewrite, wildcard host permission or claim-host completeness guarantee is implied. Unsupported/missing claims become null and do not fail authentication. This narrowly amends the image-host rule for provider avatars only; TMDB construction, Next image remotePatterns and movie fallback policy remain unchanged.

C4 stores metadata only. Before Phase D renders remote avatars, enforce an image CSP limited to FRAME/local images, existing TMDB images and these two exact HTTPS avatar hosts (no wildcard/blanket HTTPS allowance); Phase D configures this image directive in Next headers as `img-src 'self' data: https://image.tmdb.org https://lh3.googleusercontent.com https://lh4.googleusercontent.com`, retaining data images for existing local placeholders. This narrow image policy does not constitute a complete production CSP or ingress certification. Use direct browser image loading, `referrerPolicy="no-referrer"`, stable geometry and initials/generic fallback on image error. Do not route avatar requests through Next image optimization or a server fetch/proxy. A CSP-enforced browser checks redirect destinations against permitted sources; off-policy redirects must fail into fallback. CSP path matching does not constrain redirected paths, so safety relies on exact host restrictions, not a supposed fixed provider path. Phase D must verify effective headers and blocked redirects in the deployed browser path before activating photo display. Direct loading discloses the visitor's IP/network metadata to Google and may send Google cookies according to browser policy; no-referrer suppresses the FRAME referring URL, not that third-party contact. Treat the stored URL as private account metadata; no public profile, analytics logging or independent photo refresh is authorized.

Provider evidence: [Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect) describes picture as optional and suitable for updating records; [Google image sizing](https://developers.google.com/people/image-sizing) illustrates opaque Googleusercontent URLs and sizing suffixes; neither guarantees a complete OIDC host list. The two hosts are a limited application policy with fallback for other claims, not a provider-wide assertion. Redirect enforcement follows [CSP3 paths and redirects](https://www.w3.org/TR/CSP3/#security-paths-and-redirects).

Keep Blender source/license credits for every retained local asset, including Spring and recognition fixtures. Add TMDB metadata/image attribution and source links separately; do not replace existing credits or imply endorsement. Stage 2 verifies then-current provider image, cache and attribution terms and the exact required presentation before live use; host permission is not a licensing determination.

## 7. Recommendation subsystem

**Stage 9.1 accepted design, 18 December 2026:** the [maintained implementation handoff](recommendations-design.md) records the approved bounded algorithm, one RecommendationsModule, existing-service reuse, evaluation request budgets, private query lifecycle and D2/G2 visual baseline. These are frozen planning decisions; the development-only prototype does not implement production recommendations. Stage 9.2 requires separate authorization and all production gates remain in force.

**Stage 9.3B C2 amendment, Owner approved 27 December 2026:** each selected genre contributes an equal positive indicator E=1. With explicit and behavioral evidence, hybrid affinity is `E - 0.40 * negative`; the negative normalization and multiplier are unchanged. Without explicit preferences, use the full existing behavioral affinity; explicit-only profiles use E. Keep raw behavioral affinity for inferred Discover source ordering and seed selection. C2 must not replace inferred-source relevance with numeric-ID ties.

V1 composes existing account-scoped signal reads, bounded Catalog candidate generation and pure TypeScript ranking/reason functions. G/R/Q/P formulas, active-feature normalization, eligibility, transient provenance and private contracts remain unchanged. Complete 12-film batches retain the highest-scoring eight, flexible related/broad opportunities and soft explicit-genre coverage. Source opportunities use the most frequent complete genre in the provisional score-ordered top twelve as a fixed per-batch reference. Subsequent concentration exchanges measure every actual output genre, reduce excess above seven where possible and never worsen another genre's excess. Only unprotected positions change; ties use numeric IDs, and no randomization, new weights, generalized engine or infrastructure is introduced. Missing alternatives preserve score-based filling. See the maintained handoff for exact safeguards and before/after evidence. This approval does not close Stage 9.3B, begin Stage 9.4 or waive production gates.

## 8. Failure modes and resilience

- TMDB slow/down → controlled timeout; cached catalog when policy permits, readable retry/temporary unavailable states; personal library remains accessible from stored TMDB IDs and any permitted minimal cached display fields.
- Movie image missing → designed artwork fallback.
- API request fails → typed error, accessible feedback, optional retry; no optimistic state left permanently incorrect.
- Expired session → clear private cache, gate mutations, preserve safe post-login return path.
- Missing movie → stable 404; another user's private resource → non-enumerating 404; invalid query → 400.
- Database fails → health checks reflect degraded readiness, no fictitious success response.

## 9. Testing strategy

Unit: domain policies, normalization, rank rules. Integration: Prisma uniqueness/transactions and TMDB adapter (mock upstream). API e2e: auth, authorization/ownership, validation, pagination, error contracts. Frontend component/interaction: forms, inaccessible controls, URL state. Browser e2e: four-pillar golden flow including sign-out/in; keyboard and responsive smoke. CI gates: lint/typecheck/unit/integration/e2e smoke/build, with secrets excluded.

## 10. Deployment and observability

Deploy web + API + managed PostgreSQL as separable services; keep secrets and environment config per service; migrations in controlled deployment step; preview/staging production separation when feasible. Structured logging (request/correlation ID, route, latency, upstream error category), metrics for response latency/error rate/TMDB failures, uptime health endpoints, and alerts for material failures. No requirement for Kubernetes, queues, Redis or microservices in V1. Introduce extra infrastructure only after observed need.

## 11. Decisions to record before implementation

ADR-001: repo integration with existing Stage 0.2B code. ADR-002: cookie/session and same-site deployment. ADR-003: cache mechanism/TTLs and provider policies. ADR-004: schema migrations and deployment platform. ADR-005: external score/financial fields and attribution. Each ADR records rationale, alternatives and trade-offs.

The decisions above are the Stage 0.3 design baseline. Stage 1 records repository preservation, ingress/server-origin and contract-workflow decisions before implementation; Stage 2 records provider policy verification; Stage 7 completes session security; Stage 14 records vendor-specific deployment validation. Do not reopen settled visual or API semantics as untracked assumptions. Browser regression baseline requirements and stage-name reconciliation are in `master-roadmap.md`.

## 12. Architectural acceptance

One testable public read path, one owner-scoped write path, one deterministic recommendation path, clear error mappings, cache/privacy separation, CI and deployment diagram. Stage 0.3 **documents** these designs; implementation happens in later stages.
