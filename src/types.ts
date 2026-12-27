import type { ThresholdConfig } from "@market-alerts/core";

export type {
  AlertCandidate,
  DailyBar,
  NtfyPriority,
  PublicThresholds,
  Regime,
  SimulatorConfig,
  SimulatorPreset,
  SimulatorPresetId,
  SmaTrend,
  SnapshotTrend,
  SnapshotV1,
  ThresholdConfig,
  TickerSnapshot,
  TickerState,
} from "@market-alerts/core";

export type WorkerEnv = Env & {
  NTFY_TOPIC?: string;
  MARKET_API_KEY?: string;
  TEST_SECRET?: string;
  EXTREME_DRAWDOWN_252_PCT?: string;
};

export interface TickerBaseline {
  symbol: string;
  lastBarDate: string;
  lastClose: number;
  rollingHigh60: number;
  rollingHigh252?: number;
  sma200?: number | null;
  closes: number[];
  updatedAt: string;
}

export interface HealthState {
  consecutiveFailures: number;
  lastFailureAt: string | null;
  lastError: string | null;
  lastDegradedAlertDate: string | null;
}

export interface IntradayQuote {
  symbol: string;
  price: number;
  quoteTimeMs: number;
  provider: "twelvedata" | "yahoo";
}

export interface AppConfig extends ThresholdConfig {
  tickers: string[];
  staleQuoteMinutes: number;
  sanityMaxMovePct: number;
  healthFailureThreshold: number;
  ntfyBaseUrl: string;
  ntfyTopic: string | null;
  marketApiKey: string | null;
}
