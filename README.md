# NGR TRADES PRO

A mobile-first, installable XAU/USD trading companion by **NGR TRADES by _kumail_07**.

## Included
- Dark interface with restrained gold accents.
- TradingView XAUUSD chart embeds and a separate full-screen chart page.
- Risk/position-size estimator with editable contract-value assumptions.
- Beginner lessons, glossary, quiz, and trading rules.
- Position-size, move-value, P/L, risk/reward, margin, gold-unit, drawdown, and compound-growth calculators.
- Pre-trade checklist, device-local preferences, learning progress, and trading journal.
- Firebase Authentication for verified accounts.
- Registered-user community counter. It starts from a 1,400 baseline and counts verified accounts when they first sign in after the counter was introduced; it is not a retroactive count of all historical Firebase accounts.
- Authenticated Cloudflare Worker price alerts with Firebase Cloud Messaging push notifications.

## Price-alert behavior and limitations
- Cloud alerts require a verified Firebase account, notification permission, a registered push device, and an available Worker/FCM configuration.
- The Worker checks XAU/USD on a one-minute cron schedule. This is not tick-by-tick monitoring and can miss short-lived movements between checks.
- The Worker uses the XAUS spot feed and rejects stale or invalid quotes. Indicative spot prices can differ from Exness/MT5 executable prices.
- A notification is sent when a scheduled check observes the target crossing. Delivery also depends on upstream feed freshness, Cloudflare execution, Firebase Cloud Messaging, and device connectivity/permissions.
- The app does not guarantee detection of every small price move or instant notification delivery.
- The app's saved preferences, learning progress, and journal remain browser/device-local unless separately described otherwise.

## Important limitations
- No broker connection, order execution, or automated BUY/SELL signals.
- TradingView chart data may be delayed and may differ from broker quotes.
- The risk calculator is an estimate. Verify contract size, tick value, minimum volume, spread, commission and margin with your broker.
- News and economic-calendar widgets may display third-party content; the app does not provide a separately licensed real-time news feed.
- Pro/Elite prices are display-only until a compliant payment provider, server-side payment verification, refunds and subscription entitlements are implemented.

Educational tool only, not financial advice. Leveraged trading involves substantial risk.

## Publish with GitHub Pages
Open repository Settings, then Pages. Choose Deploy from a branch, select `main` and the root folder, then Save. The site URL is https://kumailabbas007.github.io/NGR-Trades-Pro/.
