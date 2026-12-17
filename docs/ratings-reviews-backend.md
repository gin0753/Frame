# Ratings & Reviews backend

Stage 8.2 introduces separate `Rating` and `Review` records, keyed uniquely by authenticated user and positive TMDB movie ID. Ratings retain the foundation migration's integer 1–10 check. Reviews are plain text, trimmed and bounded to 1–5,000 Unicode code points, with database checks and cascading user deletion. Neither record depends on `LibraryEntry` or changes Watched. The additive Review migration does not recreate Rating.

All endpoints use `/api/v1`, session authentication, `X-Frame-Expected-User-Id`, the existing Library local isolation gate, and private/no-store responses. Mutations require the existing exact Origin, JSON and client marker protections. Journal is independently disabled in production, including when Library has been enabled; activation requires a future release decision and implementation. Ownership always comes from the session; the expected-user header is an account precondition, not session binding.

| Method and route                      | Result                                                            |
| ------------------------------------- | ----------------------------------------------------------------- |
| `GET /me/journal/:tmdbMovieId`        | `{ rating, review }`, independently nullable                      |
| `GET /me/ratings?page=1&sort=updated` | Owner rating history; `sort=score` also supported, descending     |
| `PUT /me/ratings/:tmdbMovieId`        | Create or replace `{ score }`                                     |
| `DELETE /me/ratings/:tmdbMovieId`     | Idempotent removal; `{ deleted }` indicates whether a row existed |
| `GET /me/reviews?page=1&sort=updated` | Owner review history including optional personal rating           |
| `PUT /me/reviews/:tmdbMovieId`        | Create or replace `{ body }`                                      |
| `DELETE /me/reviews/:tmdbMovieId`     | Idempotent removal; `{ deleted }` indicates whether a row existed |

Records expose `tmdbMovieId`, the score or body, and ISO `createdAt`/`updatedAt`. History responses contain `{ items, page, pageSize: 20, totalPages, totalResults }`, deterministic updated-time and ID ordering, and the existing `movie`/`catalogStatus` projection. Pages are 1–500; unknown inputs are rejected. No title/genre filtering is added. A new record requires successful catalog validation; an existing record remains editable without catalog access, and deletion never contacts the provider. History enriches only its database page with existing bounded catalog mechanics. A removed movie returns `removed`; temporary failure returns `unavailable` and null metadata. Neither condition deletes or fabricates personal data. No persistent provider snapshots are added.

Owner-accepted Stages 8.3 and 8.4 consume the shared Zod/OpenAPI contracts, scope TanStack Query keys and mutation publication to account and generation, invalidate relevant movie and history queries, render body as plain text, and reuse the independent Library mutation for an explicit optional Watched action. Rating and Review share one complete single-film Journal query while retaining independent writes and histories. The frozen visual baseline and Stage 7 atmosphere source are preserved. The existing expected-account header is not exact session binding. See [Personal Journal integration](personal-rating-integration.md) for final Stage 8 verification and limitations.

Provider rights and retention, historical personal-data ownership, production security and activation, licensing, deployment, accessibility and other [release gates](production-release-gates.md) remain unresolved. Local tests and feature code do not authorize production activation.
