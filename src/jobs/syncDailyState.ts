import { parseConfig } from "../config";
import { computeRollingHigh, computeSma } from "../indicators";
import { CompositeMarketDataProvider, type MarketDataProvider } from "../providers/marketData";
import { getBaseline, putBaseline } from "../storage";
import { getNewYorkParts } from "../time";
import type { TickerBaseline, WorkerEnv } from "../types";
import { recordHealthOutcome } from "./health";

export interface SyncTickerResult {
  symbol: string;
  status: "updated" | "skipped_idempotent" | "error";
  lastBarDate?: string;
  rollingHigh60?: number;
  rollingHigh252?: number;
  sma200?: number | null;
  barsCount?: number;
  error?: string;
}

export interface SyncDailyDeps {
  provider?: MarketDataProvider;
  nowMs?: () => number;
  fetchFn?: typeof fetch;
}

/**
 * Post-close daily job: downloads ~260 consolidated daily closes per ticker,
 * computes sma200, rollingHigh60, and rollingHigh252, and writes baseline:${symbol} to KV idempotently.
 */
export async function syncDailyState(
  env: WorkerEnv,
  deps: SyncDailyDeps = {},
): Promise<{ results: SyncTickerResult[]; degradedAlertSent: boolean }> {
  const config = parseConfig(env);
  const fetchFn = deps.fetchFn ?? fetch;
  const provider = deps.provider ?? new CompositeMarketDataProvider(config.marketApiKey, fetchFn);
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const todayNyDate = getNewYorkParts(nowMs).dateStr;
  const results: SyncTickerResult[] = [];
  let hadFailure = false;
  let lastError: string | null = null;

  for (const symbol of config.tickers) {
    try {
      const bars = await provider.fetchDailyCloses(symbol, 260);
      const latestBar = bars[bars.length - 1];
      const existing = await getBaseline(env.MARKET_ALERT_STATE, symbol);

      if (
        existing &&
        existing.lastBarDate === latestBar.date &&
        existing.rollingHigh252 !== undefined &&
        existing.sma200 !== undefined
      ) {
        console.log(
          JSON.stringify({
            event: "daily_sync_skipped",
            symbol,
            lastBarDate: latestBar.date,
          }),
        );
        results.push({
          symbol,
          status: "skipped_idempotent",
          lastBarDate: latestBar.date,
          rollingHigh60: existing.rollingHigh60,
          rollingHigh252: existing.rollingHigh252,
          sma200: existing.sma200,
          barsCount: existing.closes.length,
        });
        continue;
      }

      const closes = bars.map((bar) => bar.close);
      const rollingHigh60 = computeRollingHigh(closes, 60);
      const rollingHigh252 = computeRollingHigh(closes, 252);
      const sma200 = computeSma(closes, 200);
      const baseline: TickerBaseline = {
        symbol,
        lastBarDate: latestBar.date,
        lastClose: latestBar.close,
        rollingHigh60,
        rollingHigh252,
        sma200,
        closes,
        updatedAt: new Date(nowMs).toISOString(),
      };

      await putBaseline(env.MARKET_ALERT_STATE, baseline);
      console.log(
        JSON.stringify({
          event: "daily_sync_updated",
          symbol,
          lastBarDate: baseline.lastBarDate,
          lastClose: baseline.lastClose,
          rollingHigh60: baseline.rollingHigh60,
          rollingHigh252: baseline.rollingHigh252,
          sma200: baseline.sma200,
          barsCount: baseline.closes.length,
        }),
      );

      results.push({
        symbol,
        status: "updated",
        lastBarDate: baseline.lastBarDate,
        rollingHigh60: baseline.rollingHigh60,
        rollingHigh252: baseline.rollingHigh252,
        sma200: baseline.sma200,
        barsCount: baseline.closes.length,
      });
    } catch (error) {
      hadFailure = true;
      lastError = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          event: "daily_sync_error",
          symbol,
          error: lastError,
        }),
      );
      results.push({
        symbol,
        status: "error",
        error: lastError,
      });
    }
  }

  const degradedAlertSent = await recordHealthOutcome({
    kv: env.MARKET_ALERT_STATE,
    config,
    hadFailure,
    lastError,
    todayNyDate,
    nowMs,
    job: "daily_sync",
    fetchFn,
  });

  return { results, degradedAlertSent };
}
