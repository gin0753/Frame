# FRAME — Product Specification (V1)

**Status:** Stage 0.3 architecture baseline · **Date:** 2026-10-23 · **Scope:** V1 only

## Community implementation status

Stages 9.5A–F are locally accepted, complete and CLOSED. [Community integration and stage exit](community-integration.md) records Stage 9.5F verification and Owner acceptance as PASS WITH CONDITIONS on 29 December 2026; [Community moderation](community-moderation.md) retains the reporting/provisioning contracts and lifecycle guide. Reports do not automatically hide content. Hidden reviews are excluded from public threads and FRAME ratings, and hidden replies from visible counts. All community production routes and UI remain disabled; no subsequent stage or deployment is authorized.

## 1. Product promise

FRAME is a premium cinematic **movie discovery and personal movie journal**. A visitor can discover a film, understand what it is, save it, record a rating/review after watching, and receive relevant movie suggestions. FRAME **does not stream films** and is not a social network.

**Four pillars:** (1) discovery and movie information; (2) personal movie management; (3) ratings and reviews; (4) bounded, explainable personalization.

**Primary product differentiator:** visual and interaction quality, backed by a real functional full-stack loop. Engineering decisions should reinforce a front-end-first, full-stack portfolio rather than maximising backend complexity.

## 2. Users and jobs

| Persona            | Job                                                    | V1 proof                                             |
| ------------------ | ------------------------------------------------------ | ---------------------------------------------------- |
| Anonymous explorer | Find a compelling movie and understand why to watch it | Home → browse/search → detail                        |
| Registered viewer  | Keep track of interesting and watched movies           | Sign in → Watchlist/Favorites → mark watched         |
| Reflective viewer  | Remember impressions                                   | Film detail/library → rate and write/edit own review |
| Returning viewer   | Discover another suitable film                         | Personalized suggestions → detail → save             |

## 3. Main flows and acceptance

1. **Discover:** home, curated sections, genre exploration, search/filter/sort, pagination, empty/loading/error states. Film cards open canonical film detail pages.
2. **Understand:** film overview, year/release date, runtime, countries/languages where supplied, genres, cast/director, trailer link where supplied, artwork, external data attribution and a clear external source link. Budget/revenue and media score information appear **only when available and licensed/attributable**; never synthesize missing figures or present TMDB user vote as critic rating.
3. **Keep:** authenticated user adds/removes Watchlist or Favorites, can mark a film Watched, and can view their own lists. Anonymous actions prompt sign-in and return to the original context.
4. **Reflect:** logged-in user records one personal rating per film (**integer 1–10**, no half-steps in V1), and at most one editable review per film. Delete/edit own content; privacy default **private to account** in V1. Rating can exist without written review. Watched is an independent boolean; an optional user-editable viewing date is not required to mark a film watched. Rating/review does not automatically mark watched; offer an explicit separate confirmation.
5. **Recommend:** a returning user sees a modest ranked selection derived from favorite genres, saved/watched/rated movies and liked films; each item has a transparent reason (e.g. “Because you liked sci-fi”). Generic trending/genre suggestions are used for cold start; exclude already-watched titles from the primary recommendation rail.

## 4. V1 feature inventory

| Capability      | Must ship                                                                                         | Explicit limit                                          |
| --------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Cinematic UI    | Responsive home, rails, immersive detail, polished navigation, reduced-motion support             | Performance/accessibility above decorative animation    |
| Catalog         | TMDB-backed trending/popular/genre/search/details/people preview                                  | Third-party catalog metadata is read-only               |
| Search          | Query, genre, release-year range, sort, pagination, deep-linkable URL state                       | No advanced semantic search or full custom search index |
| Movie profiles  | Description, directors/cast, release dates, runtime, art, TMDB votes, optional finance/media info | No unverified third-party critic-score aggregation      |
| Account         | Register/login/logout, secure session, account deletion capability                                | No OAuth provider required at V1 baseline               |
| Library         | Watchlist, Favorites, Watched and personal rating/review                                          | No social follows, public feed or multiple lists        |
| Recommendations | Explainable rules/content signals, fallback for sparse data                                       | No ML pipeline, collaborative filtering or embeddings   |
| Quality         | Tests, keyboard accessibility, resilient states, deployments, observability basics                | No distributed microservices                            |

## 5. Explicitly out of scope

Streaming/playback; social follows or a public feed; follower notifications; paid subscriptions; mobile native apps; multi-provider watch availability guarantees; scraping critic sites; AI chatbot; ML recommendations; rich-text review editor; editable movie metadata; multi-language content localization. Reconsider only through a separately approved change request; **V1 is frozen after Stage 15**.

**Owner-approved Stage 9.5 exception:** Movie Details will include independent public community reviews, likes on reviews, single-level replies, reporting and a protected lightweight moderation page. Public display names are explicitly configured independently of account identity. Public review ratings produce a separate FRAME average; private Journal records and the frozen recommendation algorithm remain independent. Implementation is staged and production activation remains gated on moderation and abuse prevention. See [Stage 9.5A architecture](community-architecture.md).

**Stage 9.5D implementation:** Stage 9.5C is accepted and frozen. Likes now supply actual Top ranking; single-level replies load lazily in collapsed threads with chronological offset pagination. The same movie/session spoiler rules apply to reviews and replies. Deleted reviews become anonymous, non-rating placeholders only while replies survive; account deletion removes the account's authored content while preserving unrelated replies. New interactions are blocked on closed threads, with own-reply deletion retained. Production stays disabled; reporting and moderation remain deferred. See [discussion implementation and verification](community-discussion.md).

**Owner-approved Stage 9.5C design refinement, 28 December 2026:** Community Reviews uses a subtle combined FRAME/TMDB rating panel, one eligible review count, single-column reviews and Top/Latest underline navigation. Private and public display names and their independent previews are managed in My profile, with public-name controls under Community profile; initial public-name setup remains available during first public publication. Account settings retains account information and security/deletion controls without duplicate identity editors. Movie Details has no name-editing action. A movie-scoped Show spoilers switch applies to all spoiler reviews and later pages, with individual Reveal/Hide overrides retained across sorting. All spoiler reviews start collapsed regardless of ownership, explicitly superseding the earlier own-review exception. Global changes reset individual overrides; changing movie/account resets disclosure synchronously and Watched status does not reveal content. Apply the same policy to replies in separately authorized Stage 9.5D. Top/Latest may coincide until likes exist; no engagement is fabricated. Production community features remain disabled. See the [approved interaction details](community-architecture.md#owner-approved-review-experience---28-december-2026) and [frontend verification record](community-frontend.md).

## 6. UX and visual baseline

**Stage 9.1 Owner acceptance — 18 December 2026:** For You uses D2 — Refined Lens with G2 — Adaptive Popover / Mobile Sheet, Refined Gold highlight-only genre selection, interactive cinematic preview, visible explainable reasons, responsive layout and reduced motion. Optional account-level genre preferences and the accepted product/interaction details are recorded in the [Stage 9 design baseline](recommendations-design.md). This closes design/prototype work only; Stage 9.2 production implementation and activation remain separately gated. Earlier visual alternatives are development comparisons, not additional product layouts.

**Stage 9.3B recommendation policy, Owner approved 27 December 2026:** optional genre choices have equal positive importance, with no hidden priority from selection order or positive behavioral reinforcement. Preserve the evaluated existing negative behavioral contribution (C2); users without explicit preferences retain behavioral recommendations. Preferences are signals, not hard filters or equal-count quotas. Keep transparent evidence-based reasons and the approved D2/G2 experience. A displayed primary reason is not the film's complete genre membership.

For complete 12-film batches, preserve the highest-scoring eight and flexible 8+2+2 source opportunities. Aim softly for two suitable films per selected genre and approximately 60% maximum genre concentration using complete actual output metadata, including overlapping genres. Source coverage, negative signals, quality, protected films and scarce alternatives can prevent those targets. Do not move concentration to another genre or fabricate explanations to suggest balance. Scoring components, account exclusions, exploration limits, UI, API contracts and production gates remain unchanged; Stage 9.3B implementation remains subject to Owner acceptance.

### Premium consumer product design and frontend craftsmanship

FRAME is a premium consumer-facing Movie Discovery Platform, not a functional CRUD application or an administrative dashboard. Visual sophistication, brand consistency, user experience, interaction quality and frontend engineering craftsmanship are fundamental project requirements, not optional enhancements. They apply to every user-facing surface regardless of usage frequency, functional complexity or business importance.

**Visual complexity may vary between pages, but design quality must not.**

Every user-facing feature must maintain FRAME's visual language and design system; receive deliberate visual and interaction design before implementation; and use refined typography, spacing, composition, surfaces and hierarchy. It must provide meaningful, polished interactions and transitions; complete loading, empty, error, success, disabled and other relevant states; considered responsive layouts; and accessible interaction. Reuse mature components without letting generic default styling dictate the finished product.

Visual and UX acceptance is required alongside functional and engineering acceptance. Functional completeness alone is insufficient for frontend acceptance, and visual and UX quality are not optional polish to defer until after implementation. Sophistication must not justify unnecessary complexity, excessive animation, poor performance or overengineering. This principle applies throughout FRAME's lifecycle, including low-frequency account pages, dialogs, menus and edge states.

**Decision:** the existing repository through Stage 0.2B.3 is authoritative, including `apps/web/src/app/globals.css`: canvas `#101113`, surface `#1C1E22`, primary text `#F4F2EE`, secondary text `#A7A8AC`, accent `#D99C67`; Instrument Serif for editorial/display and Inter for UI/body. Preserve the fluid 90rem container, existing clamp-based gutters/section spacing, breakpoints, carousel peeking and mobile refinements. Do not impose a new column grid or replace typography. Stage 0.4 adds bounded interaction/motion to this baseline; it does not redesign the Homepage.

Preserve the existing Hero, rails/cards, editorial banner, Genre Browser, header/footer, server/client boundaries, Radix focus management and Embla behavior. Maintain visible focus, comfortable touch targets, truthful unavailable controls, mobile header without SOON labels, readable Hero content, native vertical scrolling and reduced-motion support. A reviewed browser screenshot/interaction baseline is mandatory **before any motion changes**; see the roadmap gate.

### Working Stage 7.1 accepted visual contract — 12 December 2026

The Owner accepted C+B2 Cinematic Collector's Gallery, Search/Discover refinement, Refined Amethyst Silk for Homepage Unavailable and Subtle Movie Details Grid Distortion. The precise defaults and Stage 7.3 integration requirements are recorded in [the roadmap freeze](master-roadmap.md#stage-71-final-design-freeze--owner-accepted-12-december-2026). This is a deliberate amendment to the visual baseline for those surfaces, not a global redesign or production activation; the normal Homepage carousel and accepted Stage 6 identity/account experience are preserved.

Library memberships remain independent. Viewing dates are optional, editable and clearable, without automatically selecting today. Populated collections use collection-driven, independently seeded, session-stable Grid Motion; genuinely empty active collections use the approved Side Ray, while filtered zero matches do not. Search starts with “Find your next film.” over Golden Silk at 87.5%; submitted queries use “Search films.” with restrained Golden Aurora. Search and Discover use six columns at ≥1600px with existing smaller breakpoints and stable card dimensions. Details use the reviewed Subtle preset exclusively on the backdrop, with the original static image for idle, reduced-motion, touch-only and renderer-unavailable presentation.

Shared tokens, premium fallbacks, foreground readability and account/system motion preferences govern page-specific atmospheres; do not stack animated effects unnecessarily or reduce accepted visual quality without measurements/capability evidence. Stage 7.2 owns Library backend/shared state; Stage 7.3 integrates the accepted consumer experience and cinematic refinements. Ratings/reviews and recommendations remain later stages. Visual acceptance does not settle historical personal-content ownership, provider-content rights/retention, third-party licensing/shader provenance, security, deferred account deletion or production-release gates.

## 7. Information architecture

- `/` cinematic discovery home
- `/discover` browse/filter/sort; `/search?q=...` search results
- `/movies/[tmdbId]` detail (canonical numeric TMDB movie ID)
- `/people/[tmdbId]` optional limited V1 cast/crew profile, only if scoped in Stage 6
- `/login`, `/register`
- `/me/watchlist`, `/me/favorites`, `/me/watched`, `/me/reviews`, `/me/settings`
- `/for-you` recommendations (sign-in preferred; generic fallback)

**Navigation transition decision:** Stage 3 live cards/Hero link to the verified public TMDB movie page until `/movies/[tmdbId]` is implemented and tested in Stage 5. Retained Blender fixtures keep their official destinations. Stage 5 switches live destinations to internal routes atomically with route availability; never emit dead internal links. Accessible names identify the actual destination (TMDB, Blender Studio, or FRAME details), rather than hardcoding Blender Studio. Fixture slugs are not TMDB identities; mapping requires verification against provider records. Canonical internal navigation is a V1 exit requirement, not a claim about Stage 3.

## 8. Success definition

**Functional exit test:** From a clean account, browse a real TMDB result → open its detail → authenticate → add to Watchlist → mark Watched → rate and write/edit/delete a review → see a personalized recommendation with explanation → save another film. Refresh, sign out/in, and verify persistence and ownership isolation.

**Usability exit:** fully responsive at representative desktop/tablet/mobile sizes; keyboard-only key journeys; reduced-motion; loading, empty, permission, third-party outage, and retry affordances.

**Engineering exit:** backend boundaries enforced, reproducible local setup, automated tests for core contracts/ownership, production deployment and monitoring, written architecture and release notes.

## 9. Scope control and decision policy

Must-have means required for the four-pillar loop. Could-have does not enter V1 without replacing equal effort. For every stage: define acceptance and non-goals, implement only the stage, run validation, document outcomes, receive review before advancing. External metadata richness is **best-effort**; absence must never break detail rendering. Potential privacy/publication decisions require explicit approval; reviews remain private by default.

## 10. Open decisions for Stage 0.4 / implementation

- Choose deployment vendors and verify ingress, server connectivity, cookie/security and image behavior in implementation. Same-origin routing, integer ratings, independent watched state, optional viewing date and image policy are settled designs in the companion documents; no vendor is mandated.
- Decide whether person profile pages are Stage 6 V1 must-have or a limited inline cast/director presentation is enough.

These are **tracked decisions**, not permission to start implementing extra capabilities.
