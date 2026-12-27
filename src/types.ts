export type WorkerEnv = Env & {
  NTFY_TOPIC?: string;
  MARKET_API_KEY?: string;
  TEST_SECRET?: string;
  EXTREME_DRAWDOWN_252_PCT?: string;
};

export type Regime = "NORMAL" | "OVERSOLD_WARN" | "OVERSOLD_EXTREME";

export type SmaTrend = "ARRIBA" | "ABAJO";

export type NtfyPriority = "default" | "high" | "urgent";

export interface DailyBar {
  date: string;
  close: number;
}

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

export interface AppConfig {
  tickers: string[];
  warnDrawdownPct: number;
  warnRsiMax: number;
  extremeRsiMax: number;
  extremeDrawdown252Pct: number;
  rearmRsiMin: number;
  rearmMinBusinessDays: number;
  rearmDropPct: number;
  cooldownMinutes: number;
  staleQuoteMinutes: number;
  sanityMaxMovePct: number;
  healthFailureThreshold: number;
  ntfyBaseUrl: string;
  ntfyTopic: string | null;
  marketApiKey: string | null;
}
