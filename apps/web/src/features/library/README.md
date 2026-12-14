# Library client state

## Stage 7.3A production consumers

Stage 7.3A is **completed with conditions**, accepted by the owner on 14 December 2026, including the full-bleed visual refinements and empty-state lifecycle correction. Populated collection manual acceptance is deferred to Stage 7.3B. The intermittent `503 CATALOG_UNAVAILABLE` underlying cause remains unconfirmed. Existing engineering debt, production gates and authentication limitations remain open; production Library access stays disabled. Local acceptance is not production release certification. See the retained verification evidence and closure conditions in [engineering debt](../../../../../docs/engineering-debt.md).

`/library` provides Watchlist, Favorites and Watched in the accepted C+B2 gallery layout. Authenticated desktop and mobile navigation expose **My library**. `collection`, `q`, `genreId`, `sort` and `page` are committed URL state; Apply resets pagination, collection links return to ordinary browsing, and pagination preserves the committed controls. Invalid/duplicate/unknown controls expose recovery instead of sending an invalid private query. Default `updated` order avoids the global metadata dependency. Sidebar counts are intentionally omitted because the API has no aggregate-count contract; the active heading uses the server's actual matching total.

`MembershipActions` is the reusable UI boundary for this stage and subsequent movie-surface integration. It uses the existing membership hook and sends only the explicitly changed field. Watched does not imply Watchlist removal or Favorites membership. The viewing-date editor starts blank when no date exists, preserves calendar-date strings without timezone conversion, and supports edit, clear, cancel and keyboard dismissal. Clearing sends only `{ viewedOn: null }`; unwatching follows the existing server invariant. Pending feedback, failed-operation membership refresh and ambiguous-write reconciliation remain in the existing TanStack lifecycle. Local dialogs/drafts are discarded when the auth scope changes.

The owner-directed visual refinement places the atmosphere in a full-width, non-fixed page stage behind the header and content, with an oversized Side Ray surface and a left/bottom compositing fade. The approved shader parameters remain unchanged, and the global footer is outside the atmosphere stage. The former collection endnote is removed; a desktop-only lock label sits below the sidebar links. Confirmed unfiltered empty collections (including non-default sort orders) use the ray; loading, filtered no-results and failures do not. Empty-state spacing is compact, and collection counts align to the title baseline.

Confirmed empty presentation is independent of Query freshness: the existing 30-second stale time and background revalidation retain the Side Ray, F artwork and compact layout for the current account/query. A successful populated response or actual request failure changes the presentation; account/generation and full-query keys still prevent reuse across identity or query boundaries. No additional presentation cache or retained-data state is used.

Genre options remain an optional server catalog read with the existing deadlines and no-store policy. Unavailability preserves the selected numeric genre and leaves title search/sort usable, with an associated explanation and stable select width. Stable option keys preserve the URL-selected genre when the dictionary recovers. A live local check observed one `503 CATALOG_UNAVAILABLE` followed by two `200` responses containing 19 options; the underlying intermittent provider/transport cause remains unconfirmed. Reload retries the dictionary; request budgets and retention restrictions remain unchanged.

Anonymous page/header sign-in links carry a validated Library `next` destination through the existing client password-authentication and login/register mode-switch flow. External, duplicate or invalid destinations fall back to `/`. No credentials or navigation intent are persisted in a new store. Provider OAuth callbacks and email-verification routing retain their existing backend contracts and landing behavior.

Initial loading, confirmed empty, filtered no-results, out-of-range pages, request failures and missing catalog metadata have distinct presentations. Metadata-dependent failures offer both safe GET retry and **Browse collection without filters**, returning to page 1 in `updated` order. Removed/unavailable entries retain their real movie ID and all membership controls. The empty state reuses the approved Side Ray renderer/configuration with existing activity, reduced-motion and shared-preference safeguards; populated collections use the approved static warm atmosphere. `LibraryAtmosphere` is the narrow Stage 7.3C integration boundary. The frozen study files remain unchanged; no personalized Grid Motion or broad Movie Card/Details actions are integrated here. TMDB attribution and the existing artwork safeguards remain in use.

### Local manual acceptance

Use the existing isolated schema and ignored `.env.library.local`; do not run initialization again or import historical users/content. From the repository root:

Stop an existing normal `pnpm api:dev` / `pnpm dev:api` process in its terminal before starting the Library API on port 3001. Those normal commands use the ordinary development schema and do not load `.env.library.local`; an authenticated header there does not establish Library access. The isolation guard intentionally returns `503 HTTP_ERROR` for Library requests in that runtime. Do not enable flags against the ordinary schema to bypass this restriction.

```powershell
# If the local API configuration uses Mailpit, start its existing service.
docker compose -f compose.mail.yaml up -d --wait

# Terminal 1
pnpm api:library:dev

# Terminal 2
pnpm dev
```

After switching API runtimes, hard-reload `http://127.0.0.1:3000/library` and sign in again with an account from the isolated Library schema. Ordinary development accounts/sessions are separate and are not migrated or imported. If needed, register a fresh isolated development account and complete local email verification at `http://127.0.0.1:8025`. Use `127.0.0.1:3000` consistently rather than switching between it and `localhost`. Check Watchlist, Favorites and Watched for their confirmed empty states first. The Web development command preloads the local API proxy; use `pnpm dev` rather than a direct Next invocation with proxying disabled. The owner has accepted the Stage 7.3A empty-collection experience. Populated collection manual acceptance, including independent membership actions, viewing-date editing, populated filters and pagination, is deferred to Stage 7.3B when movie-surface save actions are integrated. The automated and controlled-browser coverage remains recorded in engineering debt. Production Library access remains disabled; local acceptance does not certify release.

## Shared-state contract

Redux Toolkit owns authentication, the active account/lifecycle scope and the shared public motion preference. TanStack Query is the only owner of Library server state. `AuthProvider` composes per-application Redux and Query providers; `LibraryProvider` supplies only a short-lived membership transport batcher. Neither provider keeps a custom Library store, cache, subscription registry or mutation queue. Providers add no UI and no Library requests until a consumer mounts.

## Consumer interfaces

Import from `features/library/hooks` (also re-exported by `provider`).

- `useLibraryMembership(id)` returns `available`, `tmdbMovieId`, `status`, optional `value`/`error`, `mutate(patch)` and `retry()`.
- `useLibraryMemberships(ids)` returns shared membership `items`, `available`, `mutate(id, patch)` and `retry()`. Pass visible IDs together; same-microtask consumers coalesce into requests of at most 100 IDs. TanStack Query deduplicates per-movie query keys and owns cached membership values.
- `useLibraryCollection(query)` returns `available`, `status`, `fetching`, optional `data`/`error`, `stale` and `retry()`. Each item contains its metadata/entry fields and a `membership` state from the same canonical per-movie Query. Collection cache entries do not keep a second copy of membership flags. Server totals, filtering, order and pagination remain authoritative.

Membership statuses are `unknown`, `loading`, `confirmed`, `pending` and `error`; collection statuses omit `pending` and expose staleness separately. Unknown values are not invented false memberships. The server supplies confirmed defaults for missing entries. An inactive auth scope exposes `available: false` and no private values. Errors never become empty results. Confirmed empty collections and no matching filtered results retain the server's totals and query context.

Await or catch mutation/retry promises. Memberships must be hydrated before mutation. Submit explicit partial assignments captured at the user's intent, not a deferred toggle under a future identity. `retry()` reads the server again; it does not replay an old PATCH. Query retries and mutation retries default to disabled. Queries remain fresh for 30 seconds and can refresh when a consumer remounts or explicitly retries. Auth focus/visibility checks continue separately; there is no automatic cross-tab Library synchronization.

## Query and mutation ownership

Private Library keys are `['private', 'library', userId, generation, ...]`. Membership keys add `membership, movieId`; collection keys add `collection, queryInputs`; patch keys add `patch, movieId`. Collection inputs include collection, page, title filter, genre and sort. Fresh Redux stores and Query clients are created per app/server render; none are module singletons. Private data is not persisted to localStorage or copied into Redux.

TanStack's mutation cache and `scope.id` serialize a movie's network operations while allowing other movies to proceed. The shared executor creates scoped TanStack mutations dynamically so batch consumers can mutate any movie without inventing a separate queue. `useMutationState` supplies ordered pending variables across consumers. Displayed membership is confirmed Query data plus legal optimistic patches. No whole-object rollback snapshots are stored: failed operations leave confirmed data intact, and later independent patches remain pending. Dependent watched/date assignments are checked again before sending. Unwatch clears the date.

TanStack cancellation prevents older queries from replacing mutation results. Successful PATCH responses reconcile the canonical per-movie Query; mutation results do not retain another membership copy. An ambiguous network/write response triggers a safe membership GET before the scoped queue resumes, without retrying PATCH. If reconciliation fails, uncertain confirmed data is removed and subsequent intents cannot write until membership is read successfully again. Query and operation failures remain available to consumers for recovery.

Mutations invalidate collections through TanStack Query. The final pending Library mutation refetches active collections; no client code manually reconstructs filtered or paginated results. Metadata stays separate from membership, and collection consumers project the canonical optimistic memberships onto server-returned entries.

## Identity protection and limitations

Every private GET and PATCH sends `X-Frame-Expected-User-Id` captured from the active Redux authentication scope. SessionGuard authenticates first. The required UUID precondition is checked before Library business reads, writes or catalog work: missing/malformed returns sanitized private/no-store `400 VALIDATION_ERROR`; an authenticated account mismatch returns `401 UNAUTHENTICATED`. The header is not a credential or ownership source. Database ownership remains server-derived.

Redux retires the lifecycle synchronously before cookie-changing security actions, BFCache restoration and cleanup, and on confirmed auth loss/account change. Listener middleware cancels/removes private queries. Pending TanStack mutations retain their captured scope until they settle; each queued network send and response publication checks it. Obsolete intents reject without being retargeted or replayed. In-flight mutations may finish because TanStack mutations are not cancellable, but cannot publish into a new lifecycle. A 401 retires private state and invokes existing authentication revalidation. Same-account local re-login creates a new generation, and recoverable password errors restore access with a fresh generation.

**Account binding is not exact server-session binding.** The existing internal non-secret `frameSessionId` is not part of the frontend auth contract; no credentials or session identifiers are newly exposed. Another tab replacing a session for the same account, or switching away and back before authentication, cannot be distinguished by the account precondition. Already authenticated/committed requests cannot be undone by client cancellation or logout. Pending obsolete promises settle when their running predecessor settles; there is no custom cancellation framework or distributed session coordination.

Global metadata queries retain the accepted 100-candidate limit, four concurrent calls and 2.2-second request budget. `503 CATALOG_UNAVAILABLE` remains a query error with retry capability. Stage 7.3 must provide clear, recoverable failure UX while preserving ordinary browsing. The Stage 7.2B foundation introduced no Library pages or collection controls; Stage 7.3A supplies the consumers documented above. Production Library access remains disabled.

Use the existing isolated schema with `pnpm api:library:dev`. Do not reinitialize it or import historical users/content. Keep `.env.library.local` ignored. Historical ownership, provider rights/retention, authentication/ingress, licensing/provenance, deferred deletion, device/browser/accessibility and environment verification gates remain in `docs/engineering-debt.md`. Local verification is not production release certification.
