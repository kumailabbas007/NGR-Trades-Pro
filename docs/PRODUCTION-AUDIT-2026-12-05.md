# NGR TRADES PRO — Technical Audit
Date: 2026-12-05
Scope: GitHub repository source, Firestore rules, Cloudflare Worker source, service worker, CI workflows, and automated mobile-browser smoke tests.

## Executive summary

The immediate duplicate `authGate` HTML ID defect was corrected in commit `2e18d3a01e66067cde11e142696a02cd78c7936e`. The latest app validation workflow and GitHub Pages deployment both completed successfully. The browser smoke-test job passed.

This is a source-code and mocked-browser audit, not a penetration test, independent financial-data certification, or proof that all production integrations are healthy. Real Firebase, FCM, Cloudflare KV, market-feed, Gemini, and payment-provider behavior still requires controlled live testing.

## Verified

- Main app and full-screen chart inline scripts parse.
- HTML IDs are unique in the app and chart pages.
- Service worker syntax and web manifest JSON validate.
- Required app sections and shell files are present.
- Mobile browser smoke tests pass for mocked verified Firebase session, navigation, chart timeframe, calculators, max-risk guard, FCM token registration flow, alert create/delete UI/API flow, Home exit confirmation, and full-screen chart navigation.
- GitHub Pages deployment workflow completed successfully.
- Firebase ID tokens are checked by the Worker through Firebase Identity Toolkit; only verified email accounts are accepted for protected routes.
- Firestore rules scope registration markers to the authenticated UID and prevent client-side update/delete of those markers.
- Worker endpoints use UID-scoped KV keys and the static site origin is restricted by CORS.
- Price-feed validation rejects invalid or stale quotes.
- The app documentation accurately discloses the one-minute monitoring interval and indicative spot-price limitations.

## Findings and risks

### P0 — No current CI blocker
Status: Resolved for the current commit. Earlier validation failed because of duplicate `authGate` IDs; the corrected commit now passes.

### P1 — Live integrations are not covered by CI
Severity: High
The browser test stubs Firebase and the Worker. It proves the client flow against deterministic mocks, not real authentication, Firestore transactions/rules, FCM delivery, Cloudflare KV, market-feed availability, or Gemini responses.
Recommendation: Add a staging environment and controlled integration tests using test accounts and non-production secrets. Never expose service-account credentials in browser tests or repository files.

### P1 — Alert delivery can be lost for some registered devices
Severity: High
In `sendFcm`, the Worker treats a notification as successful when at least one device accepts it. If another registered device fails in the same send pass, the alert can still be removed after partial success.
Recommendation: Track per-token delivery results and retry failed tokens, or explicitly define and document first-device-success semantics. Add tests for mixed success/failure and invalid tokens.

### P1 — Scheduled alert checks have no distributed claim/lock
Severity: High
The cron handler reads and sends alerts before writing the updated list back to KV. Overlapping scheduled executions or retries could read the same active alert and send duplicate notifications. KV is not a transactional queue.
Recommendation: Introduce an idempotent delivery record/claim strategy with expiry and stable event IDs; test concurrent scheduled runs before increasing alert volume.

### P1 — Alert monitor scaling is inefficient
Severity: Medium–High
The Worker fetches a fresh market quote inside the per-user KV-key loop. As the number of users grows, this creates repeated upstream requests and increases cron duration and provider load.
Recommendation: Fetch one validated quote per scheduled run (or use a bounded shared quote cache) and reuse it for all accounts in that run. Measure execution duration and KV operation volume.

### P1 — AI endpoints are duplicated
Severity: Medium
`/ai-coach` and `/zyro-coach-v2` implement similar prompts, quotas, model fallback, and response handling separately. Their limits and fallback models differ, making behavior harder to maintain and test.
Recommendation: Consolidate into one versioned handler with shared validation, per-user rate limiting, timeout/retry policy, model configuration, output checks, and sanitized logs. Verify actual model availability and latency with the configured project before release.

### P1 — Subscription access is not production-ready
Severity: High for monetization
Pro/Elite presentation is not equivalent to paid entitlement. No compliant checkout, server-side payment verification, subscription lifecycle, refund handling, or server-enforced premium authorization is established in this repository.
Recommendation: Do not unlock paid-only server features from local storage or client flags. Add a provider-approved payment flow and verify entitlement server-side before advertising paid access as active.

### P2 — User data is primarily device-local
Severity: Medium
Preferences, learning progress, and journal data are documented as browser/device-local. They do not provide reliable cross-device synchronization or recovery.
Recommendation: Design authenticated per-user cloud storage, explicit export/delete controls, schema validation, and conflict handling before migrating existing local data.

### P2 — Browser security headers are not configured in repository
Severity: Medium
The static app has no visible Content Security Policy or Referrer-Policy configured in the checked HTML. GitHub Pages may not provide custom response headers from this repository configuration.
Recommendation: Add a restrictive CSP compatible with required Firebase, TradingView, and font origins using hosting support or a fronting edge configuration. Add Referrer-Policy and Permissions-Policy where supported. Test the policy against all integrations before enforcement.

### P2 — Static HTML uses innerHTML templates
Severity: Medium
The app uses several `innerHTML` assignments for lessons, glossary, rules, and quiz rendering. The inspected values are currently sourced from hard-coded arrays, not directly from user-entered content.
Recommendation: Keep untrusted values out of these templates; use `textContent`/DOM construction for future user-generated content and add a regression test for HTML injection.

### P2 — Market data is not broker execution data
Severity: High for trading decisions
The Worker uses an indicative XAUS spot feed and the chart embeds TradingView. Both can differ from Exness/MT5 executable quotes, spread, and contract terms.
Recommendation: Display source and timestamp prominently, clearly label indicative/delayed data, and require users to verify price and contract details in their broker platform. Do not claim tick-level alerts.

### P2 — Exit behavior cannot terminate the browser process
Severity: Low / platform limitation
A web page cannot reliably force-close Chrome. The current implementation uses browser history navigation; actual behavior depends on how the page was opened and browser history state.
Recommendation: Keep the exit confirmation as a navigation convenience and test it on installed PWA and ordinary browser modes. Do not promise to close the browser itself.

## Release readiness

- Static checks: PASS
- Mocked mobile browser smoke tests: PASS
- GitHub Pages deployment: PASS
- Real Firebase/Firestore integration test: NOT VERIFIED
- Real FCM multi-device delivery test: NOT VERIFIED
- Live Worker health and KV/FCM configuration: NOT VERIFIED in this audit session
- Live XAUS feed stability and broker-price comparison: NOT VERIFIED
- Live Gemini request and latency: NOT VERIFIED
- Payment checkout and server-side subscription entitlement: NOT IMPLEMENTED
- Independent penetration test: NOT PERFORMED

## Recommended next engineering sequence

1. Add Worker unit tests with mocked KV, Firebase token verification, FCM, price feed, and Gemini provider responses.
2. Fix partial FCM delivery handling and add idempotent alert claims.
3. Reuse one validated price quote per cron run and add monitoring for run duration/failures.
4. Consolidate the two AI endpoints and run live model smoke tests in a staging environment.
5. Add Firestore emulator tests for registration-counter rules and authenticated data ownership.
6. Add CSP/security headers after inventorying all external origins.
7. Design cloud journal/preferences with migration and export.
8. Implement payment and premium entitlements only after a provider-approved merchant/payout setup is available.

## Product safety baseline

NGR TRADES PRO is an educational trading companion. It does not currently connect to a broker, execute trades, or provide a certified profitable signal service. Calculators are estimates and market alerts are best-effort notifications, not guaranteed execution-price triggers.
