# Stage 9.5D — Likes and discussion

Stage 9.5C is accepted and frozen. Stage 9.5D adds review likes and single-level replies while retaining its visual language, public/private boundaries and production gates. This document retains the D implementation and historical verification. Reporting and moderation are covered by [Community moderation](community-moderation.md); current accepted closure is recorded below. Nested replies and reply likes remain outside the approved scope.

## Current integration status

Stage 9.5A–F is locally accepted and CLOSED as PASS WITH CONDITIONS by Owner on 29 December 2026. [Stage 9.5 integration](community-integration.md) supersedes historical pending-acceptance/deferred-stage statements below and records acceptance, final verification, measured query optimization and remaining release gates. Discussion semantics and the accepted UI remain frozen; production remains NO-GO and disabled, and the next stage requires separate authorization.

## Implementation

The review list now uses real engagement counts. Like/unlike is idempotent, rejects self-likes, updates all cached review sorts/pages optimistically and restores the affected review's previous fields on failure. Scope checks prevent retired account generations from updating caches. Successful local likes do not reorder visible Top pages; the next read uses database ranking. Reply reads share the existing movie/session cache prefix, so public-name edits refresh review and reply names without invalidating Journal or recommendation queries.

Threads with replies are initially collapsed, load on demand and paginate chronologically. Empty published threads use a direct Reply entry. Inline reply forms validate trimmed plain text, preserve failed drafts, confirm dirty cancellation and reuse the existing compact destructive confirmation. Clean editors allow sorting immediately; changed drafts require discard confirmation, and pending reply submissions temporarily disable sorting. Reply spoilers use the same movie/session disclosure state as reviews, including bulk resets and later pages. Deleted parents have no rating, body, author or likes; their surviving discussion is closed to new content, while authors retain deletion controls.

## Targeted reply UX refinement — 29 December 2026

Implementation and focused verification are complete; Owner visual acceptance is pending. This refinement supersedes the original blanket sorting lock while a reply editor was open.

- Zero-reply entry reads **Reply** and opens the inline composer immediately for an authenticated contributor with a configured public name. Existing sign-in/public-name requirements remain intact. Populated threads retain their counts and expansion behavior; the intermediate empty-state message is removed.
- The textarea starts at a compact 64px minimum with two rows, grows through the existing CSS content-sizing behavior to the unchanged 180px cap, and retains long-text scrolling without manual resizing. It uses “Write a public reply…”; the redundant Journal description is removed. Spoiler checkbox, actual character counter and validation remain.
- Edit/Delete controls are hidden for the reply currently being edited. Save/cancel returns focus to its Edit action when available, with the thread entry as fallback. Failed submissions retain text and restore focus after controls become enabled.
- Sorting checks the mounted editors' current dirty/submission state through a small React ref handle. Clean forms close without confirmation. Dirty forms reuse the existing Discard changes panel; Keep editing or Escape retains both sort and draft and restores textarea focus. Confirming discards open reply drafts and applies the requested sort. A spoiler-only change also counts as unsaved. Sorting is disabled during a pending submission.

Verification: **34 tests passed** across community and Movie Details page tests, including production omission, existing likes/ranking, pagination/spoilers, deletion placeholders, cache isolation, plus new direct-entry, draft-aware sorting, pending/failure and editing-focus cases. Web TypeScript, focused ESLint, formatting and Git whitespace checks passed. No schema, API/contract, authentication, recommendation or dependency change was made in this refinement; previous Stage 9.5D backend/lifecycle evidence remains applicable.

Real Chromium/API/PostgreSQL verification passed direct entry, clean sorting, Keep editing/Escape/discard, disabled sorting during a deliberately held request, failed publication with draft retention and successful real retry, count expansion, action removal while editing, save/cancel focus, and short/long textarea behavior. Layouts were inspected at **1440, 768, 390 and 320px**, including keyboard traversal, reduced motion, checkbox-only dirty state and horizontal-overflow checks. The existing private Journal record, including timestamps, remained byte-for-byte unchanged. Sanitized evidence and screenshots are local under `tmp/9.5d-reply-refinement/`: `browser-evidence.json`, `*-composer.png`, `320-long-reply.png`, `320-sort-confirmation.png`.

Files refined: `reply-editor.tsx`, `reply-thread.tsx`, `review-card.tsx`, `community-section.tsx`, `community.module.css`, `community-section.test.tsx` in `apps/web/src/features/community/`, plus this document. Disposable accounts were removed through the existing lifecycle and zero fixture accounts remained; browser contexts closed in `finally`. The disposable collector was removed. No application server was started or stopped. Compatible Owner listeners were reused: web **3000/PID 2256**, parent 39348, started 10:57:54 Sydney time; API **3001/PID 24036**, parent 28552, started 10:58:23. No agent-owned server remains. Stage 9.5E, committing, pushing and deployment remain unauthorized.

Final UI corrections, 29 December 2026: Publish reply (and the equivalent Save action) uses the existing disabled style whenever the trimmed draft fails the shared reply schema. Defensive submit validation remains in place. Publication feedback reuses the existing title-only three-second `ToastNotice`, including polite/atomic announcements, pause-on-hover/focus and dismissal; no persistent publication message remains in the thread. Populated-thread chevrons point down when collapsed and up when expanded, with the existing `aria-expanded` semantics retained. **32 focused regression tests passed** across community and shared notice tests, covering empty/whitespace/over-limit drafts, the trimmed maximum boundary, automatic success dismissal and disclosure direction. No browser, backend or broader regression suites were rerun for these three corrections. Existing Owner servers on 3000/PID 2256 and 3001/PID 24036 were untouched; no agent-owned server was started. Final Owner acceptance remains pending; Stage 9.5E and committing remain unauthorized.

## Migration

`20261229000000_community_discussion` adds:

- `CommunityReviewLike`: `(reviewId, userId)` primary key, cascading foreign keys and an index on `userId`.
- `CommunityReply`: UUID identity, required parent/author, body, spoiler, published/hidden state and timestamps. Database checks enforce 1–1,000 characters, trimmed text and supported states. Parent deletion cascades; author deletion is restricted until transactional lifecycle cleanup.
- Reply indexes on `(reviewId, state, createdAt, id)` and `(userId, reviewId)` support pagination and account cleanup.

No stored engagement counters, identity-field changes or private Journal migrations are introduced. The migration was applied first to isolated PostgreSQL test schemas, then to the verified local development schema. Production was untouched.

## API contracts

All routes use the `/api/v1` prefix and existing no-store, authentication, expected-account, Origin/JSON/client-header and throttle infrastructure. Viewer-scoped reads require a matching expected-account header; reads without it are anonymous. Production rejects community routes with 503.

| Method | Route | Result |
| --- | --- | --- |
| PUT / DELETE | `/community/reviews/{reviewId}/like` | `{ reviewId, likeCount, isLiked }`; empty JSON body |
| GET | `/community/reviews/{reviewId}/replies?offset=0&limit=10` | `{ items, total, offset, limit }`; public chronological page |
| POST | `/community/reviews/{reviewId}/replies` | Reply mutation result; `{ body, spoiler }` input |
| PATCH | `/community/replies/{replyId}` | Reply mutation result; same input; author only |
| DELETE | `/community/replies/{replyId}` | Reply mutation result; empty JSON body; author only |

Reply mutation results contain `{ reply, reviewId, replyCount, threadDeleted }`; `reply` is null after deletion. Public reply DTOs expose only ID, parent ID, current public name, plain text, spoiler, timestamps and viewer ownership. Review DTOs now discriminate `PUBLISHED` and `DELETED`, and include `isLiked` and `replyCount`. Deleted DTOs explicitly null author/body/rating and return false ownership/like state and zero likes. Existing list `reviewCount` remains the published-rating count; `threadCount` independently includes visible placeholders for pagination. Shared strict schemas and generated OpenAPI cover the additions.

## Verification

Focused frontend, contract, API and real PostgreSQL coverage includes optimistic rollback, lazy threads, reply validation/CRUD, spoilers, cache retirement, duplicate-like races, Top/Latest differences, hidden/deleted parents, independent republication, final-reply pruning, transactional account deletion and concurrent deletion/interaction operations. Final browser results and screenshots are recorded after live verification below.

Final automated evidence:

- Community frontend: 25 tests passed, including a new-sort/like-completion race and post-delete focus restoration.
- Existing private review modal, rating control and Account: 22 tests passed.
- The focused final run passed 31 tests across community and Movie Details page tests, including production omission; together with the 22 private review/rating/Account tests, 53 focused frontend tests passed.
- API foundation/guards: four tests passed. Discussion PostgreSQL integration: one comprehensive test passed, exercising migrations, real constraints, authenticated routes and concurrent operations. Test listeners and isolated schemas were closed/removed in `finally`.
- Shared contracts: all 53 tests passed, including OpenAPI validation/determinism, route inventory and privacy/schema checks. OpenAPI check passed.
- API build, web TypeScript, focused API/web ESLint, formatting and Git whitespace checks passed.

The real Chromium/API/PostgreSQL journey passed anonymous and authenticated browsing, lazy threads, 10+2 reply pagination, bulk and individual spoilers across pages/sorts, failed-like rollback with successful retry, actual Top/Latest differences, stable visible Top order, inline reply CRUD, validation, dirty-discard retention, confirmation safe focus/Escape, post-delete focus restoration, anonymous placeholders, independent republication, last-reply pruning and FRAME aggregation. A cookie/account change in the same mounted page retired an open reply draft and reset disclosure; a separate mobile account showed only its own editing controls. Movie navigation reset disclosure. Direct database comparison confirmed the existing private Journal record, including timestamps, was unchanged.

Responsive inspection covered 1440, 768, 390 and 320 CSS pixels, including touch, keyboard, reduced motion and horizontal-overflow checks. Final local screenshots and bounded evidence JSON are in `tmp/9.5d-final/`: `1440-discussion.png`, `768-discussion.png`, `390-discussion.png`, `320-discussion.png`, desktop/mobile `*-reply-composer.png`, `320-discard-reply.png` and desktop/mobile `*-deleted-thread.png`. These are disposable fixture content against real API/database services, not fabricated engagement UI. External artwork was unavailable in portions of the local session; the existing image fallback was retained.

One broader, unrelated test remains failing: `detail-backdrop.test.tsx` expects distortion strength `0.02`, whereas the unchanged committed `cinematic-design-config.ts` specifies `0.01`. Neither file was modified. This is recorded rather than changing the frozen cinematic design. A local migration rerun also hit its 30-second subprocess limit under concurrent verification load; the subsequent bounded run passed. Earlier collector selector/timing failures were corrected and superseded by the successful live journey. Browser verification found and corrected two implementation defects: focusing the still-disabled thread toggle after deletion, and cancelling a new sort's first request when a like completed.

The development migration completed at `2026-12-28T12:19:17.934Z`, with no rollback. Final database verification found zero `stage95d-` accounts. Browser contexts closed and disposable collector scripts were removed; screenshots and sanitized evidence remain for Owner review. No application server was started or stopped. Owner web port 3000 and API port 3001 were reused; the API watcher replaced its child during source updates. Final process identities/ports are included in the handoff.

Final Owner listeners: web PID `28068`, parent `15100`, started 28 December 2026 11:46:41 Sydney time (`next` 16.4.6 in this checkout), port 3000; API PID `23488`, parent `35728`, started 23:43:27 (`tsx watch` child for this checkout's `src/main.ts`), port 3001. The agent started no application servers. Ephemeral integration listeners exited with their test processes; their ports were rechecked closed. No agent-owned server or migration-engine process remains.

## Changed files

| Area | Files |
| --- | --- |
| Persistence | `apps/api/prisma/schema.prisma`; `apps/api/prisma/migrations/20261229000000_community_discussion/migration.sql` |
| API and lifecycle | `apps/api/src/community/community.controller.ts`; `community.service.ts`; new `community-lifecycle.ts`; `apps/api/src/auth/auth.service.ts` |
| API verification | new `apps/api/test/community-discussion.integration.cjs` |
| Community transport/cache | `apps/web/src/features/community/client.ts`; `queries.ts`; new `engagement.ts` |
| Community UI | `community-section.tsx`; `community-editor.tsx`; `community-confirmation.tsx`; `community.module.css`; `review-card.tsx`; new `reply-editor.tsx`, `reply-thread.tsx`, `spoiler-content.tsx` in the same directory |
| Frontend verification | `apps/web/src/features/community/community-section.test.tsx`; `queries.test.ts` |
| Contracts | `packages/contracts/src/index.ts`; `scripts/openapi.cjs`; `test/community.test.cjs`; `test/openapi.test.cjs` |
| Baseline/documentation | `docs/community-architecture.md`; `community-frontend.md`; `product-specification.md`; new `community-discussion.md` |

## Remaining boundaries

Offset pagination intentionally permits shifting pages under concurrent writes; clients deduplicate IDs. Ranking uses live relation aggregation and should be measured against production-scale data before launch. The existing rate limiter still requires deployment verification. Reporting, moderation authorization, abuse controls and production activation remain gated and deferred. No Stage 9.5E work, commit, push or deployment is authorized by this implementation.
