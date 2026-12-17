# Stage 8.3 — Implementation Handoff and Focused Review

Stage 8.3 adds private personal ratings to Movie Details and a paginated Ratings view inside Personal Library. It consumes the Stage 8.2 Journal API and shared Zod contracts.

## Review baseline and Git statistics

- Baseline: `f52aa31a9db6581dfefde349daa4eebabd45ae97` (`HEAD`).
- Branch: `stage-8/ratings-reviews`.
- Tracked implementation diff: **6 files changed, 61 insertions, 7 deletions**.
- New implementation files: **12 untracked files**, listed below. These are excluded from ordinary `git diff --stat`.
- This summary adds one further untracked documentation file, bringing the untracked inventory to **13 files**.
- The staging area is empty. All implementation changes remain available for owner review in VS Code Source Control.

## Modified tracked files

| File | Change |
| --- | --- |
| `apps/web/src/app/movies/[id]/page.tsx` | Adds the private-journal label and reusable rating control to Movie Details. |
| `apps/web/src/features/auth/return-destination.ts` | Accepts validated Ratings navigation as a sign-in return destination. |
| `apps/web/src/features/auth/return-destination.test.ts` | Covers valid Ratings destinations and rejects incompatible filters and duplicate parameters. |
| `apps/web/src/features/library/personal-library-page.tsx` | Adds Ratings navigation, parses its URL state, preserves sign-in return state, and mounts account-scoped history. |
| `apps/web/src/features/library/personal-library.module.css` | Adds spacing for the Journal navigation label. |
| `apps/web/src/features/library/queries.test.ts` | Updates the expected Redux slice inventory to include the existing feedback slice. |

## New, untracked implementation files

Paths in this table are relative to `apps/web/src/features/ratings/`, except the documentation path.

| File | Responsibility |
| --- | --- |
| `client.ts` | Reads the movie journal and rating history; saves and deletes ratings; validates inputs and responses using shared contracts. |
| `client.test.ts` | Tests expected-user headers, deletion transport, expired sessions, and invalid movie IDs. |
| `hooks.ts` | Connects authentication, TanStack Query, and mutation pending state to components. |
| `navigation.ts` | Builds and validates `/library?view=ratings` URLs with page and sort state. |
| `queries.ts` | Defines account-scoped query keys, stale-account checks, mutation conflict protection, and cache reconciliation. |
| `queries.test.ts` | Tests review preservation, invalidation, failed and conflicting writes, and stale reads/writes after account retirement. |
| `rating-control.tsx` | Implements the 1–10 scale, editing, removal, local preview, keyboard controls, status feedback, and account guidance. |
| `rating-control.test.tsx` | Tests preview versus submission, the separate Watched action, removal failure, and keyboard focus. |
| `rating.module.css` | Styles the approved gold rating control, popover, feedback, and guidance dialog. |
| `rating-history.tsx` | Renders private history, sorting, pagination, loading/error/empty states, and missing-catalog fallbacks. |
| `rating-history.module.css` | Styles the history toolbar and score presentation. |
| `docs/personal-rating-integration.md` | Documents integration behavior, cache decisions, and remaining production gates. |

Additional untracked review artifact: `docs/personal-rating-code-diff-summary.md` (this file).

## Significant implementation decisions

**Confirmed writes and local preview.** Hovering or focusing a score changes only the preview. Saving uses `PUT /api/v1/me/ratings/:id`; removal uses `DELETE`. The confirmed cached score changes after a successful response. Failed or ambiguous writes cause query invalidation so the client can reconcile with the server.

**Private account scope.** Query keys include user ID and authentication generation. Reads and writes check the current scope before accepting results. A stale completion cannot repopulate another account's cache. The transport sends `X-Frame-Expected-User-Id`, same-origin credentials, and mutation headers; the expected-user header is an account precondition, not exact session binding.

**Focused request-efficiency fix.** Previously each history control enabled a single-film Journal query and requested Library membership. Membership requests used the existing microtask batcher, so they were not necessarily separate HTTP requests per card. History controls now receive the confirmed history score and disable their Journal read. The optional Watched prompt owns its membership hook and mounts only after a confirmed score save. This preserves the approved presentation and uses existing endpoints and cache infrastructure.

**Account-retirement completion fix.** The shared privacy listener removes private queries and already-settled mutations. It intentionally retains pending mutations so their callbacks can settle. Rating mutations now remove their retired cache entries on settlement. Generation checks reject their stale results. The keyed control already remounts on user/generation changes, clearing preview, feedback, dialogs, and the nested Watched prompt; regression coverage confirms the reset.

**Stage 8.4 cache reuse.** `movieOptions` and `ratingKeys.movie` already own the complete `{ rating, review }` Journal aggregate. Review functionality should share them and preserve the rating when updating a review. A small Journal-oriented hook/name extraction may be useful when Stage 8.4 begins. No duplicate aggregate cache or partial Journal seeded from history is needed.

**Mutation conflicts and review preservation.** A pending mutation prevents another write for the same scoped movie. Before writing, movie and history reads are cancelled. On success, the movie cache replaces only its rating field, preserving the review. Movie and history queries are invalidated after settlement while the scope remains current.

**Independent Library membership.** A successful rating offers an explicit Mark as watched action only when confirmed membership says the movie is unwatched. The action uses the existing Library mutation. Its failure leaves the saved rating intact.

**Navigation and history.** Ratings use `/library?view=ratings`, optional `page`, and `sort=updated|score`. The parser rejects unknown or duplicated parameters and collection filters. History reuses the Library shell and grid. Entries retain movie-ID fallbacks when catalog metadata is removed or temporarily unavailable.

**Accessible interaction.** The control uses Radix menu and dialog primitives, labelled score buttons, pressed state, keyboard navigation, and status feedback. Removal from history requests focus on the history heading.

## Backend and production scope

There are no Stage 8.3 Prisma schema, migration, backend Controller/Service, shared-contract, or generated OpenAPI changes in this working-tree diff. The frontend reuses Stage 8.2 ownership, authentication, account-deletion concurrency protection, and the independent Journal production guard.

Reviews UI remains a later stage. Journal uses the static warm background fallback; Stage 7 collection atmospheres are unchanged. Provider rights, retention, licensing, security review, and production activation remain gates described in the integration documentation. Journal remains production-disabled under its backend guard.

## Verification and owner acceptance

### Local development database status

The authorized migration was applied in the earlier implementation session. This review queried the configured isolated `frame_library_dev_*` schema on local PostgreSQL (`127.0.0.1:5433/frame_dev`) and confirmed all eight migration records have completed, including `20261216000000_private_reviews`. No migration was reapplied. The development and test database containers were healthy. Synthetic browser-test accounts were removed after verification.

### Actual populated-history request behavior

The browser check used three persisted ratings and the real local API:

| Interaction | Observed requests |
| --- | --- |
| Mount populated history | Two history GET attempts in development, with one completed 200 response; zero single-film Journal requests; zero Library membership requests. |
| Open score menu | Zero Journal or membership requests. |
| Save edited score | One rating PUT, one history refresh, one deferred membership GET for that movie. |
| Explicitly select Mark as watched | One Library PATCH; no automatic Watched write occurred before the click. |

The initial development replay is separate from per-card request fan-out. Captured requests, responses and migration results are in `tmp/stage83/focused-after.json`. The check also confirmed no page errors and no mobile horizontal overflow.

### Automated verification

Run these commands from `apps/web`:

| Command | Result |
| --- | --- |
| `pnpm exec vitest run src/features/ratings src/features/auth/return-destination.test.ts` | Passed: 4 files, 24 tests, including deferred reads, local generation reset, review preservation, stale results and retired mutation cleanup. |
| `pnpm exec tsc --noEmit` | Passed. |
| `pnpm exec eslint src/features/ratings --max-warnings 0` | Passed with no warnings. |

From the repository root, the focused real-browser check was:

```powershell
node --require=./config/local-development.cjs --env-file=.env.database.local --env-file=apps/api/.env.tmdb.local --env-file=.env.library.local tmp/stage83-focused.cjs after
```

Result: passed. This script creates and removes a synthetic local account and its ratings; it does not print credentials. It is an ignored local verification artifact. The migration inspection qualifies the configured development schema explicitly.

Reused earlier Stage 8.3 results: web production build, lint/typecheck, 55 existing Library/auth/detail regression tests, and the earlier browser journey covering removal, ambiguous write failure, missing-catalog fallback, independent review retention, keyboard interaction, and account cleanup. These were reported during implementation and were not comprehensively rerun for this focused review. The new tests and browser check above cover the targeted changes.

For owner acceptance, inspect all modified and untracked files in VS Code Source Control, then check rating creation/edit/removal on Movie Details and in Ratings history, sorting and pagination, sign-in return behavior, keyboard interaction, missing-catalog fallbacks, and the separate Mark as watched action.

### Visual evidence and local URLs

- New populated-history screenshots: [desktop](../tmp/stage83/focused-ratings-desktop.png) and [mobile](../tmp/stage83/focused-ratings-mobile.png).
- Prior Movie Details evidence: [desktop](../tmp/stage83/details-desktop.png) and [mobile](../tmp/stage83/details-mobile.png).
- The new screenshots were visually inspected at 1440px and 390px widths. Their posters show the existing image-unavailable fallback in this environment; prior evidence remains useful for the established design.
- Web: `http://127.0.0.1:3000`.
- Movie Details: `http://127.0.0.1:3000/movies/1003596`.
- Ratings: `http://127.0.0.1:3000/library?view=ratings`.
- Local API: `http://127.0.0.1:3001/api/v1`.

### Manual owner acceptance

1. Review the six modified tracked files and thirteen untracked files in native VS Code Source Control. This document and `personal-rating-integration.md` contain the review notes.
2. Sign in locally and create/edit a rating on Movie Details. Confirm hover/focus previews do not save, failure does not claim success, and removal requires explicit selection.
3. Open Library > Ratings. Check scores, sort, pagination, empty/error states, desktop/mobile layout and missing-catalog fallbacks.
4. With DevTools Network open, reload populated Ratings. Confirm there are no `/me/journal/:id` or Library membership reads for every card. Edit a score and confirm membership is read only when the optional Watched prompt becomes relevant.
5. Check the optional Watched action and verify rating/removal remains independent of Library membership and existing reviews.
6. Use keyboard navigation and Escape, then sign out/change accounts or retire the account while an operation is pending. Confirm private data and local feedback do not appear in the next account.

### Current Git status and limitations

Branch: `stage-8/ratings-reviews`; HEAD: `f52aa31a9db6581dfefde349daa4eebabd45ae97`. Six tracked files are modified, thirteen files are untracked, and the index is empty. The inventory above is exhaustive for Git-visible changes; ignored local scripts, JSON evidence and screenshots remain under `tmp/`.

Owner acceptance and the documented production release gates remain outstanding. External artwork can be unavailable. A full new production build and comprehensive architecture audit were not part of this focused review. No new backend endpoint, schema change, duplicate Journal aggregate cache or Stage 8.4 implementation was introduced.

All changes remain unstaged. Owner approval is required in a subsequent task before creating a local commit. Stage 8.4 has not been started as part of this summary.

**READY FOR OWNER CODE REVIEW & ACCEPTANCE — STAGE 8.3**
