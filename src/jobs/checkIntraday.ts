import { parseConfig } from "../config";
import {
  computeDailyChangePct,
  computeDrawdownPct,
  computeRollingHigh,
  computeSma,
  computeWilderRsi,
  isPriceAnomalous,
} from "../indicators";
import { formatGroupedMarketAlert, sendNtfyNotification } from "../ntfy";
import { CompositeMarketDataProvider, type MarketDataProvider } from "../providers/marketData";
import { evaluateTickerSignal } from "../stateMachine";
import {
  getBaseline,
  getTickerState,
  putTickerState,
} from "../storage";
import { getNewYorkParts, isUsMarketOpenWindow } from "../time";
import type { AlertCandidate, SmaTrend, TickerState, WorkerEnv } from "../types";
import { recordHealthOutcome } from "./health";

export interface CheckIntradayOptions {
  forceOutsideMarketHours?: boolean;
}

export interface CheckIntradayDeps {
  provider?: MarketDataProvider;
  nowMs?: () => number;
  fetchFn?: typeof fetch;
}

export interface CheckTickerSummary {
  symbol: string;
  status:
    | "evaluated"
    | "alert_triggered"
    | "market_closed_or_stale"
    | "anomaly_aborted"
    | "missing_baseline"
    | "error";
  price?: number;
  rsi14?: number;
  drawdownPct?: number;
  drawdown252Pct?: number;
  dailyChangePct?: number;
  sma200Trend?: SmaTrend | null;
  error?: string;
}

export interface CheckIntradayResult {
  skippedMarketClosed: boolean;
  tickers: CheckTickerSummary[];
  groupedAlertSent: boolean;
  degradedAlertSent: boolean;
}

/**
 * Intraday cron job: fetches only current quotes, recalculates RSI(14) and drawdown in memory
 * over cached daily closes, applies alert/rearm rules, sends grouped ntfy alerts, and tracks health.
 */
export async function checkIntraday(
  env: WorkerEnv,
  options: CheckIntradayOptions = {},
  deps: CheckIntradayDeps = {},
): Promise<CheckIntradayResult> {
  const config = parseConfig(env);
  const fetchFn = deps.fetchFn ?? fetch;
  const provider = deps.provider ?? new CompositeMarketDataProvider(config.marketApiKey, fetchFn);
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const todayNyDate = getNewYorkParts(nowMs).dateStr;

  if (!options.forceOutsideMarketHours && !isUsMarketOpenWindow(nowMs)) {
    console.log(
      JSON.stringify({
        event: "intraday_outside_market_hours",
        nowIso: new Date(nowMs).toISOString(),
        todayNyDate,
      }),
    );
    return {
      skippedMarketClosed: true,
      tickers: [],
      groupedAlertSent: false,
      degradedAlertSent: false,
    };
  }

  const summaries: CheckTickerSummary[] = [];
  const pendingAlerts: AlertCandidate[] = [];
  const alertedNextStates: TickerState[] = [];
  let hadFailure = false;
  let lastError: string | null = null;

  for (const symbol of config.tickers) {
    try {
      const baseline = await getBaseline(env.MARKET_ALERT_STATE, symbol);
      if (!baseline) {
        hadFailure = true;
        lastError = `Missing baseline for ${symbol}`;
        console.warn(JSON.stringify({ event: "missing_baseline", symbol }));
        summaries.push({ symbol, status: "missing_baseline" });
        continue;
      }

      const quote = await provider.fetchIntradayQuote(symbol);
      const quoteAgeMs = nowMs - quote.quoteTimeMs;
      if (quoteAgeMs > config.staleQuoteMinutes * 60_000) {
        console.log(
          JSON.stringify({
            event: "market_closed_or_stale",
            symbol,
            quoteAgeMinutes: Math.round(quoteAgeMs / 60_000),
            provider: quote.provider,
          }),
        );
        summaries.push({ symbol, status: "market_closed_or_stale", price: quote.price });
        continue;
      }

      if (isPriceAnomalous(quote.price, baseline.lastClose, config.sanityMaxMovePct)) {
        console.error(
          JSON.stringify({
            event: "price_anomaly_detected",
            symbol,
            price: quote.price,
            lastClose: baseline.lastClose,
          }),
        );
        try {
          await sendNtfyNotification(
            config,
            {
              title: `Posible anomalía de datos en ${symbol}`,
              body: `${symbol}: precio ${quote.price} vs cierre previo ${baseline.lastClose} (> ${config.sanityMaxMovePct}%). Alerta de mercado abortada.`,
              priority: "high",
              tags: "warning,rotating_light",
            },
            fetchFn,
          );
        } catch (notifyError) {
          hadFailure = true;
          lastError = notifyError instanceof Error ? notifyError.message : String(notifyError);
          console.error(
            JSON.stringify({
              event: "ntfy_anomaly_alert_failed",
              symbol,
              error: lastError,
            }),
          );
        }
        summaries.push({ symbol, status: "anomaly_aborted", price: quote.price });
        continue;
      }

      // Append live intraday price in memory (or replace today's bar if baseline is already for quoteNyDate).
      const quoteNyDate = getNewYorkParts(quote.quoteTimeMs).dateStr;
      const seriesWithLivePrice =
        baseline.lastBarDate === quoteNyDate && baseline.closes.length > 0
          ? [...baseline.closes.slice(0, -1), quote.price]
          : [...baseline.closes, quote.price];
      const rsi14 = computeWilderRsi(seriesWithLivePrice, 14);
      const drawdownPct = computeDrawdownPct(quote.price, baseline.rollingHigh60);
      const rollingHigh252 =
        baseline.rollingHigh252 ?? computeRollingHigh(seriesWithLivePrice, 252);
      const drawdown252Pct = computeDrawdownPct(quote.price, rollingHigh252);
      const sma200 = computeSma(seriesWithLivePrice, 200) ?? baseline.sma200 ?? null;
      const sma200Trend: SmaTrend | null =
        sma200 !== null ? (quote.price >= sma200 ? "ARRIBA" : "ABAJO") : null;
      const dailyChangePct = computeDailyChangePct(quote.price, baseline.lastClose);

      const currentState = await getTickerState(env.MARKET_ALERT_STATE, symbol);
      const evaluation = evaluateTickerSignal({
        symbol,
        price: quote.price,
        dailyChangePct,
        drawdownPct,
        drawdown252Pct,
        rsi14,
        sma200Trend,
        nowMs,
        todayNyDate,
        currentState,
        config,
      });

      if (evaluation.alert) {
        // Defer persisting alerted state until ntfy delivery succeeds so outages do not swallow alerts.
        pendingAlerts.push(evaluation.alert);
        alertedNextStates.push(evaluation.nextState);
      } else {
        await putTickerState(env.MARKET_ALERT_STATE, evaluation.nextState);
      }

      console.log(
        JSON.stringify({
          event: "ticker_evaluated",
          symbol,
          provider: quote.provider,
          price: quote.price,
          rsi14: Number(rsi14.toFixed(2)),
          drawdownPct: Number(drawdownPct.toFixed(2)),
          drawdown252Pct: Number(drawdown252Pct.toFixed(2)),
          dailyChangePct: Number(dailyChangePct.toFixed(2)),
          sma200Trend,
          regime: evaluation.nextState.regime,
          alertTriggered: Boolean(evaluation.alert),
        }),
      );

      summaries.push({
        symbol,
        status: evaluation.alert ? "alert_triggered" : "evaluated",
        price: quote.price,
        rsi14: Number(rsi14.toFixed(2)),
        drawdownPct: Number(drawdownPct.toFixed(2)),
        drawdown252Pct: Number(drawdown252Pct.toFixed(2)),
        dailyChangePct: Number(dailyChangePct.toFixed(2)),
        sma200Trend,
      });
    } catch (error) {
      hadFailure = true;
      lastError = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          event: "intraday_ticker_error",
          symbol,
          error: lastError,
        }),
      );
      summaries.push({ symbol, status: "error", error: lastError });
    }
  }

  let groupedAlertSent = false;
  if (pendingAlerts.length > 0) {
    const groupedPayload = formatGroupedMarketAlert(pendingAlerts);
    try {
      groupedAlertSent = await sendNtfyNotification(config, groupedPayload, fetchFn);
      if (groupedAlertSent || !config.ntfyTopic) {
        const persistResults = await Promise.allSettled(
          alertedNextStates.map((nextState) => putTickerState(env.MARKET_ALERT_STATE, nextState)),
        );
        for (let i = 0; i < persistResults.length; i++) {
          const result = persistResults[i];
          if (result.status === "rejected") {
            hadFailure = true;
            lastError = result.reason instanceof Error ? result.reason.message : String(result.reason);
            console.error(
              JSON.stringify({
                event: "ticker_state_persist_failed",
                symbol: alertedNextStates[i].symbol,
                error: lastError,
              }),
            );
          }
        }
      }
    } catch (error) {
      hadFailure = true;
      lastError = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          event: "ntfy_grouped_alert_failed",
          symbols: pendingAlerts.map((a) => a.symbol),
          error: lastError,
        }),
      );
    }
  }

  const degradedAlertSent = await recordHealthOutcome({
    kv: env.MARKET_ALERT_STATE,
    config,
    hadFailure,
    lastError,
    todayNyDate,
    nowMs,
    job: "intraday",
    fetchFn,
  });

  return {
    skippedMarketClosed: false,
    tickers: summaries,
    groupedAlertSent,
    degradedAlertSent,
  };
}
