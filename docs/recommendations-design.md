# Stage 9.1 — Recommendations design baseline and implementation handoff

**Status: Stage 9.1 CLOSED — Owner accepted through Stage 9.1C.3 on 18 December 2026.** The design baseline and Stages 9.2A–C are Owner accepted and committed locally. Stage 9.2C commit is `cf9bf84613de785e838301cb6adc62b94bd7096d`. Separately authorized Stage 9.2D ranking and reasons are implemented and awaiting Owner review. This is not production release acceptance; all other implementation and production gates remain unchanged.

The current execution stage is 9; historical roadmap Stage 11 is the original personalization scope. Existing mandatory deterministic ranking, explainable reasons, cold start, deduplication and watched exclusion remain. Explicit genre selection is the accepted Owner extension; bounded related-movie acquisition is included. No Review signal/text analysis, ML, embeddings, paid services, recommendation tables or generalized engines are introduced.

## Approved visual and interaction baseline

- **D2 — Refined Lens:** one interactive cinematic selected-film preview and compact recommendation selection, distinct from Homepage, Discover and Library. Film selection is explicit and keyboard operable; no autoplay or hover-only behavior. Preview selection is distinct from the Explore film destination and Library actions.
- **G2 — Adaptive Popover / Mobile Sheet:** optional zero-to-three preferred genres, separate draft and confirmed state, clear/cancel/save, pending state, recoverable failure and Escape/focus return. No mandatory onboarding. Refined Gold background, border and text communicate selection without checkmarks or changing button dimensions; preserve `aria-pressed`, visible focus and the selection counter. The complete local fixture contains 19 movie genres with IDs.
- Visible truthful reasons cover explicit/behavioral genres, positive Favorite/high-rating seeds, Trending, Popular, audience quality and neutral generic exploration. Long titles/reasons and unavailable artwork have deliberate layouts/fallbacks. Responsive tablet/mobile lists avoid nested vertical scrolling. Artwork/text/selection-indicator transitions respect system and FRAME motion preferences.
- Loading, partial results, genuine empty eligibility, partial search with no results and provider-unavailable states remain distinct. Partial empty copy never implies the complete search succeeded. Return fewer films rather than padding.

The reference is `/dev/for-you-design`, in `apps/web/src/app/dev/for-you-design/`. Earlier A/B/B2/C/D/E and G1/G3 references are comparisons only. The prototype uses licensed local artwork, fictional additional visual studies and mock provenance/actions; it proves neither provider relationships nor real recommendations. Explore links currently open fixture Blender Studio pages; mock Library buttons must be replaced with validated production integration. Existing Header, Sidebar, MovieArtwork, Radix and Motion patterns are reused; the shared Movie Card remains available for suitable integration. Stage 8 A1/B2/C2/D and all previously accepted surfaces remain preserved.

## Accepted preferences and behavioral profile

Only new persistent preference data: `User.preferredGenreIds Int[] @default([])`, with a simple database cardinality constraint where compatible with migration conventions. Preferences belong to the session-derived account, persist across sessions/devices and are removed with account deletion. IDs are unique positive values, canonically ascending; validate nonempty writes against the movie-genre dictionary. Empty clears without provider availability. Preserve stored retired IDs until edit/clear, but exclude confirmed retired IDs from active affinity. No separate entity, anonymous persistence, preference page or generalized framework.

One effective signal per movie: **Rating > Favorite > Watchlist > Watched**. Neutral/negative ratings override collection flags; deleting a rating exposes the next applicable signal. Ratings and Watched remain independent. Accepted weights:

| Signal                         | Effective weight           |
| ------------------------------ | -------------------------- |
| Rating 10 / 9 / 8 / 7 / 6 / 5  | +6 / +5 / +4 / +2 / +1 / 0 |
| Rating 4 / 3 / 2 / 1           | −1 / −2 / −3 / −4          |
| Favorite / Watchlist / Watched | +4 / +1.5 / +0.5           |

Distribute each movie's weight equally across its distinct valid genres. Let `P_g` and `N_g` be positive and absolute negative allocations to genre g, and `P`/`N` their totals across usable sampled metadata:

```text
positive(g) = P_g / P when P > 0, otherwise 0
behavior(g) = positive(g) - 0.25 * N_g / max(P + N, 4)
explicit(g) = 1 for a valid selected genre, otherwise 0
hybrid(g) = 0.60 * explicit(g) + 0.40 * behavior(g) when both sources are usable
```

Use an available source at full strength when the other is absent. Negative-only evidence remains negative evidence, not confirmed enjoyment. Genre choices are signals rather than hard filters. Successful preference changes affect the next calculation immediately. Missing metadata contributes nothing and is not negative evidence.

Final simplification: begin with a deterministic representative signal sample and **at most eight metadata attempts**, preserving meaningful positive, negative and weaker signals. Avoid elaborate shortlist/bucket/refill machinery; the earlier larger sampling proposal is not a requirement to fill more slots. Deterministic ordering uses signal strength where applicable, record update time and TMDB ID; metadata scheduling should interleave meaningful signal categories. Complete candidate eligibility is independent of this sample.

## Candidates, ranking and reasons

Acquire at most four combined explicit/positive-behavioral Discover pages, three **TMDB Similar Movies** pages, one Trending page and one Popular page. Give selected genres meaningful coverage; deduplicate overlapping genre requests. One page per source; no per-candidate detail requests. Seeds are up to three distinct rating-8–10 films or unrated Favorites, with rating-first precedence, effective-weight/update-time/ID ordering and limited genre diversity using already enriched metadata. No additional detail requests solely for seeds. Similar capability may be reused later, but a Movie Details rail/redesign is not authorized.

The theoretical raw pool is at most 180 list entries. Deduplicate by TMDB ID, preserving transient distinct source/position/genre/seed provenance. Resolve summaries by fixed source ordering, not completion timing. Do not persist candidate results. Check every candidate against owner-scoped memberships and ratings in bounded ID batches; never assume unsampled movies are unwatched or failed eligibility means eligible.

Primary For You excludes Watched, Watchlist, Favorites, personally rated films and confirmed unavailable/unsuitable records under existing Catalog policies. Review existence alone does not exclude. Unreleased films remain eligible; known dates are displayed honestly. Missing artwork uses fallback rather than exclusion.

```text
Score = 0.65G + 0.15R + 0.15Q + 0.05P
G = 0.75 * max(candidate genre affinities) + 0.25 * average(candidate genre affinities)
R = max((seed effective weight / 6) * ((21 - source position) / 20))
Q = (voteCount * voteAverage + 100 * 6) / (10 * (voteCount + 100))
P = max((21 - source position) / 20) over Trending/Popular provenance only
```

Positions are 1–20 ordering hints, not calibrated similarity. Preserve negative G. Missing/empty candidate genres give G=0; absent related/broad provenance gives R/P=0. Missing vote average or zero votes gives Q=0.6. Do not add numeric popularity solely for ranking. Q describes TMDB audience votes, never critic scores. Multiple seeds/sources use maximum contributions, not uncontrolled addition.

Activate G request-wide when a usable profile exists, including negative-only; R when an eligible candidate has valid related provenance; P when an eligible candidate has broad provenance; Q always. Remove inactive feature weights and divide by their sum **once per request**, never per candidate. Sort unrounded scores descending then numeric TMDB ID ascending with consistent precision. No advanced diversity reranking or random shuffle.

Final reason priority supersedes earlier contribution-comparison proposals: **explicit genre → valid positive related seed → positive behavioral genre → Trending/Popular → audience quality → generic**. Each reason requires real supporting contributing evidence. Use the best R/P source, deterministic numeric genre/seed-ID ties, and Trending before Popular on equal broad evidence. Audience-quality explanation requires at least 7/10 and 100 votes. Missing seed titles use neutral supported copy, without extra fetches or invented names. Do not show match percentages, predicted ratings or AI confidence. Negative-only/Watched-only history is never described as confirmed enjoyment.

## API, state and architecture handoff

Approved private endpoints: GET/PUT `/api/v1/me/genre-preferences`, with `{ genreIds: number[] }` and complete replacement/idempotent semantics; GET `/api/v1/me/recommendations?limit=12`, default 12, valid range 1–24. Strict shared Zod schemas reject unsupported inputs and validate complete existing MovieSummary items.

```text
RecommendationResponse = {
  items: { movie: MovieSummary, reason: RecommendationReason }[],
  limit: number,
  mode: 'personalized' | 'negative_only' | 'generic',
  completeness: 'complete' | 'partial'
}
RecommendationReason =
  { code: 'EXPLICIT_GENRE' | 'BEHAVIORAL_GENRE', genreId: number } |
  { code: 'FAVORITE_SEED' | 'HIGH_RATING_SEED', tmdbMovieId: number, title: string | null } |
  { code: 'TRENDING' | 'POPULAR' | 'AUDIENCE_QUALITY' | 'GENERIC' }
```

Implement these as discriminated runtime variants. This accepted design supersedes the historical proposed `strategy`/reason shape in the original API document; shared runtime contracts/OpenAPI have not yet been implemented. Return unique ordered items up to the limit, including valid empty results. No score or internal provider provenance is exposed. Positive genre or related evidence is personalized; negative-only is distinct; no usable personal feature is generic. Incomplete signal/source acquisition sets partial, including empty results. Full candidate-provider failure returns unavailable, and failed/incomplete eligibility fails safely rather than exposing unchecked candidates. Anonymous For You uses existing public catalog content for generic exploration; it does not call a private `/me` endpoint.

One RecommendationsModule: controller, orchestration service and ordinary pure ranking/reason functions. Reuse Users, Library, Journal and Catalog through focused service methods for preference reads, bounded signals, complete eligibility, metadata and Similar acquisition. No extra repository layer, strategy/explanation framework, scheduler or cache infrastructure. Only the approved User field is added to persistence.

Evaluation ceilings: eight initial signal-detail attempts, nine candidate-list operations, 40 actual outbound HTTP attempts, 2.7-second overall deadline and 1.5-second enrichment cutoff. Initial logical concurrency is at most four enrichment and four list operations, with an initial physical concurrency budget of six outbound calls including dependencies. Reconcile these with existing Catalog coordination during focused implementation; they are not justification for new scheduling infrastructure. Nested configuration/dictionary reads count: the conservative inspected schedule allows `17 * 2 + 5 = 39`, but actual calls, cancellation and deadline feasibility must be verified. Prefer fewer requests and policy-compatible request-local dependency reuse over new scheduling/accounting infrastructure. Reserve complete eligibility-check time, cancel on deadline/capacity limits, and retain no blanket retries, unbounded pagination or persistent provider metadata. The existing 2.2-second Catalog/3-second consumer boundaries remain constraints, not proof of throughput.

Account/session-generation query keys: `['private', 'recommendations', userId, generation, limit]` and `['private', 'genre-preferences', userId, generation]`. Initial freshness is two minutes for recommendations (no focus refetch) and 30 seconds for preferences, subject to provider policy. Invalidate recommendations after successful preference, single/bulk Library and Rating mutations; Review-only changes do not invalidate. No optimistic ranking. Suppress known newly ineligible items during refresh; never reuse private results across generations. Cancel/clear on sign-out, account change, deletion or scope retirement and reject late publication. Redux owns identity; TanStack Query owns server state. No private backend result cache is justified.

Use session-derived identity, expected-account header/isolation checks, existing mutation protections, private/no-store responses and private logging restrictions. Recommendations and preferences remain behind the existing Library isolation and independent Journal production activation boundaries. Account deletion must remove preferences and retire private client state. None of this planning bypasses provider rights, retention, historical ownership, licensing/provenance, security, accessibility/device, infrastructure, production activation or release gates.

## Verification reused and remaining delivery

Stage 9.2A is Owner accepted and committed locally. It implements only `User.preferredGenreIds` and its cardinality migration, strict shared preference contracts/OpenAPI, and private GET/PUT preferences in the existing Users controller/service. Nonempty replacements use Catalog genres; reads and empty clearing need no provider. Existing session, expected-account, mutation, Library isolation and Journal production guards apply. Deleting the User removes preferences without a new entity or cleanup subsystem. No new architectural layer, dependency or cache was introduced.

Focused verification passed: API build/typecheck and API/contracts lint, contract typecheck, seven contracts/OpenAPI tests, twelve existing Users/Journal tests and one isolated PostgreSQL HTTP integration scenario covering defaults, canonical/idempotent writes, validation, ownership, provider 429/502/503, retired IDs, clearing, gates and concurrent deletion. The integration applies migrations only to a disposable test schema and closes its ephemeral server in `finally`; existing local application databases still require the migration before using this field. Live TMDB validation is delegated to the unchanged Catalog Adapter and mocked at that boundary in this scenario. At the Stage 9.2A handoff, signals and all recommendation integration remained future work; that substage is now accepted and committed.

Successful existing evidence is reused: TypeScript, focused ESLint and formatting; desktop 1440px, tablet 768px, mobile 390px and small-mobile 320px browser checks; full 19-genre fixture, stable before/after button geometry, no genre checkmarks, max-three/counter, keyboard selection, cancel/failure preserving saved values, pending/clear/save, Escape/focus return, reachable final genre, 1/6/12-film selections and all final visual states. Earlier focused checks covered normal/reduced motion, stable ordinary film transitions and no selection-triggered API/provider calls. Ignored screenshots are under `tmp/freeze-*`; they are local evidence, not repository release assets. No redundant test rerun is needed for documentation-only closure.

Stage 9.2B adds the accepted RecommendationsModule with an internal signal service and a pure calculation file. This separates bounded Prisma/Catalog orchestration from independently testable precedence, sampling and affinity arithmetic without another persistence layer. Repeatable-read account-scoped queries take at most eight rows per signal category and retrieve ratings for the bounded Library IDs so neutral/negative precedence cannot be lost. The eight-film sample interleaves positive ratings, negative ratings, Favorites, Watchlist and Watched, ordered within categories by strength, update time and movie ID. There is no metadata refill or exhaustive history scan.

Request-local movies/dictionary results can be reused. Otherwise dictionary acquisition precedes at most eight detail attempts, with three concurrent logical detail reads (leaving room for their configuration dependencies) and a shared 1.5-second enrichment cutoff. Catalog coordination, cancellation and retention policy are reused unchanged. Missing metadata contributes nothing; provider failure/cutoff marks the internal result partial. A failed dictionary read does not establish retirement, so saved selections remain provisional signals; a successful dictionary excludes confirmed retired IDs without deleting stored preferences. No candidate generation, ranking, reasons, endpoint or frontend integration is included.

Focused Stage 9.2B verification: API build/typecheck, API lint, formatting, seven pure calculation tests, six orchestration tests, the existing Journal production-gate test and one disposable PostgreSQL integration test. Tests cover fixed weights, precedence/deduplication, category sampling, positive/negative normalization, all hybrid source cases, metadata reuse/failure, cutoff cancellation and late-publication rejection, account isolation, fresh preference edits and deletion. No application server is started. This verifies logical bounds and formulas, not live-provider latency or request-wide physical accounting with future candidate acquisition. Stage 9.2B is now Owner accepted and committed locally.

Stage 9.2C extends the existing Catalog Adapter with page-one [TMDB Similar Movies](https://developer.themoviedb.org/reference/movie-similar), normalized MovieSummary pages and existing coordination/cancellation. No Recommendations provider endpoint, public route, retention or new dependency is added. Selected genres receive Discover coverage first, then distinct positive behavioral genres up to four combined pages. Seeds come from the existing effective signal sample: eligible ratings precede unrated Favorites, sorted by weight/time/ID; limited new-genre diversity operates only within the same precedence/weight tier. Missing seed metadata needs no fetch and gives a null title. Up to three seed pages plus Trending and Popular produce at most nine pages/180 raw entries. Sources are merged in Discover/Similar/Trending/Popular order regardless of completion, retaining distinct genre/seed/position evidence. Broad sources are acquired early for fallback.

An internal candidate service supplies orchestration and an ordinary pure source-planning/merge file keeps selection independently testable. Three bounded list workers, the existing eight-detail signal cap and no retries give a conservative outbound bound of `8*2+1 + 4*3+5*2 = 39`, including dictionary/configuration reads. Acquisition stops at 2.5 seconds from pipeline start to reserve 200ms of the 2.7-second evaluation deadline for eligibility; late results cannot publish. Every merged ID receives account-scoped Library and Rating checks in batches of at most 100 in a repeatable-read transaction. Any failed batch or inactive account fails closed. Review-only, unreleased and missing-artwork films remain eligible. Candidate-only Catalog reads reject a page containing confirmed adult/video records rather than changing provider positions; that page becomes a partial source failure and ordinary Catalog output remains unchanged. Complete provider failure is unavailable; successful empty results and partial empty results remain distinct.

Stage 9.2C verification: API build/typecheck, lint and formatting; 12 new candidate/Catalog/database tests and 18 focused existing signal, production-gate and Catalog tests passed. Synthetic transport tests count actual dependency calls through the real Catalog/Adapter and confirm at most 39 attempts with no per-candidate details. Disposable PostgreSQL verification covers all owner exclusions, other-account independence and fresh post-sampling exclusions. Live TMDB latency, cancellation overlap under load and comprehensive end-to-end performance remain deferred. No final ranking, reasons, recommendation endpoint, frontend or Stage 10–12 implementation is included. Stage 9.2C is now Owner accepted and committed locally.

Stage 9.2D adds one pure TypeScript file for component calculations, request-wide normalized weights, reason selection and bounded ranked results. It consumes the existing eligible candidate result and makes no database/provider calls or runtime service imports. The frozen G/R/Q/P formula, negative affinities, maximum source contributions, full-pool activation before limiting and unrounded float64/numeric-ID ordering are preserved. Reasons follow the accepted evidence priority, with best-source and numeric-ID ties, null seed titles and neutral inferred-genre codes rather than enjoyment claims. Generic fallback items keep generic reasons even in a personalized request; valid related evidence can establish personalized mode without usable genre metadata. Results default to 12, accept integer limits 1–24, propagate completeness and omit internal scores/provenance.

Stage 9.2D verification: API build/typecheck, lint, formatting and 31 focused tests passed (15 new ranking/reason fixtures plus 16 existing affinity, candidate and production-gate tests). Fixtures cover all eight active-feature combinations, worked scores, negative-only and cold-start profiles, evidence priority, quality thresholds, numeric ties/close unrounded scores, missing metadata, result limits, immutable inputs and stable provenance ordering. No servers, new services, persistence, cache, dependencies, recommendation endpoint or frontend integration were introduced. Shared runtime recommendation contracts and guarded API integration remain Stage 9.2E work; live-provider and broader integration verification remain deferred. Stage 9.2D changes remain unstaged for Owner acceptance.

These checks and Owner visual acceptance do not establish live provider quality, production API persistence, real private mutations, request-budget feasibility or full hardware/device/assistive-technology certification. Retain those implementation and release requirements.

| Next authorized delivery unit, after separate approval | Required result                                                                                                                                           |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9.2A / 9.2B                                            | Persist/validate explicit preferences; implement bounded owner-scoped signal aggregation and accepted profile rules.                                      |
| 9.2C / 9.2D                                            | Implement Similar/candidate acquisition, request limits, deterministic ranking and evidence-backed reasons.                                               |
| 9.2E                                                   | Integrate private contracts, guards, complete eligibility, partial/unavailable semantics and account isolation.                                           |
| 9.3                                                    | Integrate accepted D2/G2 with actual queries, mutations, validated Movie Details destinations, shared Library actions and all accepted states.            |
| 9.4 / 9.5                                              | Focused real integration/QA and Owner visual, functional and native Code Diff acceptance; record remaining production gates and close Stage 9 separately. |

Apply the minimum-sufficient implementation principle throughout. Keep changes unstaged until Owner review; Stage 9.1 closure authorizes no Stage 9.2 work, staging, commit, push, merge, tag, deployment or production activation.
