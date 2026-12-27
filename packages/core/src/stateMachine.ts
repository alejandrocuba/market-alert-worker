import {
  computeDrawdownPct,
  computeRollingHigh,
  computeSma,
  computeWilderRsi,
} from "./indicators";
import { countBusinessDaysBetween } from "./time";
import type {
  AlertCandidate,
  Regime,
  SimulatorConfig,
  SmaTrend,
  SnapshotTrend,
  ThresholdConfig,
  TickerSnapshot,
  TickerState,
} from "./types";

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
  config: ThresholdConfig;
}

export interface EvaluateSignalResult {
  nextState: TickerState;
  alert: AlertCandidate | null;
}

export interface ThresholdClassification {
  regime: Regime;
  priority: "none" | "high" | "urgent";
  triggeredRules: string[];
}

export interface SimulatedScenario {
  symbol: string;
  simulatedPrice: number;
  priceShockPct: number;
  rsi14: number;
  dd60Pct: number;
  dd52wPct: number;
  sma200: number | null;
  trend: SnapshotTrend | null;
  regime: Regime;
  priority: "none" | "high" | "urgent";
  triggeredRules: string[];
}

/**
 * Classifies a ticker's stateless threshold regime and lists which rules triggered.
 */
export function classifyThresholdRegime(
  metrics: {
    drawdownPct: number;
    drawdown252Pct: number;
    rsi14: number;
    sma200Trend?: SnapshotTrend | null;
  },
  config: Pick<
    SimulatorConfig,
    "warnDrawdownPct" | "warnRsiMax" | "extremeRsiMax" | "extremeDrawdown252Pct"
  > & { requireBelowSma200?: boolean },
): ThresholdClassification {
  const triggeredRules: string[] = [];

  if (config.requireBelowSma200 && metrics.sma200Trend === "ABOVE") {
    return {
      regime: "NORMAL",
      priority: "none",
      triggeredRules: ["Blocked by SMA200 trend filter (price is above SMA200)"],
    };
  }

  const extremeRsiHit = metrics.rsi14 <= config.extremeRsiMax;
  const extremeDdHit = metrics.drawdown252Pct <= config.extremeDrawdown252Pct;

  if (extremeRsiHit) {
    triggeredRules.push(`RSI(14) <= ${config.extremeRsiMax}`);
  }
  if (extremeDdHit) {
    triggeredRules.push(`DD52w <= ${config.extremeDrawdown252Pct}%`);
  }

  if (extremeRsiHit || extremeDdHit) {
    return {
      regime: "OVERSOLD_EXTREME",
      priority: "urgent",
      triggeredRules,
    };
  }

  const warnDdHit = metrics.drawdownPct <= config.warnDrawdownPct;
  const warnRsiHit = metrics.rsi14 <= config.warnRsiMax;

  if (warnDdHit && warnRsiHit) {
    triggeredRules.push(
      `DD60 <= ${config.warnDrawdownPct}% AND RSI(14) <= ${config.warnRsiMax}`,
    );
    return {
      regime: "OVERSOLD_WARN",
      priority: "high",
      triggeredRules,
    };
  }

  return {
    regime: "NORMAL",
    priority: "none",
    triggeredRules: [],
  };
}

/**
 * Evaluates a what-if price shock and custom thresholds against a ticker's snapshot closes.
 */
export function simulateTickerScenario(
  ticker: TickerSnapshot,
  config: SimulatorConfig,
  priceShockPct = 0,
): SimulatedScenario {
  const simulatedPrice = Math.max(0.01, ticker.lastClose * (1 + priceShockPct / 100));
  const series =
    ticker.recentCloses.length > 0
      ? [...ticker.recentCloses.slice(0, -1), simulatedPrice]
      : [simulatedPrice];

  const rsi14 =
    series.length >= 15 ? computeWilderRsi(series, 14) : ticker.rsi14;
  const rollingHigh60 = Math.max(
    ticker.rollingHigh60,
    series.length > 0 ? computeRollingHigh(series, 60) : simulatedPrice,
  );
  const rollingHigh252 = Math.max(
    ticker.rollingHigh252,
    series.length > 0 ? computeRollingHigh(series, 252) : simulatedPrice,
  );
  const dd60Pct = computeDrawdownPct(simulatedPrice, rollingHigh60);
  const dd52wPct = computeDrawdownPct(simulatedPrice, rollingHigh252);
  const sma200 = series.length >= 200 ? computeSma(series, 200) : ticker.sma200;
  const trend: SnapshotTrend | null =
    sma200 !== null ? (simulatedPrice >= sma200 ? "ABOVE" : "BELOW") : ticker.trend;

  const classification = classifyThresholdRegime(
    {
      drawdownPct: dd60Pct,
      drawdown252Pct: dd52wPct,
      rsi14,
      sma200Trend: trend,
    },
    config,
  );

  return {
    symbol: ticker.symbol,
    simulatedPrice: Number(simulatedPrice.toFixed(2)),
    priceShockPct,
    rsi14: Number(rsi14.toFixed(2)),
    dd60Pct: Number(dd60Pct.toFixed(2)),
    dd52wPct: Number(dd52wPct.toFixed(2)),
    sma200: sma200 !== null ? Number(sma200.toFixed(2)) : null,
    trend,
    regime: classification.regime,
    priority: classification.priority,
    triggeredRules: classification.triggeredRules,
  };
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
