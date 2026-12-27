# MarketAlerts (`market-alert-worker`)

[![CI](https://github.com/zelenia-labs/marketalerts/actions/workflows/ci.yml/badge.svg)](https://github.com/zelenia-labs/marketalerts/actions/workflows/ci.yml)
[![Pages](https://github.com/zelenia-labs/marketalerts/actions/workflows/pages.yml/badge.svg)](https://github.com/zelenia-labs/marketalerts/actions/workflows/pages.yml)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflareworkers&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-5.x-6E9F18?logo=vitest&logoColor=white)
[![Dependabot](https://github.com/zelenia-labs/marketalerts/security/dependabot)](https://github.com/zelenia-labs/marketalerts/security/dependabot)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Last Commit](https://img.shields.io/github/last-commit/zelenia-labs/marketalerts)

Live dashboard & Wilder RSI(14) oversold chart: **https://zelenia-labs.github.io/marketalerts/**

Cloudflare Worker + pnpm monorepo that monitors `VOO` and `VEU` using a two-cron architecture, in-memory Wilder `RSI(14)` and drawdown recalculation over cached daily closes, grouped `ntfy` push notifications, and a static GitHub Pages telemetry app.

## Architecture

- **Daily Baseline Sync (`0 22 * * 1-5` UTC):** Fetches ~260 consolidated daily closes per ticker, computes `sma200`, `rollingHigh60`, and `rollingHigh252`, and stores `baseline:${symbol}` in Cloudflare KV (`MARKET_ALERT_STATE`). Skips writes when `lastBarDate` is unchanged and the newer baseline fields are already present.
- **Intraday Check (`*/15 13-21 * * 1-5` UTC):** Gates on `America/New_York` market hours (`09:30–16:00`, Mon–Fri; starts at `13:00 UTC` to cover `09:30 EDT`). Fetches only the current quote, exits silently (`market_closed_or_stale`) if the quote is older than 30 minutes, appends the live price (or replaces today's bar if `baseline.lastBarDate` matches the quote's NY date) in memory, and recalculates `RSI(14)` and `drawdownPct` from scratch.
- **Market Data Providers:** Uses **Twelve Data** as primary when `MARKET_API_KEY` is configured (sent via `Authorization: apikey <key>` header) and automatically falls back to **Yahoo Finance**.
- **Grouped Notifications & Safety Nets:**
  - Groups multiple triggered tickers in a single run into one `ntfy` notification using the highest priority (`urgent` over `high`).
  - **Deferred alert-state persistence:** Alerted ticker KV state (`state:${symbol}`) is written only *after* `ntfy` confirms delivery (via `Promise.allSettled`), so transient outages do not silently swallow alerts.
  - **Sanitized `ntfy` errors:** Network errors strip the private `NTFY_TOPIC` before logging.
  - **Sanity check:** Aborts market alerts if `|price - lastClose| / lastClose > 15%` and sends a data-anomaly warning instead (isolated in its own `try/catch`).
  - **Isolated per-job healthcheck:** Tracks `consecutiveFailures` separately under `health:state:intraday` and `health:state:daily_sync` so intraday successes never mask daily-sync failures. Sends a single daily degraded alert once a job hits `>= 3` consecutive failures (including `missing_baseline` and `ntfy` delivery errors) and always persists health state even if `ntfy` is unreachable.

## Alert & Rearm Rules

Configured via `vars` in `wrangler.jsonc`:

| Rule | Default | Behavior |
|---|---|---|
| `OVERSOLD_WARN` | `drawdownPct <= -5` and `rsi14 <= 35` | Priority `high` |
| `OVERSOLD_EXTREME` | `rsi14 <= 30` OR `drawdown252Pct <= -10` | Priority `urgent` |
| Cooldown | `30` minutes | Minimum time from `lastAlertTs` before re-alerting the same ticker |
| Hybrid Rearm | `rsi14 >= 45` OR (`>= 10` business days and `>= 2%` lower price) | Resets regime to `NORMAL` or permits a new alert on deeper drops |

## Configuration & Secrets

Non-sensitive thresholds, `TICKERS="VOO,VEU"`, and `NTFY_BASE_URL` live in `wrangler.jsonc` under `vars`. At runtime, `src/config.ts` validates positive thresholds, ensures `EXTREME_RSI_MAX <= WARN_RSI_MAX`, and enforces `https://` for `NTFY_BASE_URL` (allowing `http://localhost` / `http://127.0.0.1` for local dev), falling back to safe defaults with a structured warning if invalid.

Sensitive credentials must be stored as encrypted Cloudflare Secrets (never committed):

- `NTFY_TOPIC` (required for notifications): Private `ntfy` topic name.
- `TEST_SECRET` (required for manual HTTP endpoint): Token protecting `fetch`.
- `MARKET_API_KEY` (optional): Twelve Data API key. Without it, Yahoo Finance is used directly.

## Manual HTTP Endpoint

Protected by `TEST_SECRET` via header-only authentication (`Authorization: Bearer <TEST_SECRET>` or `X-Test-Secret: <TEST_SECRET>`). Query-string secrets are rejected with `401`. `GET /` is read-only and returns `{ tickers, baselines, states, health: { intraday, daily_sync } }`; mutating actions require `POST` (otherwise `405 Method Not Allowed`).

```bash
# Inspect cached baselines, ticker states, and per-job health state
curl -sS -H "Authorization: Bearer $TEST_SECRET" https://<your-worker>.workers.dev/

# Force daily baseline sync
curl -sS -X POST -H "Authorization: Bearer $TEST_SECRET" "https://<your-worker>.workers.dev/?action=sync_daily"

# Run intraday check (add &force=true outside NY market hours)
curl -sS -X POST -H "Authorization: Bearer $TEST_SECRET" "https://<your-worker>.workers.dev/?action=check&force=true"
```

## Local Development & Scripts

```bash
pnpm install
pnpm run dev                # Start local Vite dev server for the web app
pnpm run check              # Web typecheck, tests, and Vite build
pnpm run snapshot:generate  # Refresh sanitized web/public/data/snapshot.json
pnpm run worker:check       # Worker + core typecheck and tests with coverage
pnpm run check:all          # Full verification (web + worker + core)
pnpm run worker:dev         # Test Worker locally against live KV (with TEST_SECRET in .dev.vars)
pnpm run worker:dev:cron    # Simulate Cron Triggers locally (/__scheduled?cron=...)
pnpm run worker:logs        # Stream live production logs (wrangler tail)
pnpm run worker:secrets     # List secret names configured in Cloudflare (never values)
```

| Script | Command | Purpose |
|---|---|---|
| `dev` | `pnpm --filter @market-alerts/web dev` | Start Vite dev server for the web app |
| `build` | `pnpm --filter @market-alerts/web build` | Build web app for GitHub Pages |
| `preview` | `pnpm --filter @market-alerts/web preview` | Preview built web app locally |
| `typecheck` | `pnpm --filter @market-alerts/web typecheck` | Typecheck web app |
| `test` | `pnpm --filter @market-alerts/web test` | Run web app unit tests |
| `check` | `pnpm run typecheck && pnpm run test && pnpm run build` | Full web verification |
| `snapshot:generate` | `tsx scripts/generate-snapshot.ts` | Generate sanitized `snapshot.json` |
| `worker:dev` | `wrangler dev` | Local Worker HTTP testing against live KV (`remote: true`) |
| `worker:dev:cron` | `wrangler dev --test-scheduled` | Trigger scheduled crons locally via `/__scheduled` |
| `worker:logs` | `wrangler tail` | Stream live production Worker logs |
| `worker:secrets` | `wrangler secret list` | Verify configured Cloudflare secret names |
| `worker:typecheck` | `tsc --noEmit` | Run strict TypeScript type-checking for Worker & core |
| `worker:test` | `vitest run` | Run Worker & core unit/integration tests |
| `worker:test:coverage` | `vitest run --coverage` | Run Worker & core tests with V8 coverage report |
| `worker:check` | `pnpm run worker:typecheck && pnpm run worker:test:coverage` | Full Worker & core verification suite |
| `worker:types` | `wrangler types` | Regenerate `worker-configuration.d.ts` after editing `wrangler.jsonc` |
| `worker:deploy` | `wrangler deploy` | Deploy the Worker to Cloudflare |
| `check:all` | `pnpm run check && pnpm run worker:check` | Full monorepo verification suite |

CI (`.github/workflows/ci.yml`) runs `typecheck`, `test`, and `wrangler deploy --dry-run` on every push to `main` and pull request.

## Cloudflare Deployment

1. Ensure the `MARKET_ALERT_STATE` KV namespace exists and its `id` is set in `wrangler.jsonc`:
   ```bash
   ./node_modules/.bin/wrangler kv namespace create MARKET_ALERT_STATE
   ```
2. Set encrypted secrets (use e.g. `openssl rand -hex 32` for `TEST_SECRET`):
   ```bash
   ./node_modules/.bin/wrangler secret put NTFY_TOPIC
   ./node_modules/.bin/wrangler secret put TEST_SECRET
   ./node_modules/.bin/wrangler secret put MARKET_API_KEY # optional
   ```
3. Deploy:
   ```bash
   pnpm run deploy
   ```
4. *(Optional, recommended after testing)* Set `"workers_dev": false` in `wrangler.jsonc` and redeploy to run cron-only with zero public HTTP surface.

## License

[MIT](LICENSE)
