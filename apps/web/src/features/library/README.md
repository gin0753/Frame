# Library client state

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

Global metadata queries retain the accepted 100-candidate limit, four concurrent calls and 2.2-second request budget. `503 CATALOG_UNAVAILABLE` remains a query error with retry capability. Stage 7.3 must provide clear, recoverable failure UX while preserving ordinary browsing. This foundation implements no Library pages or collection controls, and production Library access remains disabled.

Use the existing isolated schema with `pnpm api:library:dev`. Do not reinitialize it or import historical users/content. Keep `.env.library.local` ignored. Historical ownership, provider rights/retention, authentication/ingress, licensing/provenance, deferred deletion, device/browser/accessibility and environment verification gates remain in `docs/engineering-debt.md`. Local verification is not production release certification.
