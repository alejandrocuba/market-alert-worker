import type { HealthState, TickerBaseline, TickerState } from "./types";

export const HEALTH_STATE_KEY = "health:state";

export function baselineKey(symbol: string): string {
  return `baseline:${symbol}`;
}

export function stateKey(symbol: string): string {
  return `state:${symbol}`;
}

export function createDefaultTickerState(symbol: string): TickerState {
  return {
    symbol,
    regime: "NORMAL",
    lastAlertTs: null,
    lastAlertDate: null,
    lastAlertPrice: null,
    lastEvaluatedAt: null,
  };
}

export function createDefaultHealthState(): HealthState {
  return {
    consecutiveFailures: 0,
    lastFailureAt: null,
    lastError: null,
    lastDegradedAlertDate: null,
  };
}

async function readJson<T>(kv: KVNamespace, key: string): Promise<T | null> {
  const raw = await kv.get(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    console.warn(JSON.stringify({ event: "kv_corrupt_json", key }));
    return null;
  }
}

export async function getBaseline(kv: KVNamespace, symbol: string): Promise<TickerBaseline | null> {
  return readJson<TickerBaseline>(kv, baselineKey(symbol));
}

export async function putBaseline(kv: KVNamespace, baseline: TickerBaseline): Promise<void> {
  await kv.put(baselineKey(baseline.symbol), JSON.stringify(baseline));
}

export async function getTickerState(kv: KVNamespace, symbol: string): Promise<TickerState> {
  const existing = await readJson<TickerState>(kv, stateKey(symbol));
  return existing ?? createDefaultTickerState(symbol);
}

export async function putTickerState(kv: KVNamespace, state: TickerState): Promise<void> {
  await kv.put(stateKey(state.symbol), JSON.stringify(state));
}

export async function getHealthState(kv: KVNamespace): Promise<HealthState> {
  const existing = await readJson<HealthState>(kv, HEALTH_STATE_KEY);
  return existing ?? createDefaultHealthState();
}

export async function putHealthState(kv: KVNamespace, state: HealthState): Promise<void> {
  await kv.put(HEALTH_STATE_KEY, JSON.stringify(state));
}
