# Market Alert Worker

[![CI](https://github.com/alejandrocuba/market-alert-worker/actions/workflows/ci.yml/badge.svg)](https://github.com/alejandrocuba/market-alert-worker/actions/workflows/ci.yml)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflareworkers&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-4.x-6E9F18?logo=vitest&logoColor=white)
[![Dependabot](https://img.shields.io/badge/Dependabot-enabled-025E8C?logo=dependabot&logoColor=white)](https://github.com/alejandrocuba/market-alert-worker/security/dependabot)
![Last Commit](https://img.shields.io/github/last-commit/alejandrocuba/market-alert-worker)

Cloudflare Worker that monitors `VOO` and `VEU` using a two-cron architecture, in-memory Wilder `RSI(14)` and 60-day drawdown recalculation over cached daily closes, and grouped `ntfy` push notifications.

## Architecture

- **Daily Baseline Sync (`0 22 * * 1-5` UTC):** Fetches ~100 consolidated daily closes per ticker, computes `rollingHigh60`, and stores `baseline:${symbol}` in Cloudflare KV (`MARKET_ALERT_STATE`). Skips writes when `lastBarDate` is unchanged.
- **Intraday Check (`*/15 13-21 * * 1-5` UTC):** Gates on `America/New_York` market hours (`09:30–16:00`, Mon–Fri; starts at `13:00 UTC` to cover `09:30 EDT`). Fetches only the current quote, exits silently (`market_closed_or_stale`) if the quote is older than 30 minutes, appends the live price (or replaces today's bar if already synced) in memory, and recalculates `RSI(14)` and `drawdownPct` from scratch.
- **Market Data Providers:** Uses **Twelve Data** as primary when `MARKET_API_KEY` is configured (sent via `Authorization: apikey <key>` header) and automatically falls back to **Yahoo Finance**.
- **Grouped Notifications & Safety Nets:**
  - Groups multiple triggered tickers in a single run into one `ntfy` notification using the highest priority (`urgent` over `high`).
  - **Sanity check:** Aborts market alerts if `|price - lastClose| / lastClose > 15%` and sends a data-anomaly warning instead.
  - **Healthcheck (`health:state`):** Tracks `consecutiveFailures` during market hours and sends a single daily degraded alert after `>= 3` consecutive failures.

## Alert & Rearm Rules

Configured via `vars` in `wrangler.jsonc`:

| Rule | Default | Behavior |
|---|---|---|
| `OVERSOLD_WARN` | `drawdownPct <= -5` and `rsi14 <= 35` | Priority `high` |
| `OVERSOLD_EXTREME` | `rsi14 <= 30` | Priority `urgent` |
| Cooldown | `30` minutes | Minimum time from `lastAlertTs` before re-alerting the same ticker |
| Hybrid Rearm | `rsi14 >= 45` OR (`>= 10` business days and `>= 2%` lower price) | Resets regime to `NORMAL` or permits a new alert on deeper drops |

## Configuration & Secrets

Non-sensitive thresholds and `TICKERS="VOO,VEU"` live in `wrangler.jsonc` under `vars`. Sensitive credentials must be stored as encrypted Cloudflare Secrets (never committed):

- `NTFY_TOPIC` (required for notifications): Private `ntfy` topic name.
- `TEST_SECRET` (required for manual HTTP endpoint): Token protecting `fetch`.
- `MARKET_API_KEY` (optional): Twelve Data API key. Without it, Yahoo Finance is used directly.

## Manual HTTP Endpoint

Protected by `TEST_SECRET` via header-only authentication (`Authorization: Bearer <TEST_SECRET>` or `X-Test-Secret: <TEST_SECRET>`). Query-string secrets are rejected with `401`. `GET /` is read-only; mutating actions require `POST` (otherwise `405 Method Not Allowed`).

```bash
# Inspect cached baselines, ticker states, and health state
curl -sS -H "Authorization: Bearer $TEST_SECRET" https://<your-worker>.workers.dev/

# Force daily baseline sync
curl -sS -X POST -H "Authorization: Bearer $TEST_SECRET" "https://<your-worker>.workers.dev/?action=sync_daily"

# Run intraday check (add &force=true outside NY market hours)
curl -sS -X POST -H "Authorization: Bearer $TEST_SECRET" "https://<your-worker>.workers.dev/?action=check&force=true"
```

## Local Development

```bash
pnpm install
pnpm run typecheck
pnpm test
pnpm run dev
```

## Cloudflare Deployment

1. Create the KV namespace and put the returned `id` into `wrangler.jsonc`:
   ```bash
   ./node_modules/.bin/wrangler kv namespace create MARKET_ALERT_STATE
   ```
2. Set encrypted secrets:
   ```bash
   ./node_modules/.bin/wrangler secret put NTFY_TOPIC
   ./node_modules/.bin/wrangler secret put TEST_SECRET
   ./node_modules/.bin/wrangler secret put MARKET_API_KEY # optional
   ```
3. Deploy:
   ```bash
   pnpm run deploy
   ```
