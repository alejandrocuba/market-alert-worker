/**
 * Computes the maximum close over the trailing `window` bars.
 */
export function computeRollingHigh(closes: readonly number[], window = 60): number {
  if (closes.length === 0) {
    throw new Error("Cannot compute rolling high of an empty series");
  }
  const slice = closes.slice(-Math.min(closes.length, window));
  let max = -Infinity;
  for (const value of slice) {
    if (value > max) max = value;
  }
  return max;
}

/**
 * Computes Wilder RSI(period) from scratch over an ascending series of closes.
 * Requires at least `period + 1` data points.
 */
export function computeWilderRsi(closes: readonly number[], period = 14): number {
  if (closes.length < period + 1) {
    throw new Error(`Need at least ${period + 1} closes to compute RSI(${period}), got ${closes.length}`);
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta > 0) gainSum += delta;
    else if (delta < 0) lossSum += -delta;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0 && avgGain === 0) return 50;
  if (avgLoss === 0) return 100;

  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Computes the simple moving average (SMA) over the trailing `window` closes.
 * Returns null if fewer than `window` closes are available.
 */
export function computeSma(closes: readonly number[], window = 200): number | null {
  if (window <= 0 || closes.length < window) {
    return null;
  }
  const slice = closes.slice(-window);
  let sum = 0;
  for (const value of slice) {
    sum += value;
  }
  return sum / window;
}

/**
 * Computes percentage drawdown from the given rolling high (capped at 0% if price sets a new high).
 */
export function computeDrawdownPct(price: number, rollingHigh: number): number {
  const effectiveHigh = Math.max(rollingHigh, price);
  if (effectiveHigh <= 0) {
    throw new Error("Rolling high must be positive");
  }
  return ((price - effectiveHigh) / effectiveHigh) * 100;
}

/**
 * Computes percentage change relative to the prior daily close.
 */
export function computeDailyChangePct(price: number, lastClose: number): number {
  if (lastClose <= 0) {
    throw new Error("Last close must be positive");
  }
  return ((price - lastClose) / lastClose) * 100;
}

/**
 * Returns true if the intraday price deviates from lastClose by more than maxMovePct%.
 */
export function isPriceAnomalous(price: number, lastClose: number, maxMovePct = 15): boolean {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(lastClose) || lastClose <= 0) {
    return true;
  }
  return Math.abs(price - lastClose) / lastClose > maxMovePct / 100;
}
