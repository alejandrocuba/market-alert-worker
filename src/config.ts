import type { AppConfig, WorkerEnv } from "./types";

function parseNumberEnv(
  name: string,
  value: string | undefined,
  fallback: number,
  options: { positive?: boolean } = {},
): number {
  if (value === undefined) return fallback;
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || (options.positive && parsed <= 0)) {
    console.warn(
      JSON.stringify({
        event: "config_invalid_fallback",
        key: name,
        fallback,
      }),
    );
    return fallback;
  }
  return parsed;
}

function parseNtfyBaseUrl(value: string | undefined): string {
  const fallback = "https://ntfy.sh";
  const raw = (value ?? fallback).trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(raw);
    const isLocalDev =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol === "https:" || isLocalDev) {
      return raw;
    }
  } catch {
    // Fall through to warning + default below.
  }

  console.warn(
    JSON.stringify({
      event: "config_invalid_fallback",
      key: "NTFY_BASE_URL",
      fallback,
    }),
  );
  return fallback;
}

/**
 * Parses Worker environment bindings and defaults into a validated configuration object.
 */
export function parseConfig(env: WorkerEnv): AppConfig {
  const rawTickers = env.TICKERS ?? "VOO,VEU";
  const tickers = rawTickers
    .split(",")
    .map((ticker) => ticker.trim().toUpperCase())
    .filter((ticker) => ticker.length > 0);

  const warnRsiMax = parseNumberEnv("WARN_RSI_MAX", env.WARN_RSI_MAX, 35, { positive: true });
  const rawExtremeRsiMax = parseNumberEnv("EXTREME_RSI_MAX", env.EXTREME_RSI_MAX, 30, {
    positive: true,
  });
  const extremeRsiMax = Math.min(rawExtremeRsiMax, warnRsiMax);

  return {
    tickers: tickers.length > 0 ? tickers : ["VOO", "VEU"],
    warnDrawdownPct: parseNumberEnv("WARN_DRAWDOWN_PCT", env.WARN_DRAWDOWN_PCT, -5),
    warnRsiMax,
    extremeRsiMax,
    extremeDrawdown252Pct: parseNumberEnv(
      "EXTREME_DRAWDOWN_252_PCT",
      env.EXTREME_DRAWDOWN_252_PCT,
      -10,
    ),
    rearmRsiMin: parseNumberEnv("REARM_RSI_MIN", env.REARM_RSI_MIN, 45, { positive: true }),
    rearmMinBusinessDays: parseNumberEnv(
      "REARM_MIN_BUSINESS_DAYS",
      env.REARM_MIN_BUSINESS_DAYS,
      10,
      { positive: true },
    ),
    rearmDropPct: parseNumberEnv("REARM_DROP_PCT", env.REARM_DROP_PCT, 2, { positive: true }),
    cooldownMinutes: parseNumberEnv("COOLDOWN_MINUTES", env.COOLDOWN_MINUTES, 30, {
      positive: true,
    }),
    staleQuoteMinutes: parseNumberEnv("STALE_QUOTE_MINUTES", env.STALE_QUOTE_MINUTES, 30, {
      positive: true,
    }),
    sanityMaxMovePct: parseNumberEnv("SANITY_MAX_MOVE_PCT", env.SANITY_MAX_MOVE_PCT, 15, {
      positive: true,
    }),
    healthFailureThreshold: parseNumberEnv(
      "HEALTH_FAILURE_THRESHOLD",
      env.HEALTH_FAILURE_THRESHOLD,
      3,
      { positive: true },
    ),
    ntfyBaseUrl: parseNtfyBaseUrl(env.NTFY_BASE_URL),
    ntfyTopic: env.NTFY_TOPIC?.trim() || null,
    marketApiKey: env.MARKET_API_KEY?.trim() || null,
  };
}
