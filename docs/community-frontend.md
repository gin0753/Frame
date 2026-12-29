# Community frontend: accepted baseline

Stage 9.5A-F is locally accepted and closed. Owner accepted F as **PASS WITH CONDITIONS on 29 December 2026**. Stage 9.5C and its final visual refinements remain frozen; D/E add discussion and moderation within that design. **Production remains NO-GO: community routes and UI remain disabled.**

This is the final baseline, superseding the chronological color trials, fixed-header variants, Account-settings identity placement and own-review spoiler exceptions. [Architecture](community-architecture.md), [discussion](community-discussion.md), [moderation](community-moderation.md) and the [integration report](community-integration.md) retain contracts, lifecycle decisions, operational procedures and stage-exit evidence.

## Movie Details and public identity

Community Reviews is an inline, single-column section independent of private Journal actions. FRAME and TMDB share a subtle rating panel with independent scores, counts and empty states. FRAME uses the eligible published-review count; thread count controls pagination and may include anonymous deleted parents. The list omits decorative heading dividers, redundant counts, introductory privacy copy and public-name editing. Subtle review separators and Top/Latest underline navigation remain. Desktop rating-panel height is approximately 140-160px through natural spacing, without a fixed mobile height.

My profile manages independent private and public display names with corresponding identity previews. Community profile shows an initial-based avatar, public name and Edit action. Account settings manages account information, authentication/security, passwords and deletion, without duplicate name editors. First-time contributors explicitly set up their public name during publication. Configured contributors see a compact avatar/name in the composer, with management linked to My profile. Names resolve through the user relation for existing reviews and replies; the identity fields remain separate.

## Composer, controls and confirmations

The public composer reuses cinematic modal primitives and the shared Rating Scale. Warm-charcoal surfaces, warm off-white text, neutral secondary text, champagne-gold accent and restrained borders inherit existing theme tokens. Overlay opacity, surface contrast and shadows provide separation. Copy private review remains champagne; standard Delete review is a muted, borderless tertiary text action. Destructive red is reserved for final destructive confirmation. The frozen [button conventions](button-interaction-consistency.md) apply.

Artwork is restricted to the seamless cinematic header. Artwork, title, public/private guidance and form share one scrollable content region. There is no fixed top bar or reserved header strip. Close is a transparent, borderless overlay anchored to the modal container, with a centered icon, at least a 44px hit area, hover-only translucent background and visible focus. Close and the action footer stay accessible without obscuring fields. Thin, low-contrast scrollbars remain.

The textarea starts at 170px, uses CSS content sizing within a viewport-responsive cap, and disables manual resizing. Necessary native text scrolling begins after that cap. Engines without content sizing retain an editable native textarea. Paragraph breaks, long strings and Unicode code-point counting are preserved. The counter shows the actual draft length, such as 4 / 5,000; the Contains spoilers checkbox and counter share a row where space permits. Validation appears directly below its field with accessible descriptions and focused recovery.

The shared Rating Scale provides progressive filling, consistent contrast, hover preview/restoration, keyboard selection, touch operation and disabled/focus/pressed states. Gold fill and selected text update together without the former low-contrast background transition. Private rating clicks save immediately; public selection changes only the draft until publication or Save.

Copy private review explicitly produces an unpublished draft; it never synchronizes private/public records automatically. Dirty closing and replacement require confirmation. Discard, replace and delete use compact centered panels, preserving the mounted, dimmed composer, draft, scroll position and bounds. Confirmations contain focus, use safe initial focus, support Escape and restore the original control. Mutation errors remain in the relevant form context. Failed publication/edit/deletion retains recoverable state.

## Spoiler disclosure

All spoiler reviews and replies start collapsed, regardless of ownership or Watched status. Concealed bodies are absent from the DOM, including during initial rendering and session transitions. The compact movie-scoped Show spoilers switch has accessible switch semantics and keyboard support.

- ON reveals all applicable content; OFF collapses it. Either global change clears individual overrides, including for later pages.
- Individual Reveal/Hide remains available afterwards. Both states use the same compact icon, label and action row; expanded content follows below it.
- Sorting and pagination preserve disclosure. Movie or account/session-generation changes initialize fresh collapsed state synchronously.

The switch reflects the last global choice, not every individual override. Review text has a readable maximum width, preserves paragraphs and wraps long strings. This explicitly supersedes every historical own-review reveal exception.

## Data, discussion and isolation

One account/session-scoped infinite query supplies reviews, FRAME summary and the viewer review. Top and Latest have separate sort keys; Load More uses real offsets and deduplicates IDs when concurrent changes shift pages. Top uses actual likes; engagement is never fabricated. Own reviews participate in normal sorting with a separate edit entry. Replies load on disclosure and paginate chronologically. Empty published threads offer Reply directly; pending submissions and dirty-sort changes preserve the accepted protections.

Community failures have independent loading, empty, retry and mutation-recovery states and do not block Movie Details or private Journal. Disabled production features are omitted rather than shown as errors. Viewer-specific reads require matching session/expected-account boundaries; unscoped reads remain anonymous.

Identity changes refresh relevant community queries, including inactive movie data, without invalidating private Journal or recommendation queries. Likes and viewer-specific reported state reconcile cached sorts/pages; Report becomes disabled Reported after success and stays truthful after refresh. Account retirement prevents obsolete reads/mutations from publishing into the next viewer's caches. Local engagement updates retain visible Top order until a fresh ranked read.

## Verification and evidence

The [integration report](community-integration.md#verification-results) is the maintained final result index: 48 focused frontend tests, eight API/PostgreSQL tests, strengthened discussion verification, seven real-browser journey groups, TypeScript/lint/build and OpenAPI evidence. These are reused stage-exit results, not new cleanup totals. Coverage includes identity, CRUD, rating independence, private copying, disclosure, pagination, account retirement, reporting/moderation, placeholders and deletion.

Desktop/tablet/mobile verification covers 1440, 768, 390 and 320px, short/long forms, keyboard focus, touch, pending/error recovery and confirmation restoration. Final local captures and results remain under ignored tmp/9.5f-exit/; earlier refinement evidence stays at its original local paths. [Evidence policy](evidence/README.md) records access and the proposed minimal repository set. Chromium emulation is not physical-device, all-browser or screen-reader certification.

## Maintenance and remaining boundaries

Community tests are grouped into browsing/disclosure, composer, profile, engagement/reporting and replies, with shared test support. Assertions remain intact. Cleanup does not change algorithms, APIs, migrations, authentication, privacy, production gates or approved visual behavior.

The former 272-line chronological report is preserved byte-for-byte under ignored docs/baselines/repository-cleanup-2026-12-29/docs/community-frontend.md and in Git history. Superseded designs remain historical evidence, not alternative specifications. The [debt register](engineering-debt.md) and [release checklist](community-integration.md#outstanding-release-checklist) retain production blockers. Owner accepted the repository cleanup on 29 December 2026 and authorized its commit and push to the existing branch. Production remains NO-GO; no subsequent stage, deployment or production community activation is authorized.
