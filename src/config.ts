import type { AppConfig, WorkerEnv } from "./types";

function parseNumberEnv(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Parses Worker environment bindings and defaults into a typed configuration object.
 */
export function parseConfig(env: WorkerEnv): AppConfig {
  const rawTickers = env.TICKERS ?? "VOO,VEU";
  const tickers = rawTickers
    .split(",")
    .map((ticker) => ticker.trim().toUpperCase())
    .filter((ticker) => ticker.length > 0);

  return {
    tickers: tickers.length > 0 ? tickers : ["VOO", "VEU"],
    warnDrawdownPct: parseNumberEnv(env.WARN_DRAWDOWN_PCT, -5),
    warnRsiMax: parseNumberEnv(env.WARN_RSI_MAX, 35),
    extremeRsiMax: parseNumberEnv(env.EXTREME_RSI_MAX, 30),
    rearmRsiMin: parseNumberEnv(env.REARM_RSI_MIN, 45),
    rearmMinBusinessDays: parseNumberEnv(env.REARM_MIN_BUSINESS_DAYS, 10),
    rearmDropPct: parseNumberEnv(env.REARM_DROP_PCT, 2),
    cooldownMinutes: parseNumberEnv(env.COOLDOWN_MINUTES, 30),
    staleQuoteMinutes: parseNumberEnv(env.STALE_QUOTE_MINUTES, 30),
    sanityMaxMovePct: parseNumberEnv(env.SANITY_MAX_MOVE_PCT, 15),
    healthFailureThreshold: parseNumberEnv(env.HEALTH_FAILURE_THRESHOLD, 3),
    ntfyBaseUrl: (env.NTFY_BASE_URL ?? "https://ntfy.sh").replace(/\/+$/, ""),
    ntfyTopic: env.NTFY_TOPIC?.trim() || null,
    marketApiKey: env.MARKET_API_KEY?.trim() || null,
  };
}
