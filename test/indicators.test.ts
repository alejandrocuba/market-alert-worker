import { describe, expect, it } from "vitest";
import {
  computeDailyChangePct,
  computeDrawdownPct,
  computeRollingHigh,
  computeSma,
  computeWilderRsi,
  isPriceAnomalous,
} from "../src/indicators";

describe("indicators", () => {
  it("computes rolling high over the last 60 closes", () => {
    const closes = Array.from({ length: 80 }, (_, idx) => (idx < 20 ? 999 : 100 + idx));
    expect(computeRollingHigh(closes, 60)).toBe(179);
  });

  it("computes SMA(200) and returns null when insufficient history exists", () => {
    const shortSeries = Array.from({ length: 199 }, () => 100);
    expect(computeSma(shortSeries, 200)).toBeNull();

    const longSeries = Array.from({ length: 260 }, (_, idx) => (idx < 60 ? 999 : 100));
    expect(computeSma(longSeries, 200)).toBe(100);
  });

  it("computes Wilder RSI(14) accurately for flat, rising, and falling series", () => {
    const flat = Array.from({ length: 20 }, () => 100);
    expect(computeWilderRsi(flat, 14)).toBe(50);

    const rising = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(computeWilderRsi(rising, 14)).toBe(100);

    const falling = Array.from({ length: 20 }, (_, i) => 200 - i);
    expect(computeWilderRsi(falling, 14)).toBeCloseTo(0, 6);
  });

  it("computes Wilder RSI(14) with smoothing on mixed series", () => {
    // 16 closes => 14-period initial seed + 1 Wilder smoothing step
    const closes = [44, 44.34, 44.09, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46];
    const rsi = computeWilderRsi(closes, 14);
    expect(rsi).toBeGreaterThan(60);
    expect(rsi).toBeLessThan(70);
  });

  it("computes drawdownPct and dailyChangePct", () => {
    expect(computeDrawdownPct(95, 100)).toBeCloseTo(-5, 6);
    expect(computeDrawdownPct(105, 100)).toBe(0);
    expect(computeDailyChangePct(98, 100)).toBeCloseTo(-2, 6);
  });

  it("flags anomalous prices exceeding maxMovePct", () => {
    expect(isPriceAnomalous(115, 100, 15)).toBe(false);
    expect(isPriceAnomalous(115.1, 100, 15)).toBe(true);
    expect(isPriceAnomalous(84.9, 100, 15)).toBe(true);
    expect(isPriceAnomalous(0, 100, 15)).toBe(true);
  });
});
