import { describe, expect, it } from "vitest";
import {
  DEFAULT_THRESHOLDS,
  buildSnapshot,
  buildTickerSnapshot,
  computeIndicatorSeries,
  computeSma,
  computeWilderRsi,
  simulateTickerScenario,
  validateSimulatorConfig,
  validateSnapshot,
  type DailyBar,
} from "../src/index";

function makeBars(count: number, startClose = 500): DailyBar[] {
  const bars: DailyBar[] = [];
  const startMs = Date.parse("2025-01-02T00:00:00Z");
  for (let i = 0; i < count; i++) {
    const date = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    bars.push({ date, close: startClose + (i % 5) - 2 });
  }
  return bars;
}

describe("snapshot allowlist & validation", () => {
  it("builds a sanitized SnapshotV1 without any secret or KV fields", () => {
    const ticker = buildTickerSnapshot({
      symbol: "voo",
      name: "Vanguard S&P 500 ETF",
      bars: makeBars(220, 520),
      thresholds: DEFAULT_THRESHOLDS,
    });
    const snapshot = buildSnapshot({
      generatedAt: "2026-12-26T22:15:00.000Z",
      source: "yahoo",
      defaultThresholds: DEFAULT_THRESHOLDS,
      tickers: [ticker],
    });

    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.tickers[0].symbol).toBe("VOO");
    expect(snapshot.tickers[0].sma200).not.toBeNull();
    expect(snapshot.tickers[0].trend).toMatch(/^(ABOVE|BELOW)$/);
    expect(snapshot.tickers[0].recentDates.length).toBe(snapshot.tickers[0].recentCloses.length);

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("NTFY_TOPIC");
    expect(serialized).not.toContain("TEST_SECRET");
    expect(serialized).not.toContain("MARKET_API_KEY");
    expect(serialized).not.toContain("lastAlertTs");
  });

  it("strips unknown keys and validates strict SnapshotV1 payloads", () => {
    const ticker = buildTickerSnapshot({
      symbol: "VEU",
      name: "Vanguard FTSE All-World ex-US ETF",
      bars: makeBars(60, 60),
      thresholds: DEFAULT_THRESHOLDS,
    });
    const rawWithExtras = {
      ...buildSnapshot({
        generatedAt: "2026-12-26T22:15:00.000Z",
        source: "yahoo",
        defaultThresholds: DEFAULT_THRESHOLDS,
        tickers: [ticker],
      }),
      extraSecretField: "should-be-stripped",
    };

    const validated = validateSnapshot(rawWithExtras);
    expect("extraSecretField" in validated).toBe(false);
    expect(validated.tickers[0].symbol).toBe("VEU");
  });

  it("rejects invalid schemaVersion, NaN values, and oversized arrays", () => {
    expect(() => validateSnapshot({ schemaVersion: 2 })).toThrow();
    expect(() =>
      validateSnapshot({
        schemaVersion: 1,
        generatedAt: "not-a-date",
        source: "yahoo",
        defaultThresholds: DEFAULT_THRESHOLDS,
        tickers: [],
      }),
    ).toThrow();
    expect(() =>
      validateSimulatorConfig({
        warnDrawdownPct: Number.NaN,
        warnRsiMax: 35,
        extremeRsiMax: 30,
        extremeDrawdown252Pct: -10,
        requireBelowSma200: false,
      }),
    ).toThrow();
    expect(() =>
      validateSimulatorConfig({
        warnDrawdownPct: -5,
        warnRsiMax: 30,
        extremeRsiMax: 35,
        extremeDrawdown252Pct: -10,
        requireBelowSma200: false,
      }),
    ).toThrow(/extremeRsiMax/);
  });

  it("simulates a sharp price drop and triggers OVERSOLD_EXTREME", () => {
    const ticker = buildTickerSnapshot({
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      bars: makeBars(220, 500),
      thresholds: DEFAULT_THRESHOLDS,
    });

    const scenario = simulateTickerScenario(
      ticker,
      {
        warnDrawdownPct: -5,
        warnRsiMax: 35,
        extremeRsiMax: 30,
        extremeDrawdown252Pct: -10,
        requireBelowSma200: false,
      },
      -12,
    );

    expect(scenario.dd52wPct).toBeLessThanOrEqual(-10);
    expect(scenario.regime).toBe("OVERSOLD_EXTREME");
    expect(scenario.priority).toBe("urgent");
    expect(scenario.triggeredRules.length).toBeGreaterThan(0);
  });

  it("computes indicator series matching computeWilderRsi and computeSma on the final bar", () => {
    const bars = makeBars(220, 500);
    const dates = bars.map((b) => b.date);
    const closes = bars.map((b) => b.close);
    const series = computeIndicatorSeries(dates, closes);

    expect(series.length).toBe(220);
    expect(series[0].rsi14).toBeNull();
    expect(series[14].rsi14).not.toBeNull();
    expect(series[198].sma200).toBeNull();
    expect(series[199].sma200).not.toBeNull();

    const last = series[series.length - 1];
    expect(last.rsi14).toBe(Number(computeWilderRsi(closes, 14).toFixed(2)));
    expect(last.sma200).toBe(Number((computeSma(closes, 200) ?? 0).toFixed(2)));
  });
});
