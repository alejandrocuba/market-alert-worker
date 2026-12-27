export type Regime = "NORMAL" | "OVERSOLD_WARN" | "OVERSOLD_EXTREME";

export type SmaTrend = "ARRIBA" | "ABAJO";

export type SnapshotTrend = "ABOVE" | "BELOW";

export type NtfyPriority = "default" | "high" | "urgent";

export interface DailyBar {
  date: string;
  close: number;
}

export interface TickerState {
  symbol: string;
  regime: Regime;
  lastAlertTs: number | null;
  lastAlertDate: string | null;
  lastAlertPrice: number | null;
  lastEvaluatedAt: string | null;
  lastMetrics?: {
    price: number;
    dailyChangePct: number;
    drawdownPct: number;
    drawdown252Pct?: number;
    rsi14: number;
    sma200Trend?: SmaTrend | null;
  };
}

export interface AlertCandidate {
  symbol: string;
  regime: "OVERSOLD_WARN" | "OVERSOLD_EXTREME";
  priority: "high" | "urgent";
  price: number;
  dailyChangePct: number;
  drawdownPct: number;
  drawdown252Pct: number;
  rsi14: number;
  sma200Trend: SmaTrend | null;
  reason: string;
}

export interface PublicThresholds {
  warnDrawdownPct: number;
  warnRsiMax: number;
  extremeRsiMax: number;
  extremeDrawdown252Pct: number;
  rearmRsiMin: number;
  rearmMinBusinessDays: number;
  rearmDropPct: number;
}

export interface ThresholdConfig extends PublicThresholds {
  cooldownMinutes: number;
}

export interface TickerSnapshot {
  symbol: string;
  name: string;
  asOfDate: string;
  lastClose: number;
  previousClose: number | null;
  dailyChangePct: number | null;
  sma200: number | null;
  rollingHigh60: number;
  rollingHigh252: number;
  dd60Pct: number;
  dd52wPct: number;
  rsi14: number;
  regime: Regime;
  trend: SnapshotTrend | null;
  recentDates: string[];
  recentCloses: number[];
}

export interface IndicatorPoint {
  date: string;
  close: number;
  sma200: number | null;
  rsi14: number | null;
}

export interface SnapshotV1 {
  schemaVersion: 1;
  generatedAt: string;
  source: "yahoo" | "twelvedata";
  defaultThresholds: PublicThresholds;
  tickers: TickerSnapshot[];
}

export interface SimulatorConfig {
  warnDrawdownPct: number;
  warnRsiMax: number;
  extremeRsiMax: number;
  extremeDrawdown252Pct: number;
  requireBelowSma200: boolean;
}

export type SimulatorPresetId = "default" | "conservative" | "tactical" | "contrarian";

export interface SimulatorPreset {
  id: SimulatorPresetId;
  name: string;
  description: string;
  config: SimulatorConfig;
}
