# Stage 8.1 — Ratings & Reviews visual baseline

**Status:** Owner visually accepted and frozen on 16 December 2026. This is a design baseline, not production acceptance. The approved execution sequence remains Stage 8 Ratings & Reviews, Stage 9 Recommendations, Stage 10 Integration & Quality, Stage 11 Deployment and Stage 12 Final Acceptance & Freeze. Historical roadmap numbering is preserved for later authorized reconciliation.

## Product and interaction decisions

- One private integer rating from 1 to 10 and at most one private plain-text review per user and movie; review text is 1–5,000 characters after trimming.
- Rating uses a cinematic segmented scale in a popover, with immediate save on selection. Review uses a cinematic modal and explicit save.
- Rating, Review and Watched are independent. After a successful rating or review save, offer a non-blocking, explicit Mark as Watched action when applicable; never change Watched automatically.
- Personal Library contains Collections (Watchlist, Favorites, Watched) and Journal (Ratings, Reviews). Each history is independently accessible, including films with no collection membership.

## Frozen visual direction

- **A1 — Refined Gold:** equal-height segments, restrained gold cumulative selection, clear hierarchy, hover preview and feedback.
- **B2 — Collections + Personal Journal:** retain Movie Details collection controls and add a distinct compact journal region. Clearly distinguish FRAME personal ratings from the TMDB aggregate.
- **C2 — Cinematic Immersion:** a readable, private review modal with restrained current-film artwork. Reuse already available artwork without a decorative provider request; support unavailable-artwork static fallback and reduced motion, without new complex ambient effects.
- **D — Library Journal Integration:** preserve the existing collection navigation, add a Journal group, use a movie-oriented Ratings grid and an editorial, text-oriented Reviews layout. Preserve Stage 7 atmosphere rules and do not expand its source pool to ratings or reviews.

The development-only reference is `/dev/journal-design`, implemented in `apps/web/src/app/dev/journal-design/`. Its local fixtures and mock state are visual references, not production records. Reusable starting points include Movie Details styles and composition, the Personal Library shell and cards, `MovieArtwork`, existing dialog and menu primitives, and the established design tokens and motion preferences. Production integration must use the actual accepted components where appropriate.

## Deferred integration and acceptance

Stages 8.2–8.5 must implement and verify actual Library shell and movie-card integration, owner-scoped persistence and contracts, independent history sorting and pagination, cross-surface account-isolated server-state synchronization, failure recovery, production-grade focus and accessibility, and real mobile virtual-keyboard behavior. Prototype interactions do not establish these capabilities. Owner review remains required for the integrated experience.

Stage 7's accepted functionality and visuals remain intact. TMDB provider rights and retention, historical personal-data ownership, security and data protection, licensing/provenance, infrastructure, deployment, accessibility/device evidence and other recorded production gates remain unresolved. See [production release gates](production-release-gates.md), [engineering debt](engineering-debt.md), and the [Stage 7 closure](master-roadmap.md#stage-7-closure-and-revised-delivery-sequence--16-december-2026). This freeze does not waive any release gate or authorize Stage 8.2 implementation.
