import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/config";
import { evaluateTickerSignal } from "../src/stateMachine";
import { createDefaultTickerState } from "../src/storage";
import type { WorkerEnv } from "../src/types";

const baseConfig = parseConfig({} as WorkerEnv);

describe("stateMachine", () => {
  it("triggers OVERSOLD_WARN when drawdown <= -5% and RSI <= 35", () => {
    const result = evaluateTickerSignal({
      symbol: "VOO",
      price: 475,
      dailyChangePct: -1.8,
      drawdownPct: -5.4,
      drawdown252Pct: -7.1,
      rsi14: 33.1,
      sma200Trend: "ARRIBA",
      nowMs: Date.parse("2026-01-12T15:00:00Z"),
      todayNyDate: "2026-01-12",
      currentState: createDefaultTickerState("VOO"),
      config: baseConfig,
    });

    expect(result.alert).not.toBeNull();
    expect(result.alert?.regime).toBe("OVERSOLD_WARN");
    expect(result.alert?.priority).toBe("high");
    expect(result.nextState.regime).toBe("OVERSOLD_WARN");
  });

  it("escalates from OVERSOLD_WARN to OVERSOLD_EXTREME after cooldown", () => {
    const firstTs = Date.parse("2026-01-12T15:00:00Z");
    const warnState = {
      ...createDefaultTickerState("VOO"),
      regime: "OVERSOLD_WARN" as const,
      lastAlertTs: firstTs,
      lastAlertDate: "2026-01-12",
      lastAlertPrice: 475,
    };

    // Within 30-min cooldown -> suppressed
    const blocked = evaluateTickerSignal({
      symbol: "VOO",
      price: 465,
      dailyChangePct: -2.1,
      drawdownPct: -7.0,
      drawdown252Pct: -8.0,
      rsi14: 28.5,
      sma200Trend: "ABAJO",
      nowMs: firstTs + 15 * 60_000,
      todayNyDate: "2026-01-12",
      currentState: warnState,
      config: baseConfig,
    });
    expect(blocked.alert).toBeNull();

    // After 30-min cooldown -> escalates to urgent
    const escalated = evaluateTickerSignal({
      symbol: "VOO",
      price: 465,
      dailyChangePct: -2.1,
      drawdownPct: -7.0,
      drawdown252Pct: -8.0,
      rsi14: 28.5,
      sma200Trend: "ABAJO",
      nowMs: firstTs + 31 * 60_000,
      todayNyDate: "2026-01-12",
      currentState: warnState,
      config: baseConfig,
    });
    expect(escalated.alert).not.toBeNull();
    expect(escalated.alert?.regime).toBe("OVERSOLD_EXTREME");
    expect(escalated.alert?.priority).toBe("urgent");
  });

  it("rearms to NORMAL when RSI >= 45", () => {
    const warnState = {
      ...createDefaultTickerState("VEU"),
      regime: "OVERSOLD_WARN" as const,
      lastAlertTs: Date.parse("2026-01-12T15:00:00Z"),
      lastAlertDate: "2026-01-12",
      lastAlertPrice: 60,
    };

    const recovered = evaluateTickerSignal({
      symbol: "VEU",
      price: 62,
      dailyChangePct: 1.2,
      drawdownPct: -2.0,
      drawdown252Pct: -4.0,
      rsi14: 46.0,
      sma200Trend: "ARRIBA",
      nowMs: Date.parse("2026-01-13T15:00:00Z"),
      todayNyDate: "2026-01-13",
      currentState: warnState,
      config: baseConfig,
    });

    expect(recovered.alert).toBeNull();
    expect(recovered.nextState.regime).toBe("NORMAL");
  });

  it("supports hybrid rearm after >= 10 business days and >= 2% deeper drop", () => {
    const warnState = {
      ...createDefaultTickerState("VOO"),
      regime: "OVERSOLD_WARN" as const,
      lastAlertTs: Date.parse("2026-01-05T15:00:00Z"),
      lastAlertDate: "2026-01-05",
      lastAlertPrice: 500,
    };

    // 10 business days later (2026-01-19), but only 1% lower -> no alert
    const shallow = evaluateTickerSignal({
      symbol: "VOO",
      price: 495,
      dailyChangePct: -1.0,
      drawdownPct: -6.0,
      drawdown252Pct: -6.0,
      rsi14: 34.0,
      sma200Trend: "ABAJO",
      nowMs: Date.parse("2026-01-19T15:00:00Z"),
      todayNyDate: "2026-01-19",
      currentState: warnState,
      config: baseConfig,
    });
    expect(shallow.alert).toBeNull();

    // 10 business days later and >= 2% lower (490 <= 500 * 0.98) -> triggers
    const deeper = evaluateTickerSignal({
      symbol: "VOO",
      price: 489,
      dailyChangePct: -2.2,
      drawdownPct: -7.0,
      drawdown252Pct: -7.0,
      rsi14: 34.0,
      sma200Trend: "ABAJO",
      nowMs: Date.parse("2026-01-19T15:00:00Z"),
      todayNyDate: "2026-01-19",
      currentState: warnState,
      config: baseConfig,
    });
    expect(deeper.alert).not.toBeNull();
    expect(deeper.alert?.reason).toBe("hybrid_rearm_deeper_drop");
  });

  it("triggers OVERSOLD_EXTREME on gradual 52-week drawdown <= -10% even when RSI > 30", () => {
    const result = evaluateTickerSignal({
      symbol: "VEU",
      price: 72,
      dailyChangePct: -0.9,
      drawdownPct: -6.2,
      drawdown252Pct: -10.5,
      rsi14: 41.0,
      sma200Trend: "ABAJO",
      nowMs: Date.parse("2026-01-12T15:00:00Z"),
      todayNyDate: "2026-01-12",
      currentState: createDefaultTickerState("VEU"),
      config: baseConfig,
    });

    expect(result.alert).not.toBeNull();
    expect(result.alert?.regime).toBe("OVERSOLD_EXTREME");
    expect(result.alert?.priority).toBe("urgent");
    expect(result.alert?.drawdown252Pct).toBe(-10.5);
    expect(result.alert?.sma200Trend).toBe("ABAJO");
  });
});
