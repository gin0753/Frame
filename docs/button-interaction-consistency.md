# FRAME button interaction baseline — 28 December 2026

The Owner requested a targeted interaction pass across Homepage, Discover, Search, For You, Movie Details, Library, Profile, Account settings and existing dialogs. This pass standardizes existing controls without changing page composition, business logic, authentication/privacy boundaries, APIs, database schema, recommendation rules or production community gates. This accepted interaction baseline remains frozen within [locally closed Stage 9.5](community-integration.md); production activation and the next stage remain unauthorized.

## Interaction behavior

| Control                        | Baseline                                                                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary                        | Existing champagne `--accent-champagne`; hover mixes 8% white into the background without changing its text color.                                                                 |
| Secondary                      | Existing neutral stroke; a subtle neutral background highlight on hover, with no gold hover border.                                                                                |
| Tertiary                       | Borderless text action; supporting text brightens to the existing primary text color on hover. Contextual champagne actions retain their idle accent.                              |
| Destructive entry point        | Restrained neutral text; a readable muted red hover derived from existing destructive/text tokens. Explicit review, collection and account deletion confirmations remain required. |
| Final destructive confirmation | Existing muted destructive fill, warm primary text and existing destructive hover token.                                                                                           |
| Selected/toggled               | Persistent accent, plus the existing fill, border, filled icon, underline or thumb position. Hover never supplies the only selected indication.                                    |
| Keyboard focus                 | Visible accent outline, independent of hover and selection; shared variants use champagne. Dropdown hover highlight and keyboard focus ring are separate.                          |
| Disabled                       | Reduced emphasis; native disabled semantics remain intact, with hover/pressed selectors guarded.                                                                                   |
| Pressed                        | Immediate brightness feedback without translation, scaling or geometry changes.                                                                                                    |

The existing `Button` variant helper now includes tertiary and destructive text variants alongside primary, secondary, header, ghost and control variants. This extends the existing component rather than introducing another button system. Discover Reset and Search submit explicitly use secondary semantics; Account text cancels and For You contextual text actions use tertiary semantics. Community section primary/secondary controls compose the existing review button styles, retaining their section-specific sizing. Redundant Discover hover/focus rules and Account form pressed overrides were removed.

Native contextual controls use the same token-based behavior. Membership controls no longer acquire gold borders merely on hover; selected memberships and open menus retain their own accent indication. Library removal entry points are neutral text actions until hover, with their existing explicit confirmation. Switches retain their position semantics and show the champagne selected track with a contrasting dark thumb. Existing transparent Close overlays, 44px targets, scrollbar treatment and modal scrolling structures are preserved. Shared modal icon centering replaces the redundant community-only centering declarations. Search Clear and Account dialog Close targets are 44px.

## Intentional differences retained

- Rating scales keep progressive filling, hover/focus previews, keyboard navigation, instant fill/text contrast changes and their existing segment pressed feedback. Private selection saves immediately; public selection remains a draft until Save. Their menu trigger retains Radix's pointer-down opening behavior.
- Navigation tabs, community Top/Latest and recommendation selection retain their existing underline/stripe patterns. Pagination and selected calendar dates keep their established navigation/selection semantics.
- Movie cards retain their image treatment, hover disclosure, responsive membership overlays and keyboard behavior. Homepage arrows retain their quiet circular hover surface and dotted disabled treatment.
- The existing light Hero CTA remains an inverse action over artwork; its hover brightens toward white. Header navigation controls retain their artwork-contrast surface where needed.
- Reversible membership toggles and private rating removal retain their existing immediate behavior; no new confirmation step was added. Irreversible review, collection and account deletion retain explicit confirmation.
- Final destructive confirmations remain filled; ordinary destructive entry points are text actions. Layout, typography, corner radii and cinematic/authentication dialog differences were not redesigned.

## Changed application files

All application edits are CSS or existing variant/class assignments. No hooks, mutation handlers or state-management logic were added or changed.

| Area                                    | Files under `apps/web/src`                                                                                                                                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared                                  | `components/ui/button.tsx`, `app/globals.css`                                                                                                                                                                                    |
| Homepage/navigation/supporting controls | `components/layout/header-account.module.css`, `components/ui/deletion-notice.module.css`, `features/auth/auth-shell.module.css`, `features/movies/components/movie-pagination.module.css`                                       |
| Discover/Search/For You/Movie Details   | `app/discover/discover-filters.tsx`, `app/discover/discover.module.css`, `app/search/page.tsx`, `app/search/search.module.css`, `app/for-you/for-you.tsx`, `app/for-you/for-you.module.css`, `app/movies/[id]/detail.module.css` |
| Profile/Account                         | `features/account/account.module.css`, `features/account/forms.module.css`, `features/account/password-dialog.tsx`, `features/account/display-name-editor.tsx`, `features/account/delete-account-dialog.tsx`                     |
| Library                                 | `features/library/personal-library.module.css`, `features/library/membership-actions.module.css`, `features/library/gallery-memberships.module.css`                                                                              |
| Reviews/ratings/community               | `features/reviews/review.module.css`, `features/reviews/review-modal.tsx`, `features/ratings/rating.module.css`, `features/community/community-editor.tsx`, `features/community/community.module.css`                            |

## Verification

**232 focused tests passed across 17 files**, covering the shared Button, carousel, Header, Discover, Search, For You, Homepage genre/Hero controls, Library page/membership/viewing date, Account, community section/query behavior, private review modal, private/shared ratings and Movie Details. Web TypeScript and focused ESLint passed. Formatting and diff checks passed. No redundant CSS-mirroring unit tests were added; computed browser styles verify the visual interaction contract.

The real Chromium/API/PostgreSQL journey passed **26 representative interaction checks** at desktop width, plus all eight requested page groups at **390px**. Checks cover actual hover backgrounds/text, unchanged secondary border colors, pressed feedback without transform/geometry changes, keyboard focus, disabled controls, selected genre and membership states, switches and safe confirmation focus. Library and account/review final confirmation styles were inspected without submitting destructive actions. A disposable favorite toggle was saved and restored through the real API. PostgreSQL confirmed that the original private Journal record remained unchanged.

Native mobile-emulated touch journeys passed at **390px and 320px**: private/public identity editing entry points, Cancel, password visibility and Close, switches, genre choices, Search Clear, public draft rating selection and safe discard confirmation. The public rating stayed unchanged in PostgreSQL until publication; the draft was discarded and private Journal text remained unchanged.

Reduced motion passed for FRAME controls: the maximum sampled transition duration was **0.00001s**. The separate Next.js development-tools launcher has its own 0.25s transition and was explicitly excluded from FRAME controls; it was not modified. The expected anonymous `/api/v1/me` 401 was observed before authentication. Anonymous and authenticated checks use separate browser contexts. An exploratory run encountered the existing account-unavailable recovery state; the final authenticated journey passed without needing recovery.

Evidence: [desktop/responsive states](../tmp/button-pass/verification.json) and [native touch journey](../tmp/button-pass/touch-verification.json).

| Representative capture       | Desktop                                                 | Mobile                                                       |
| ---------------------------- | ------------------------------------------------------- | ------------------------------------------------------------ |
| Homepage                     | [1440px](../tmp/button-pass/home-desktop.png)           | [390px](../tmp/button-pass/home-mobile.png)                  |
| Discover                     | [1440px](../tmp/button-pass/discover-desktop.png)       | [390px](../tmp/button-pass/discover-mobile.png)              |
| Search                       | [1440px](../tmp/button-pass/search-desktop.png)         | [320px touch](../tmp/button-pass/touch-search-320.png)       |
| For You                      | [1440px](../tmp/button-pass/for-you-desktop.png)        | [390px](../tmp/button-pass/for-you-mobile.png)               |
| Genre preferences            | [1440px](../tmp/button-pass/preferences-desktop.png)    | [390px touch](../tmp/button-pass/touch-genres-390.png)       |
| Profile                      | [1440px](../tmp/button-pass/profile-desktop.png)        | [390px touch](../tmp/button-pass/touch-profile-390.png)      |
| Account                      | [1440px](../tmp/button-pass/account-desktop.png)        | [390px](../tmp/button-pass/account-mobile.png)               |
| Library                      | [1440px](../tmp/button-pass/library-desktop.png)        | [390px](../tmp/button-pass/library-mobile.png)               |
| Public composer              | [1440px](../tmp/button-pass/composer-desktop.png)       | [320px touch](../tmp/button-pass/touch-composer-320.png)     |
| Delete review confirmation   | [1440px](../tmp/button-pass/delete-review-desktop.png)  | [discard at 320px](../tmp/button-pass/touch-discard-320.png) |
| Delete account confirmation  | [1440px](../tmp/button-pass/delete-account-desktop.png) | —                                                            |
| Library removal confirmation | [1440px](../tmp/button-pass/clear-library-desktop.png)  | —                                                            |

Verification uses Chromium desktop/mobile emulation, rather than physical devices or other engines. Provider images use the existing unavailable-artwork fallbacks in this environment. Existing authentication fallback behavior was preserved; this pass does not certify an unrelated backend availability issue. No production build, production activation or deployment was performed.

Browser/account cleanup ran in finally blocks; final main and touch records each report zero remaining fixture accounts. Existing Owner servers were reused unchanged: web **3000/PID 28068** (started 28 December 11:46:41) and API **3001/PID 29068** (started 11:47:05). No application servers were started or stopped and no agent-owned servers remain. No commit, push, deploy or Stage 9.5D work occurred. Stopped for Owner acceptance.
