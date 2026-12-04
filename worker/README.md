# NGR Gold Alerts Worker

Cloudflare Worker for authenticated, per-Firebase-user XAU/USD alerts and Firebase Cloud Messaging push delivery.

## Deployment

The GitHub Actions workflow deploys this Worker when files under `worker/` change.

Required GitHub repository settings (names are case-sensitive):

- Secret `CF_API_TOKEN`: Cloudflare API token with Workers Scripts Edit and Workers KV Storage Edit permissions.
- Secret `CF_ACCOUNT_ID`: Cloudflare account ID.
- Variable `CF_KV_NAMESPACE_ID`: existing KV namespace ID bound as `ALERTS_KV`.
- Secret `FCM_SERVICE_ACCOUNT_JSON`: Firebase service-account JSON with permission to send Firebase Cloud Messaging messages.

The workflow generates `worker/wrangler.toml`, configures a one-minute cron, deploys the Worker, syncs `FCM_SERVICE_ACCOUNT_JSON` as a Worker secret, and checks `/health`.

Optional AI secret:

- `GEMINI_API_KEY`: configure directly as a Cloudflare Worker secret if ZYRO AI endpoints are to be used. The deployment workflow does not currently sync this secret.

Never commit service-account JSON, API keys, or other secrets.

## Authentication and origin

- `GET /health` is public and reports status/configuration booleans only, including whether the optional Gemini AI secret is configured.
- All other API routes require a Firebase ID token in `Authorization: Bearer <token>`.
- The Worker verifies the token with Firebase Identity Toolkit and requires a verified email.
- Browser requests are restricted to the GitHub Pages origin `https://kumailabbas007.github.io`.
- User alert and push-token records are stored under Firebase UID-scoped keys in the `ALERTS_KV` namespace.

## API

- `GET /health`: public service status, KV/FCM/optional AI configuration booleans, and monitor interval.
- `POST /claim-device`: migrate a legacy device alert list into the signed-in Firebase account.
- `GET /push-status`: check whether the signed-in account has registered push devices.
- `POST /push-token`: register a Firebase web-push token for the signed-in account.
- `POST /test-notification`: send a test FCM notification to registered devices.
- `GET /price`: return a fresh indicative XAU/USD spot quote.
- `GET /alerts`: list the signed-in user's active alerts.
- `POST /alerts`: create a target-crossing alert using JSON `{ "condition": "touch", "level": 3000, "expiry": "Until deleted" }`. The Worker also accepts the configured expiry values `24 hours` and `7 days`.
- `DELETE /alerts?id=<uuid>`: delete one of the signed-in user's alerts.
- `POST /ai-coach` and `POST /zyro-coach-v2`: optional educational AI-coach endpoints requiring `GEMINI_API_KEY`.

## Price and notification behavior

- Cron runs once per minute; it is not a tick-level feed.
- The Worker reads `https://xaus.com/api/v1/spot?compact=1`.
- It validates the spot price, feed status, source age, and timestamp. Stale or invalid prices are skipped.
- A `touch` alert triggers when the observed spot quote reaches the target or crosses it between consecutive scheduled observations.
- Alerts are one-shot: after FCM accepts a notification, the alert is removed. Failed sends are retained for retry, with a delay after FCM rate limiting.
- XAUS spot is indicative and can differ from Exness/MT5 executable quotes. Verify on the broker platform before acting.
- No alert service can guarantee every intraminute movement or instant device delivery.

## Security notes

- Do not put shared Worker secrets in the static GitHub Pages app.
- Firebase ID tokens are verified server-side before user-scoped data is accessed.
- Keep the Cloudflare API token, FCM service-account JSON and Gemini API key private.
