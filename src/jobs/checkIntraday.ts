import { parseConfig } from "../config";
import {
  computeDailyChangePct,
  computeDrawdownPct,
  computeWilderRsi,
  isPriceAnomalous,
} from "../indicators";
import { formatGroupedMarketAlert, sendNtfyNotification } from "../ntfy";
import { CompositeMarketDataProvider, type MarketDataProvider } from "../providers/marketData";
import { evaluateTickerSignal } from "../stateMachine";
import {
  getBaseline,
  getHealthState,
  getTickerState,
  putHealthState,
  putTickerState,
} from "../storage";
import { getNewYorkParts, isUsMarketOpenWindow } from "../time";
import type { AlertCandidate, WorkerEnv } from "../types";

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
  dailyChangePct?: number;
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
  let hadProviderFailure = false;
  let lastError: string | null = null;

  for (const symbol of config.tickers) {
    try {
      const baseline = await getBaseline(env.MARKET_ALERT_STATE, symbol);
      if (!baseline) {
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
        summaries.push({ symbol, status: "anomaly_aborted", price: quote.price });
        continue;
      }

      // Append live intraday price in memory without mutating KV baseline.
      const seriesWithLivePrice = [...baseline.closes, quote.price];
      const rsi14 = computeWilderRsi(seriesWithLivePrice, 14);
      const drawdownPct = computeDrawdownPct(quote.price, baseline.rollingHigh60);
      const dailyChangePct = computeDailyChangePct(quote.price, baseline.lastClose);

      const currentState = await getTickerState(env.MARKET_ALERT_STATE, symbol);
      const evaluation = evaluateTickerSignal({
        symbol,
        price: quote.price,
        dailyChangePct,
        drawdownPct,
        rsi14,
        nowMs,
        todayNyDate,
        currentState,
        config,
      });

      await putTickerState(env.MARKET_ALERT_STATE, evaluation.nextState);

      if (evaluation.alert) {
        pendingAlerts.push(evaluation.alert);
      }

      console.log(
        JSON.stringify({
          event: "ticker_evaluated",
          symbol,
          provider: quote.provider,
          price: quote.price,
          rsi14: Number(rsi14.toFixed(2)),
          drawdownPct: Number(drawdownPct.toFixed(2)),
          dailyChangePct: Number(dailyChangePct.toFixed(2)),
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
        dailyChangePct: Number(dailyChangePct.toFixed(2)),
      });
    } catch (error) {
      hadProviderFailure = true;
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
    groupedAlertSent = await sendNtfyNotification(config, groupedPayload, fetchFn);
  }

  let degradedAlertSent = false;
  const health = await getHealthState(env.MARKET_ALERT_STATE);
  if (hadProviderFailure) {
    const nextFailures = health.consecutiveFailures + 1;
    let lastDegradedAlertDate = health.lastDegradedAlertDate;

    if (nextFailures >= config.healthFailureThreshold && lastDegradedAlertDate !== todayNyDate) {
      const label = config.tickers.join("/");
      degradedAlertSent = await sendNtfyNotification(
        config,
        {
          title: `Monitor ${label} degradado: revisar API/logs`,
          body: `Fallos consecutivos: ${nextFailures}. Último error: ${lastError ?? "desconocido"}`,
          priority: "high",
          tags: "wrench,warning",
        },
        fetchFn,
      );
      if (degradedAlertSent || !config.ntfyTopic) {
        lastDegradedAlertDate = todayNyDate;
      }
    }

    await putHealthState(env.MARKET_ALERT_STATE, {
      consecutiveFailures: nextFailures,
      lastFailureAt: new Date(nowMs).toISOString(),
      lastError,
      lastDegradedAlertDate,
    });
  } else if (health.consecutiveFailures > 0) {
    await putHealthState(env.MARKET_ALERT_STATE, {
      ...health,
      consecutiveFailures: 0,
      lastError: null,
    });
  }

  return {
    skippedMarketClosed: false,
    tickers: summaries,
    groupedAlertSent,
    degradedAlertSent,
  };
}
