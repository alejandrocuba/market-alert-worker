import {
  computeDailyChangePct,
  computeDrawdownPct,
  computeRollingHigh,
  computeSma,
  computeWilderRsi,
} from "./indicators";
import { classifyThresholdRegime } from "./stateMachine";
import type {
  DailyBar,
  PublicThresholds,
  Regime,
  SimulatorConfig,
  SnapshotTrend,
  SnapshotV1,
  TickerSnapshot,
} from "./types";

const SYMBOL_REGEX = /^[A-Z0-9.-]{1,10}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid number for ${label}`);
  }
  return value;
}

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Invalid string for ${label}`);
  }
  return value.trim();
}

function assertRegime(value: unknown, label: string): Regime {
  if (value === "NORMAL" || value === "OVERSOLD_WARN" || value === "OVERSOLD_EXTREME") {
    return value;
  }
  throw new Error(`Invalid regime for ${label}`);
}

function assertTrend(value: unknown, label: string): SnapshotTrend | null {
  if (value === null) return null;
  if (value === "ABOVE" || value === "BELOW") return value;
  throw new Error(`Invalid trend for ${label}`);
}

/**
 * Computes a sanitized public TickerSnapshot from consolidated daily bars.
 */
export function buildTickerSnapshot(input: {
  symbol: string;
  name: string;
  bars: readonly DailyBar[];
  thresholds: PublicThresholds;
}): TickerSnapshot {
  const { symbol, name, bars, thresholds } = input;
  if (bars.length < 15) {
    throw new Error(`Need at least 15 daily bars for ${symbol}, got ${bars.length}`);
  }

  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const closes = sorted.map((bar) => bar.close);
  const latestBar = sorted[sorted.length - 1];
  const prevBar = sorted.length >= 2 ? sorted[sorted.length - 2] : null;

  const lastClose = roundTo(latestBar.close, 2);
  const previousClose = prevBar ? roundTo(prevBar.close, 2) : null;
  const dailyChangePct = prevBar
    ? roundTo(computeDailyChangePct(latestBar.close, prevBar.close), 2)
    : null;

  const rollingHigh60 = roundTo(computeRollingHigh(closes, 60), 2);
  const rollingHigh252 = roundTo(computeRollingHigh(closes, 252), 2);
  const sma200Raw = computeSma(closes, 200);
  const sma200 = sma200Raw !== null ? roundTo(sma200Raw, 2) : null;
  const dd60Pct = roundTo(computeDrawdownPct(latestBar.close, rollingHigh60), 2);
  const dd52wPct = roundTo(computeDrawdownPct(latestBar.close, rollingHigh252), 2);
  const rsi14 = roundTo(computeWilderRsi(closes, 14), 2);
  const trend: SnapshotTrend | null =
    sma200 !== null ? (latestBar.close >= sma200 ? "ABOVE" : "BELOW") : null;

  const classification = classifyThresholdRegime(
    {
      drawdownPct: dd60Pct,
      drawdown252Pct: dd52wPct,
      rsi14,
      sma200Trend: trend,
    },
    thresholds,
  );

  return {
    symbol: symbol.trim().toUpperCase(),
    name: name.trim(),
    asOfDate: latestBar.date,
    lastClose,
    previousClose,
    dailyChangePct,
    sma200,
    rollingHigh60,
    rollingHigh252,
    dd60Pct,
    dd52wPct,
    rsi14,
    regime: classification.regime,
    trend,
    recentDates: sorted.slice(-1500).map((bar) => bar.date),
    recentCloses: closes.slice(-1500).map((close) => roundTo(close, 4)),
  };
}

/**
 * Constructs a strictly allowlisted public SnapshotV1 payload (never spreads unknown properties).
 */
export function buildSnapshot(input: {
  generatedAt: string;
  source: "yahoo" | "twelvedata";
  defaultThresholds: PublicThresholds;
  tickers: readonly TickerSnapshot[];
}): SnapshotV1 {
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    source: input.source,
    defaultThresholds: {
      warnDrawdownPct: input.defaultThresholds.warnDrawdownPct,
      warnRsiMax: input.defaultThresholds.warnRsiMax,
      extremeRsiMax: input.defaultThresholds.extremeRsiMax,
      extremeDrawdown252Pct: input.defaultThresholds.extremeDrawdown252Pct,
      rearmRsiMin: input.defaultThresholds.rearmRsiMin,
      rearmMinBusinessDays: input.defaultThresholds.rearmMinBusinessDays,
      rearmDropPct: input.defaultThresholds.rearmDropPct,
    },
    tickers: input.tickers.map((ticker) => ({
      symbol: ticker.symbol,
      name: ticker.name,
      asOfDate: ticker.asOfDate,
      lastClose: ticker.lastClose,
      previousClose: ticker.previousClose,
      dailyChangePct: ticker.dailyChangePct,
      sma200: ticker.sma200,
      rollingHigh60: ticker.rollingHigh60,
      rollingHigh252: ticker.rollingHigh252,
      dd60Pct: ticker.dd60Pct,
      dd52wPct: ticker.dd52wPct,
      rsi14: ticker.rsi14,
      regime: ticker.regime,
      trend: ticker.trend,
      recentDates: [...ticker.recentDates],
      recentCloses: [...ticker.recentCloses],
    })),
  };
}

/**
 * Validates and sanitizes an untrusted SnapshotV1 JSON payload, stripping any unknown keys.
 */
export function validateSnapshot(raw: unknown): SnapshotV1 {
  if (!isPlainRecord(raw)) {
    throw new Error("Snapshot must be a JSON object");
  }
  if (raw.schemaVersion !== 1) {
    throw new Error(`Unsupported snapshot schemaVersion: ${String(raw.schemaVersion)}`);
  }

  const generatedAt = assertNonEmptyString(raw.generatedAt, "generatedAt");
  if (!Number.isFinite(Date.parse(generatedAt))) {
    throw new Error("Invalid generatedAt timestamp");
  }

  if (raw.source !== "yahoo" && raw.source !== "twelvedata") {
    throw new Error("Invalid snapshot source");
  }

  if (!isPlainRecord(raw.defaultThresholds)) {
    throw new Error("Missing defaultThresholds");
  }
  const dt = raw.defaultThresholds;
  const defaultThresholds: PublicThresholds = {
    warnDrawdownPct: assertFiniteNumber(dt.warnDrawdownPct, "defaultThresholds.warnDrawdownPct"),
    warnRsiMax: assertFiniteNumber(dt.warnRsiMax, "defaultThresholds.warnRsiMax"),
    extremeRsiMax: assertFiniteNumber(dt.extremeRsiMax, "defaultThresholds.extremeRsiMax"),
    extremeDrawdown252Pct: assertFiniteNumber(
      dt.extremeDrawdown252Pct,
      "defaultThresholds.extremeDrawdown252Pct",
    ),
    rearmRsiMin: assertFiniteNumber(dt.rearmRsiMin, "defaultThresholds.rearmRsiMin"),
    rearmMinBusinessDays: assertFiniteNumber(
      dt.rearmMinBusinessDays,
      "defaultThresholds.rearmMinBusinessDays",
    ),
    rearmDropPct: assertFiniteNumber(dt.rearmDropPct, "defaultThresholds.rearmDropPct"),
  };

  if (!Array.isArray(raw.tickers) || raw.tickers.length === 0 || raw.tickers.length > 20) {
    throw new Error("Snapshot tickers must be a non-empty array");
  }

  const tickers: TickerSnapshot[] = raw.tickers.map((item, idx) => {
    if (!isPlainRecord(item)) {
      throw new Error(`Ticker[${idx}] must be an object`);
    }
    const symbol = assertNonEmptyString(item.symbol, `tickers[${idx}].symbol`).toUpperCase();
    if (!SYMBOL_REGEX.test(symbol)) {
      throw new Error(`Invalid ticker symbol: ${symbol}`);
    }
    const asOfDate = assertNonEmptyString(item.asOfDate, `tickers[${idx}].asOfDate`);
    if (!DATE_REGEX.test(asOfDate)) {
      throw new Error(`Invalid asOfDate for ${symbol}`);
    }
    if (
      !Array.isArray(item.recentCloses) ||
      item.recentCloses.length < 15 ||
      item.recentCloses.length > 1600
    ) {
      throw new Error(`Invalid recentCloses length for ${symbol}`);
    }
    const recentCloses = item.recentCloses.map((value, cIdx) => {
      const close = assertFiniteNumber(value, `${symbol}.recentCloses[${cIdx}]`);
      if (close <= 0) {
        throw new Error(`Non-positive close in ${symbol}.recentCloses[${cIdx}]`);
      }
      return close;
    });

    if (!Array.isArray(item.recentDates) || item.recentDates.length !== recentCloses.length) {
      throw new Error(`Invalid recentDates length for ${symbol}`);
    }
    const recentDates = item.recentDates.map((value, dIdx) => {
      const date = assertNonEmptyString(value, `${symbol}.recentDates[${dIdx}]`);
      if (!DATE_REGEX.test(date)) {
        throw new Error(`Invalid date in ${symbol}.recentDates[${dIdx}]`);
      }
      return date;
    });

    const previousClose =
      item.previousClose === null
        ? null
        : assertFiniteNumber(item.previousClose, `${symbol}.previousClose`);
    const dailyChangePct =
      item.dailyChangePct === null
        ? null
        : assertFiniteNumber(item.dailyChangePct, `${symbol}.dailyChangePct`);
    const sma200 =
      item.sma200 === null ? null : assertFiniteNumber(item.sma200, `${symbol}.sma200`);

    return {
      symbol,
      name: assertNonEmptyString(item.name, `${symbol}.name`),
      asOfDate,
      lastClose: assertFiniteNumber(item.lastClose, `${symbol}.lastClose`),
      previousClose,
      dailyChangePct,
      sma200,
      rollingHigh60: assertFiniteNumber(item.rollingHigh60, `${symbol}.rollingHigh60`),
      rollingHigh252: assertFiniteNumber(item.rollingHigh252, `${symbol}.rollingHigh252`),
      dd60Pct: assertFiniteNumber(item.dd60Pct, `${symbol}.dd60Pct`),
      dd52wPct: assertFiniteNumber(item.dd52wPct, `${symbol}.dd52wPct`),
      rsi14: assertFiniteNumber(item.rsi14, `${symbol}.rsi14`),
      regime: assertRegime(item.regime, `${symbol}.regime`),
      trend: assertTrend(item.trend, `${symbol}.trend`),
      recentDates,
      recentCloses,
    };
  });

  return buildSnapshot({
    generatedAt,
    source: raw.source,
    defaultThresholds,
    tickers,
  });
}

/**
 * Validates user-imported simulator JSON configuration, clamping/rejecting out-of-range values
 * and stripping unknown keys.
 */
export function validateSimulatorConfig(raw: unknown): SimulatorConfig {
  if (!isPlainRecord(raw)) {
    throw new Error("Configuration must be a JSON object");
  }

  const warnDrawdownPct = assertFiniteNumber(raw.warnDrawdownPct, "warnDrawdownPct");
  const warnRsiMax = assertFiniteNumber(raw.warnRsiMax, "warnRsiMax");
  const extremeRsiMax = assertFiniteNumber(raw.extremeRsiMax, "extremeRsiMax");
  const extremeDrawdown252Pct = assertFiniteNumber(
    raw.extremeDrawdown252Pct,
    "extremeDrawdown252Pct",
  );

  if (warnDrawdownPct < -80 || warnDrawdownPct > 0) {
    throw new Error("warnDrawdownPct must be between -80 and 0");
  }
  if (extremeDrawdown252Pct < -80 || extremeDrawdown252Pct > 0) {
    throw new Error("extremeDrawdown252Pct must be between -80 and 0");
  }
  if (warnRsiMax < 5 || warnRsiMax > 80) {
    throw new Error("warnRsiMax must be between 5 and 80");
  }
  if (extremeRsiMax < 5 || extremeRsiMax > 80) {
    throw new Error("extremeRsiMax must be between 5 and 80");
  }
  if (extremeRsiMax > warnRsiMax) {
    throw new Error("extremeRsiMax must be less than or equal to warnRsiMax");
  }
  if (typeof raw.requireBelowSma200 !== "boolean") {
    throw new Error("requireBelowSma200 must be a boolean");
  }

  return {
    warnDrawdownPct,
    warnRsiMax,
    extremeRsiMax,
    extremeDrawdown252Pct,
    requireBelowSma200: raw.requireBelowSma200,
  };
}
