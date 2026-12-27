import { countBusinessDaysBetween } from "./time";
import type { AlertCandidate, AppConfig, Regime, SmaTrend, TickerState } from "./types";

export interface EvaluateSignalInput {
  symbol: string;
  price: number;
  dailyChangePct: number;
  drawdownPct: number;
  drawdown252Pct: number;
  rsi14: number;
  sma200Trend: SmaTrend | null;
  nowMs: number;
  todayNyDate: string;
  currentState: TickerState;
  config: AppConfig;
}

export interface EvaluateSignalResult {
  nextState: TickerState;
  alert: AlertCandidate | null;
}

/**
 * Evaluates alert rules, cooldown, and hybrid rearming for a single ticker.
 */
export function evaluateTickerSignal(input: EvaluateSignalInput): EvaluateSignalResult {
  const {
    symbol,
    price,
    dailyChangePct,
    drawdownPct,
    drawdown252Pct,
    rsi14,
    sma200Trend,
    nowMs,
    todayNyDate,
    currentState,
    config,
  } = input;

  const evaluatedAt = new Date(nowMs).toISOString();
  const lastMetrics = {
    price,
    dailyChangePct: Number(dailyChangePct.toFixed(2)),
    drawdownPct: Number(drawdownPct.toFixed(2)),
    drawdown252Pct: Number(drawdown252Pct.toFixed(2)),
    rsi14: Number(rsi14.toFixed(2)),
    sma200Trend,
  };

  // Step 1: Rearm to NORMAL if RSI recovers above rearmRsiMin (default 45).
  let effectiveRegime: Regime = currentState.regime;
  if (effectiveRegime !== "NORMAL" && rsi14 >= config.rearmRsiMin) {
    effectiveRegime = "NORMAL";
  }

  // Step 2: Determine if current metrics breach WARN or EXTREME thresholds.
  let targetRegime: "OVERSOLD_WARN" | "OVERSOLD_EXTREME" | null = null;
  if (rsi14 <= config.extremeRsiMax || drawdown252Pct <= config.extremeDrawdown252Pct) {
    targetRegime = "OVERSOLD_EXTREME";
  } else if (drawdownPct <= config.warnDrawdownPct && rsi14 <= config.warnRsiMax) {
    targetRegime = "OVERSOLD_WARN";
  }

  if (targetRegime === null) {
    return {
      nextState: {
        ...currentState,
        symbol,
        regime: effectiveRegime,
        lastEvaluatedAt: evaluatedAt,
        lastMetrics,
      },
      alert: null,
    };
  }

  // Step 3: Enforce cooldown (default 30 min) since lastAlertTs.
  const cooldownMs = config.cooldownMinutes * 60_000;
  if (currentState.lastAlertTs !== null && nowMs - currentState.lastAlertTs < cooldownMs) {
    return {
      nextState: {
        ...currentState,
        symbol,
        regime: effectiveRegime,
        lastEvaluatedAt: evaluatedAt,
        lastMetrics,
      },
      alert: null,
    };
  }

  // Step 4: Check if transition or hybrid rearm allows sending a new alert.
  let reason: string | null = null;
  if (effectiveRegime === "NORMAL") {
    reason = "entered_oversold";
  } else if (effectiveRegime === "OVERSOLD_WARN" && targetRegime === "OVERSOLD_EXTREME") {
    reason = "escalated_to_extreme";
  } else if (currentState.lastAlertDate !== null && currentState.lastAlertPrice !== null) {
    const businessDays = countBusinessDaysBetween(currentState.lastAlertDate, todayNyDate);
    const requiredMaxPrice = currentState.lastAlertPrice * (1 - config.rearmDropPct / 100);
    if (businessDays >= config.rearmMinBusinessDays && price <= requiredMaxPrice) {
      reason = "hybrid_rearm_deeper_drop";
    }
  }

  if (reason === null) {
    return {
      nextState: {
        ...currentState,
        symbol,
        regime: effectiveRegime,
        lastEvaluatedAt: evaluatedAt,
        lastMetrics,
      },
      alert: null,
    };
  }

  const priority = targetRegime === "OVERSOLD_EXTREME" ? "urgent" : "high";
  return {
    nextState: {
      symbol,
      regime: targetRegime,
      lastAlertTs: nowMs,
      lastAlertDate: todayNyDate,
      lastAlertPrice: price,
      lastEvaluatedAt: evaluatedAt,
      lastMetrics,
    },
    alert: {
      symbol,
      regime: targetRegime,
      priority,
      price,
      dailyChangePct,
      drawdownPct,
      drawdown252Pct,
      rsi14,
      sma200Trend,
      reason,
    },
  };
}
