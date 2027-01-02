# Transactional email refinement — Stage 10.6

**CLOSED — PASS. Owner visual and functional acceptance confirmed 2 January 2027; local closure commit authorized.** This is a targeted email presentation/maintainability refinement. It does not freeze or close Stage 10, begin Stage 10.6C, authorize production configuration changes, deployment or Community activation.

## Owner acceptance and closure

The Owner accepted the shared templates, purpose-specific copy, lifetime constants, security guarantees and actual Mailpit desktop/mobile presentation. Existing verification evidence below is retained and reused; no passed tests or browser checks were repeated for closure. No further template, policy or authentication refinements were made.

The local commit contains this refinement and its documentation only. The shared `email-action.service.ts` is staged only for the lifetime import and two unchanged-lifetime issuance expressions. The separate registration-continuation implementation, migrations and other pre-existing working-tree changes remain outside this commit. Local screenshots and measured evidence remain preserved as ignored acceptance artifacts.

## Implementation

All three purposes share one fluid, table-based FRAME layout: black and charcoal surfaces, warm gold, a FRAME wordmark, system sans-serif body typography, a local serif heading, consistent spacing and a security-note separator. Verification and recovery use the same gold CTA. Deletion uses a prominent, selectable monospace code panel and no action link. There are no external fonts, images, decorative assets or dependencies. Important styles are inline; the fixed-width Outlook fallback is conditional and the normal layout is fluid with a 560px maximum.

| Purpose      | Subject                          | Destination / instruction                                                                                                         | Expiry     |
| ------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Verification | Verify your email — FRAME        | Canonical `/verify-email#token=…`; explicitly verify, then set a password in the original tab or choose **Continue here instead** | 24 hours   |
| Recovery     | Reset your password — FRAME      | Canonical `/reset-password#token=…`; save a new password, then sign in; existing sessions are signed out                          | 30 minutes |
| Deletion     | Confirm account deletion — FRAME | Exact code in open account settings; explicit confirmation is still required                                                      | 10 minutes |

`email-delivery.service.ts` now handles configuration, provider payloads, transport and sanitized errors. `email-templates.ts` generates the shared HTML and plain text with distinct purpose-specific content. Token fragments are URL-encoded; links and deletion codes are HTML-escaped. The caller still supplies the AuthConfig-validated canonical origin. Delivery endpoints, headers, timeouts, redirect rejection, provider-body disposal and error handling remain unchanged.

No existing centralized email-expiry constants were present. The previous issuance values were extracted into the small `email-policy.ts` constant and reused by issuance and copy. No token lifetime or authentication policy changed. The registration browser-cookie lifetime remains its independent existing policy. Focused template tests follow the repository's existing `test/*.test.cjs` / compiled TypeScript convention rather than introducing a separate runner or dependency for `.spec.ts`.

## Changed files in this refinement

- `apps/api/src/auth/email-templates.ts` — shared layout, purpose content, escaping, HTML/plain-text generation.
- `apps/api/src/auth/email-policy.ts` — unchanged verification/recovery/deletion lifetimes.
- `apps/api/src/auth/email-delivery.service.ts` — calls the extracted template generator; transport preserved.
- `apps/api/src/auth/email-action.service.ts` — only the lifetime import and two issuance expressions are changed by this refinement. Its pre-existing accepted registration-continuation changes remain uncommitted.
- `apps/api/test/email-templates.test.cjs` — 9 focused template checks.
- `apps/api/test/email-delivery.test.cjs` — all-purpose Mailpit and Resend payload checks.
- This report and the Master Roadmap acceptance record.

## Verification

**23 focused automated checks pass:** 9 template, 3 delivery and 11 email-action cases. Coverage includes purpose copy and expiry, shared layout, plain-text alternatives, canonical fragment links, token encoding and HTML escaping, exact deletion codes, unchanged lifetime values, Mailpit restrictions, Resend payloads and sanitized failures, generic acknowledgements, response floors, eligibility, publication ordering and throttling. The new escaping test was corrected to expect both URL encoding and HTML attribute escaping. The passed action/delivery tests were reused after that fixture-only correction.

API TypeScript compilation, scoped ESLint, formatting and diff-whitespace checks pass. No new dependencies or migrations are introduced by this refinement.

### Actual local delivery and authentication

The real registration, password-forgot and authenticated deletion-challenge endpoints generated all three messages through FRAME's configured **Mailpit HTTP send API**. Mailpit returned the expected distinct subjects and both HTML/plain-text parts. Verification/recovery URLs use `http://127.0.0.1:3000` with token fragments and no token query parameters. Mailbox token/code hashes match the corresponding database records. Observed lifetimes agree with the unchanged 24-hour, 30-minute and 10-minute policies.

Focused real API checks passed:

- Opening the verification link does not consume mailbox proof or establish a session. Explicit verification succeeds; replay is rejected. Password completion establishes the exact registered identity and retains the transaction-bound `/for-you` destination.
- Password recovery succeeds and rejects replay. Replacement-password sign-in returns the correct identity, and logout is verified.
- Deletion challenge leaves the disposable account present. A well-formed incorrect code is rejected with **403**; the exact delivered code plus explicit deletion confirmation succeeds. The code remains session-bound. An initial harness assertion incorrectly expected 400 for the well-formed incorrect code; that expectation was corrected, and only the remaining deletion check was repeated. Registration and recovery evidence from the earlier run was reused.

The harness also initially attempted an unsupported APIRequestContext cookie setter; it was corrected to provide storage state when creating that context. Cleanup completed on both failure paths. These harness corrections did not require application authentication changes.

### Actual Mailpit previews

Captured and visually inspected each message in Mailpit at **1440 × 1000 desktop** and **393 × 852 mobile**. The actual Mailpit preview widths are 1048px and 377px, respectively. Mailpit's preview frame was expanded only in height for full-message screenshots, preserving its width and the delivered email HTML. Screenshots exclude the unrelated inbox. No horizontal overflow or browser exceptions; link actions retain 52px height, and the deletion code remains legible at 24px. Explicit font styling on the outer table preserves sans-serif body typography when a client sanitizes body styles.

| Email             | Desktop                                                               | Mobile                                                               |
| ----------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Verification      | [Mailpit preview](../tmp/email-refinement/verify-desktop-mailpit.png) | [Mailpit preview](../tmp/email-refinement/verify-mobile-mailpit.png) |
| Password recovery | [Mailpit preview](../tmp/email-refinement/reset-desktop-mailpit.png)  | [Mailpit preview](../tmp/email-refinement/reset-mobile-mailpit.png)  |
| Account deletion  | [Mailpit preview](../tmp/email-refinement/delete-desktop-mailpit.png) | [Mailpit preview](../tmp/email-refinement/delete-mobile-mailpit.png) |

Measured delivery/layout/cleanup results: [final evidence](../tmp/email-refinement/evidence.json). Earlier passed registration/recovery results: [reused evidence](../tmp/email-refinement/previous-evidence.json). These are ignored local acceptance artifacts.

## Limits, cleanup and handoff

Actual Gmail, Apple Mail and Outlook rendering is not claimed; local browser previews and conservative email HTML are verified. Resend payloads and failure handling were tested with a stub, without an external send, charge or production configuration change. Existing Google OAuth Owner acceptance, cross-tab/fallback acceptance and the documented pre-existing registration DI fixture failure are retained; this refinement does not repeat that authentication campaign. Existing Stage 11 additive migration requirements and [production release blockers](production-release-gates.md) remain in force, including the separately documented uncommitted registration-continuation migration handoff.

All disposable users, sessions, tokens, registration transactions, deletion barriers and Mailpit messages were removed. Both real API runs verified unchanged fingerprints for all **16** local database tables after cleanup; no Owner records or messages were removed. Agent browser contexts were closed.

No servers or launchers were started or terminated by the agent. The existing Owner-managed web server on **3000**, API watch process on **3001**, and Docker Mailpit on **8025/1025** were reused. The API watcher restarted its own child in response to source edits; this remains Owner-managed. Final listener identities are recorded in the acceptance evidence directory at handoff.

**Transactional email refinement CLOSED — PASS.** Local commit only; no push, deployment or production configuration changes are authorized.
