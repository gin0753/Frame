# Stage 9.5E — Moderation and abuse prevention

This guide retains the reporting, administrator provisioning and moderation contracts, operational procedures and historical E verification. The final Stage 9.5D corrections passed 32 focused tests before E began. Current Owner acceptance and Stage 9.5 closure are recorded below; production access and deployment remain unauthorized.

## Current stage-exit status

Stage 9.5A–F is locally accepted and CLOSED: Owner accepted F as PASS WITH CONDITIONS on 29 December 2026. [Community integration and stage exit](community-integration.md) consolidates acceptance, final integration, performance, recovery, operational retention/freshness limitations and production-release checks. Historical deferral/pending-acceptance statements below are superseded. This document remains the canonical administrator-provisioning and moderation behavior guide; production remains NO-GO and no procedure here authorizes activation or a later stage.

## Delivered behavior

Authenticated, verified contributors can report another author's published review or reply for spam/advertising, harassment/abuse, inappropriate content, unmarked spoilers or other concerns. Optional trimmed details are limited to 1,000 characters. A database unique constraint prevents another report from the same account against the same target, including after dismissal or restoration. Reports never hide content automatically. Self-reporting, unavailable targets, malformed inputs and mass-assignment fields are rejected. Failure preserves the report draft; success uses the existing transient accessible notice.

The protected `/community/moderation` page provides pending reports, hidden reviews, hidden replies and minimal history. Each queue uses offset pagination, default and maximum ten items. Pending reports are oldest first; hidden content and history are newest first, with UUID tie-breakers. Administrators inspect plain-text content, current public author names, parent state and movie context; reporter identity is not exposed. Hide requires the existing compact confirmation; dismiss and restore provide clear feedback. Unavailable accounts, authorization failure, empty pages and request recovery have explicit states. The page uses existing FRAME surfaces, buttons, dialog primitives and notices; no new framework, dependency or public profile is introduced.

`FRAME_COMMUNITY_ADMIN_USER_IDS` is a **server-only**, comma-separated UUID allowlist. Missing, empty or malformed configuration denies access. Every moderation endpoint requires an active verified session and administrator authorization, including reads. Writes recheck the allowlist inside their transaction. No role-management system or client administrator configuration is introduced. The local Owner API configuration was not changed; browser verification used a disposable API instance with fixture-only allowlisting.

## Local administrator provisioning

Provisioning is an Owner operation; this refinement does not change the running API's allowlist. Use the existing isolated local development database and a normally registered, verified account. The allowlist does not bypass email verification, deleted-account checks, session checks or production gates.

1. Sign in as the intended administrator at `http://127.0.0.1:3000`. In that tab's browser developer console, run this read-only lookup:

   ```js
   const response = await fetch('/api/v1/auth/me', { cache: 'no-store' });
   if (!response.ok)
     throw new Error(`Account lookup failed: ${response.status}`);
   const { user } = await response.json();
   console.log({ id: user.id, email: user.email });
   ```

   To check verification, run `await fetch('/api/v1/me/email', { cache: 'no-store' }).then(r => r.json())` and confirm `verified: true`.

   Check that the email is the intended account and copy its UUID `id`. This queries the signed-in identity in the same database as the API, rather than relying on a display name. Complete normal email verification if needed; do not set verification flags manually to provision an administrator. Local verification uses the existing Mailpit setup: reuse an existing listener on 8025 or start the repository's local service with `docker compose -f compose.mail.yaml up -d`. The API needs `FRAME_EMAIL_DELIVERY=mailpit` in its existing environment (already configured in this checkout's local TMDB env file). Request a verification email through `/check-email`, then open its message at `http://127.0.0.1:8025` and complete the password/verification form. Verification replaces credentials and revokes earlier sessions, so sign in again and repeat the User ID lookup afterward if needed. No external email service is needed.

2. Edit `C:\dev\Frame\.env.library.local`, retaining its existing database, development enablement and attestation values. Add or update exactly one server-side line, substituting the UUID obtained above:

   ```dotenv
   FRAME_COMMUNITY_ADMIN_USER_IDS=<actual-user-uuid>
   ```

   For multiple administrators, use comma-separated UUIDs without a trailing comma. Any malformed/empty entry makes the entire allowlist deny access. Do not use a `NEXT_PUBLIC_` variable or put this configuration in client code. Ensure the API launcher does not inherit a conflicting value for the same variable; Node's env-file loading preserves an already defined process environment value.

3. Restart **only the existing FRAME API launcher** from its owning terminal: use Ctrl+C, wait for its listener on 3001 to close, then run from `C:\dev\Frame`:

   ```powershell
   pnpm api:library:dev
   ```

   That existing script loads `.env.library.local`. Environment-file edits require a full API launcher restart; a source watcher reload is not sufficient to load a changed env file. Do not start a duplicate API, terminate unidentified processes, restart PostgreSQL, rerun initialization or recreate the database. The Next server on 3000 does not need restarting. Removing/rotating IDs also requires this launcher restart. No application build or schema change is required for allowlist edits.

4. With the same verified account signed in, open `http://127.0.0.1:3000/community/moderation`. An ordinary account or missing/malformed allowlist is denied. Administrator access is enforced server-side on every endpoint. No logout/login is needed solely for the allowlist edit if the session is still valid. Production remains unavailable regardless of this variable.

## Duplicate-report UX refinement

Review and reply responses now require a viewer-specific boolean `hasReported`. It covers pending, dismissed and resolved reports and is false for anonymous/unscoped reads and deleted review placeholders. Reads with an expected account retain existing session matching and private/no-store boundaries. Prisma loads viewer-filtered report relations in batches with each page, including current-owner review lookup, with no per-item HTTP request or N+1 database loop. Only the boolean is serialized; no report ID, details or reporter identities are disclosed.

Previously reported content displays a disabled **Reported** action using the existing button treatment. Successful submission updates all cached review sorts/pages or reply pages for the current movie/session immediately; 409 responses reconcile stale caches the same way. Initial in-flight reads are reconciled when they complete and cached in-flight reads cannot overwrite the update. No private Journal or recommendation queries are invalidated. Refresh obtains the persisted boolean from the API, and account/session transitions isolate the caches. Native disabled actions restore dialog focus to the relevant review/reply article; success announcements remain transient and accessible. Database uniqueness and server duplicate rejection are unchanged. No schema migration or extra endpoint is needed.

Refinement verification, 29 December 2026: **6 focused API/unit/PostgreSQL tests passed**, including fresh review/reply reads for reporter, other accounts and anonymous/cookie-only clients, and persisted state after dismissal/hide/restore. **37 final focused frontend tests passed** across community section, reporting, moderation and its production route, including disabled actions, immediate updates across sorts, reply caches, no extra reads, focus restoration, initial in-flight reads and retired accounts. An earlier broader run passed 47 frontend tests before the extra in-flight case was added. **54 contract tests**, contract type checking, OpenAPI validation/determinism, API build, web TypeScript, focused ESLint, formatting and whitespace checks passed; the three focused community contract tests were rerun after extending boolean/required/deleted-placeholder assertions. This refinement used automated regression verification only; previous screenshots are Stage 9.5E baseline evidence, not a new browser run.

The isolated API integration listener (PID 30076, process start `2026-12-29T03:05:03.343Z`, `node apps/api/test/community-moderation.integration.cjs`, port 53160) closed and its disposable schema was dropped in `finally`. No application server was started, manually restarted or stopped. Final Owner listeners remain Web 3000/PID 2256 and API 3001/PID 32784, parent watcher 28552 (runtime child started 14:06:59 Sydney after source reload). The server-only administrator configuration remains untouched. Stop for Owner acceptance; Stage 9.5F remains unauthorized.

## Schema and migrations

Two additive migrations were applied only to the verified local development schema and disposable PostgreSQL test schemas:

- `20261230000000_community_moderation`: report and audit tables; reason/status/action/target enums; exactly-one-target and bounded/trimmed-details checks; nullable target foreign keys; unique reporter/review and reporter/reply constraints; pending, target and audit indexes.
- `20261230010000_community_moderation_queue_indexes`: `(state, updatedAt, id)` indexes for global hidden-review and hidden-reply queues. This remains a separate migration because the first migration had already been applied locally.

Reports cascade when their reporter or target is physically deleted. Audit actor and target foreign keys use `SET NULL`. Logical review deletion explicitly deletes its reports and clears audit target references before preserving an anonymous parent. No existing nullable-author uniqueness or private Journal schema changed. Review migration SQL and backup/restore procedures before any separately authorized production migration; rollback is not assumed automatic.

## API and contracts

All paths below are under `/api/v1`. They return `Cache-Control: private, no-store`, require a session and matching expected-account header, and are production-disabled. Mutation endpoints retain the existing same-origin, JSON, client and rate-limit protections. Target `kind` is `REVIEW` or `REPLY`; IDs are UUIDs.

| Method and path                                        | Input / result                                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `POST /community/reports/:kind/:targetId`              | `{ reason, details? }`; 201 `{ submitted: true }`. Reasons: `SPAM`, `HARASSMENT`, `INAPPROPRIATE`, `SPOILERS`, `OTHER`. |
| `GET /community/moderation/access`                     | Administrator-only capability response `{ allowed: true }`; no allowlist disclosure.                                    |
| `GET /community/moderation/reports?offset&limit`       | Pending reports with bounded details and current target context.                                                        |
| `GET /community/moderation/hidden?kind&offset&limit`   | Hidden targets with current author/body and parent state.                                                               |
| `GET /community/moderation/history?offset&limit`       | Action, target kind/nullable ID, optional reason enum, timestamp and administrator-present boolean.                     |
| `PATCH /community/moderation/targets/:kind/:targetId`  | State set to `HIDDEN` or `PUBLISHED`; returns `{ movieId, reviewId }`.                                                  |
| `POST /community/moderation/reports/:reportId/dismiss` | Empty JSON object; 200 `{ movieId, reviewId }`.                                                                         |

Shared Zod contracts and generated OpenAPI describe the inputs, responses, security and gating. Errors include 400 invalid input, 401 session failure, 403 verification/self-report/administrator denial, 404 unavailable content, 409 duplicate report, 429 throttling and 503 production gating. The existing community list adds optional `viewerReviewHidden`, true only for the matching authenticated author's hidden review. It supplies no hidden body or rating and prevents an inappropriate duplicate-publication affordance; the existing database unique constraint remains authoritative.

## Lifecycle, concurrency and privacy

Writers lock the acting User, then the parent review; multi-parent account deletion locks review UUIDs in order. Reply targets are reread after the parent lock. No writer locks another author's User after acquiring a parent. State transitions, pending-report resolution and audit insertion share a transaction. Repeated hide, restore and dismiss actions are idempotent; they do not duplicate audit entries. Queue reads use repeatable-read snapshots and batched relation loading.

Hidden reviews leave public lists and FRAME rating aggregates and suppress their discussion threads. Hidden replies leave visible reply counts. Existing likes and content remain available for valid restoration. Hidden/deleted parents reject new replies, edits, likes and reports. Authors cannot republish over their hidden review, edit it back to published or restore it themselves. Restoring a reply does not restore a hidden/deleted parent; restoring a review does not restore individually hidden replies. Deleted content cannot be restored. Existing author deletion and anonymous-placeholder pruning remain intact.

Dismissed/resolved reports immediately lose additional free-text details. Remaining report rows retain only the target/reporter relation, reason and status/timestamps needed for deduplication and operations, until target or reporter deletion. Audit records never copy review/reply bodies, report details, author/reporter names, email or addresses. Deletion clears target links even for logical placeholders; deleting an administrator nulls the actor link. Unrelated authors' surviving replies and corresponding valid reports remain. Time-based retention, backups and operator access/log policies still require production review.

Moderation mutations invalidate only the current session's community query prefix, including inactive movie pages and moderation views. Private Journal and recommendation queries are not invalidated. Session generations retire moderator content, drafts and late responses on account switching. No recommendation, Library or Journal business behavior changed.

## Abuse-prevention assessment

Reports require verified accounts and allow five attempts per account and twenty per raw socket address per minute. Moderation writes allow thirty per account and ninety per address per minute. Repeated, invalid and duplicate submissions consume the existing limiter budget; database uniqueness is the final concurrent duplicate defense. Plain-text rendering, strict schemas, matching-account checks and origin protections remain in place. Forwarded address headers cannot spoof the limiter's raw address.

The existing limiter is process-local: counters reset on restart, are not shared across workers/instances and have a bounded fail-closed capacity. It is only a coarse defense for a verified single-process deployment. Local Next proxy traffic shares a socket address; production ingress must verify trusted client-address handling or provide equivalent upstream address enforcement. Multiple workers, serverless or scaled instances require shared enforcement before activation. No paid service or external infrastructure was added, and no claim of production-wide rate enforcement is made.

Production community API routes still return 503 unconditionally and the moderation page returns not-found in production. Existing Movie Details community omission remains intact. There is no allowlist or environment switch that bypasses these gates.

## Verification evidence — 29 December 2026

- **8 API/unit/PostgreSQL tests passed** across community foundation, discussion, guards, moderation and lifecycle integration. These include raw database uniqueness/XOR/details checks, verification and administrator denials, hide/restore aggregates and counts, idempotency, concurrent report/interaction/moderation/deletion requests, account-deletion anonymization, account/address limits, origin protection and production gates. Each integration suite migrates an isolated real PostgreSQL schema and closes its listener/drops its schema in `finally`.
- **45 focused frontend tests passed** across community, moderation, Movie Details and shared notices. Coverage includes report retry/duplicates/late sessions, protected queue denial, hide/restore cache isolation, hidden-own-review feedback, existing composer/discussion regressions and production omission.
- **54 contract tests passed**, along with contract type checking/build and OpenAPI validation/determinism checks. API build, frontend TypeScript and focused lint/format/whitespace checks passed.
- Real Chromium/API/PostgreSQL verification passed report submission, controlled failure/retry without draft loss, duplicates, protected queue pagination, ordinary-user denial, safe confirmation focus/Escape, review/reply hiding and restoration, FRAME/count refresh, inactive movie-cache refresh, dismissal/history and moderator account-switch retirement. The private Journal fixture including timestamps stayed unchanged. Desktop 1440px and mobile 390/320px screenshots were inspected, with no horizontal overflow. Accessible dialog labels, initial focus, containment, restoration and keyboard controls were checked.

Sanitized browser evidence: `tmp/9.5e-moderation/browser-evidence.json`. Screenshots: `1440-report-dialog.png`, `390-report-dialog.png`, `320-report-dialog.png`, `1440-moderation-queue.png`, `390-moderation-queue.png`, `320-moderation-queue.png`, `1440-moderation-history.png` in that directory. These are local review artifacts, not committed production assets. A first collector attempt stopped when live catalog data was temporarily unavailable; bounded retry succeeded on the complete journey. No community service or database response was mocked in that journey.

Compatible Owner Web/API listeners on ports 3000/3001 were reused. The temporary browser API listener (PID 1624, process start `2026-12-29T01:30:09.333Z`, parent 19800, port 59693, `node C:\dev\Frame\tmp\stage95e-browser.cjs`) closed in `finally`, as did the earlier failed collector listener (PID 32660, parent 33748, port 60126). All disposable fixture accounts and tracked audit rows were removed; zero fixture accounts remained. Focused integration test listeners also closed. No Owner server or database service was stopped; no agent-owned application server remains.

## Changed implementation areas and remaining gates

Changed files (paths relative to the repository):

- API: `apps/api/.env.example`, `prisma/schema.prisma`, both migration directories named above, `src/auth/mutation.guard.ts`, `src/community/community-lifecycle.ts`, `community.module.ts`, `community.service.ts`, new `moderation.controller.ts`, `moderation.guard.ts`, `moderation.service.ts`, and `test/community-moderation.test.cjs`, `community-moderation.integration.cjs` (API-relative paths after the first).
- Web: `apps/web/src/app/community/moderation/page.tsx` and `page.test.tsx`; `apps/web/src/features/community/client.ts`, `community-confirmation.tsx`, `community-section.tsx`, `community-section.test.tsx`, `community.module.css`, `reply-thread.tsx`, new `report-action.tsx`, `report-action.test.tsx`, `moderation-page.tsx`, `moderation-page.test.tsx`, `moderation.module.css`.
- Contracts: `packages/contracts/src/index.ts`, `scripts/openapi.cjs`, `test/community.test.cjs`, `test/openapi.test.cjs`.
- Documentation: this report, `docs/community-architecture.md`, `community-discussion.md`, `product-specification.md`, `production-release-gates.md`.

Existing community cache infrastructure is reused. No dependency or recommendation implementation changed. Focused source formatting passes; pre-existing whole-file formatting drift in architecture/discussion documents was left untouched.

Final listener verification found Owner Web on port 3000/PID 2256 (parent 39348, start 10:57:54 Sydney) and Owner API on port 3001/PID 13028 (parent watcher 28552, child start 12:42:40 Sydney; watcher start 10:58:22). The API watcher replaced its own runtime child during source updates. Commands remain this checkout's Next development server and `tsx watch`/`src/main.ts` with existing local environment files. Disposable ports 55937, 58414, 58446, 59693 and 60126 were closed. The temporary browser collector was removed.

Remaining release risks are actual production topology/address enforcement, process-local limits, verified-account population and administrator provisioning, operational moderation coverage, report/audit/backup retention, migration/restore rehearsal and deployed accessibility/performance/capacity checks. The current `pg` driver emits a deprecation warning for overlapping queries in an interactive transaction; tests pass with pinned pg 8, but this pattern needs review before a pg 9 upgrade. Local verification is not production authorization. Stop for Owner acceptance before Stage 9.5F.
