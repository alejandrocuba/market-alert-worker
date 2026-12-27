import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { checkIntraday } from "../src/jobs/checkIntraday";
import { syncDailyState } from "../src/jobs/syncDailyState";
import { sendNtfyNotification } from "../src/ntfy";
import { parseConfig } from "../src/config";
import { CompositeMarketDataProvider, type MarketDataProvider } from "../src/providers/marketData";
import type { DailyBar, IntradayQuote, WorkerEnv } from "../src/types";

class MemoryKV {
  public store = new Map<string, string>();
  public putCount = 0;

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async put(key: string, value: string): Promise<void> {
    this.putCount++;
    this.store.set(key, value);
  }
}

function createEnv(kv: MemoryKV, overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    MARKET_ALERT_STATE: kv as unknown as KVNamespace,
    TICKERS: "VOO,VEU",
    WARN_DRAWDOWN_PCT: "-5",
    WARN_RSI_MAX: "35",
    EXTREME_RSI_MAX: "30",
    EXTREME_DRAWDOWN_252_PCT: "-10",
    REARM_RSI_MIN: "45",
    REARM_MIN_BUSINESS_DAYS: "10",
    REARM_DROP_PCT: "2",
    COOLDOWN_MINUTES: "30",
    STALE_QUOTE_MINUTES: "30",
    SANITY_MAX_MOVE_PCT: "15",
    HEALTH_FAILURE_THRESHOLD: "3",
    NTFY_BASE_URL: "https://ntfy.sh",
    NTFY_TOPIC: "my-private-topic",
    TEST_SECRET: "super-secret-token",
    ...overrides,
  };
}

function makeDailyBars(startPrice: number, count = 100, lastDate = "2026-01-09"): DailyBar[] {
  const bars: DailyBar[] = [];
  const endMs = Date.parse(`${lastDate}T00:00:00Z`);
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(endMs - i * 86_400_000).toISOString().slice(0, 10);
    // Gentle decline so RSI sits near ~38 before an intraday drop
    const close = Number((startPrice - (count - 1 - i) * 0.2).toFixed(2));
    bars.push({ date: d, close });
  }
  return bars;
}

describe("worker integration", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("syncDailyState is idempotent when lastBarDate matches KV", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const provider: MarketDataProvider = {
      async fetchDailyCloses(symbol) {
        return makeDailyBars(symbol === "VOO" ? 520 : 65);
      },
      async fetchIntradayQuote() {
        throw new Error("unused");
      },
    };

    const first = await syncDailyState(env, { provider, nowMs: () => Date.parse("2026-01-09T22:05:00Z") });
    expect(first.results.every((r) => r.status === "updated")).toBe(true);
    expect(kv.putCount).toBe(2);

    const second = await syncDailyState(env, { provider, nowMs: () => Date.parse("2026-01-09T22:10:00Z") });
    expect(second.results.every((r) => r.status === "skipped_idempotent")).toBe(true);
    expect(kv.putCount).toBe(2);
  });

  it("exits silently with market_closed_or_stale when quote is > 30 min old", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T15:00:00Z"); // 10:00 AM EST

    const provider: MarketDataProvider = {
      async fetchDailyCloses(symbol) {
        return makeDailyBars(symbol === "VOO" ? 520 : 65);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        return {
          symbol,
          price: 500,
          quoteTimeMs: nowMs - 45 * 60_000,
          provider: "yahoo",
        };
      },
    };

    await syncDailyState(env, { provider });
    const res = await checkIntraday(env, {}, { provider, nowMs: () => nowMs });
    expect(res.tickers.every((t) => t.status === "market_closed_or_stale")).toBe(true);
    expect(res.groupedAlertSent).toBe(false);
    expect(res.degradedAlertSent).toBe(false);
  });

  it("aborts alert and sends anomaly notification when move > 15%", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T15:00:00Z");
    const ntfyCalls: Array<{ title: string | null; body: string }> = [];

    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      ntfyCalls.push({
        title: (init?.headers as Record<string, string>)?.Title ?? null,
        body: String(init?.body ?? ""),
      });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const provider: MarketDataProvider = {
      async fetchDailyCloses() {
        return makeDailyBars(500);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        return {
          symbol,
          price: symbol === "VOO" ? 300 : 480, // VOO > 15% drop from ~480.2
          quoteTimeMs: nowMs - 60_000,
          provider: "twelvedata",
        };
      },
    };

    await syncDailyState(env, { provider });
    const res = await checkIntraday(env, {}, { provider, nowMs: () => nowMs, fetchFn: mockFetch });
    const voo = res.tickers.find((t) => t.symbol === "VOO");
    expect(voo?.status).toBe("anomaly_aborted");
    expect(ntfyCalls.some((c) => c.title === "Posible anomalía de datos en VOO")).toBe(true);
  });

  it("groups VOO and VEU alerts into a single ntfy notification with highest priority", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T15:00:00Z");
    const ntfyCalls: Array<{ headers: Record<string, string>; body: string }> = [];

    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      ntfyCalls.push({
        headers: (init?.headers as Record<string, string>) ?? {},
        body: String(init?.body ?? ""),
      });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    // Flat 100 then sharp drop => RSI <= 30 (urgent) and DD <= -5%
    const flatBars = (val: number): DailyBar[] =>
      Array.from({ length: 100 }, (_, i) => ({
        date: new Date(Date.parse("2025-09-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10),
        close: val,
      }));

    const provider: MarketDataProvider = {
      async fetchDailyCloses(symbol) {
        return flatBars(symbol === "VOO" ? 500 : 100);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        return {
          symbol,
          price: symbol === "VOO" ? 470 : 94, // -6% drop from flat series => RSI=0 (urgent)
          quoteTimeMs: nowMs - 60_000,
          provider: "twelvedata",
        };
      },
    };

    await syncDailyState(env, { provider });
    const res = await checkIntraday(env, {}, { provider, nowMs: () => nowMs, fetchFn: mockFetch });

    expect(res.groupedAlertSent).toBe(true);
    expect(ntfyCalls).toHaveLength(1);
    expect(ntfyCalls[0].headers.Title).toBe("Alerta Mercado: VOO, VEU");
    expect(ntfyCalls[0].headers.Priority).toBe("urgent");
    expect(ntfyCalls[0].body).toContain("VOO: -6.0% hoy | DD60 -6.0% | DD52w -6.0% | RSI 0.0 | SMA200: N/A");
    expect(ntfyCalls[0].body).toContain("VEU: -6.0% hoy | DD60 -6.0% | DD52w -6.0% | RSI 0.0 | SMA200: N/A");
  });

  it("sends a single daily degraded alert after 3 consecutive provider failures and resets on recovery", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T15:00:00Z");
    const ntfyCalls: Array<{ title: string }> = [];

    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      ntfyCalls.push({ title: (init?.headers as Record<string, string>)?.Title ?? "" });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    let shouldFail = true;
    const provider: MarketDataProvider = {
      async fetchDailyCloses() {
        return makeDailyBars(500);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        if (shouldFail) throw new Error("API 503");
        return { symbol, price: 480, quoteTimeMs: nowMs - 60_000, provider: "yahoo" };
      },
    };

    await syncDailyState(env, { provider });

    await checkIntraday(env, {}, { provider, nowMs: () => nowMs, fetchFn: mockFetch });
    await checkIntraday(env, {}, { provider, nowMs: () => nowMs + 60_000, fetchFn: mockFetch });
    expect(ntfyCalls).toHaveLength(0);

    // 3rd consecutive failure triggers degraded alert
    const third = await checkIntraday(env, {}, { provider, nowMs: () => nowMs + 120_000, fetchFn: mockFetch });
    expect(third.degradedAlertSent).toBe(true);
    expect(ntfyCalls).toHaveLength(1);
    expect(ntfyCalls[0].title).toBe("Monitor VOO/VEU degradado: revisar API/logs");

    // 4th failure on same NY date does NOT duplicate degraded alert
    const fourth = await checkIntraday(env, {}, { provider, nowMs: () => nowMs + 180_000, fetchFn: mockFetch });
    expect(fourth.degradedAlertSent).toBe(false);
    expect(ntfyCalls).toHaveLength(1);

    // Recovery resets consecutiveFailures
    shouldFail = false;
    await checkIntraday(env, {}, { provider, nowMs: () => nowMs + 240_000, fetchFn: mockFetch });
    const healthRaw = await kv.get("health:state:intraday");
    expect(JSON.parse(healthRaw!).consecutiveFailures).toBe(0);
  });

  it("falls back from Twelve Data to Yahoo Finance on error", async () => {
    const mockFetch = (async (input: RequestInfo | URL) => {
      const parsedUrl = input instanceof URL ? input : new URL(String(input));
      const host = parsedUrl.hostname;
      if (host === "twelvedata.com" || host.endsWith(".twelvedata.com")) {
        return new Response("rate limited", { status: 429 });
      }
      return Response.json({
        chart: {
          result: [
            {
              meta: {
                regularMarketPrice: 512.34,
                regularMarketTime: 1768230000,
              },
            },
          ],
        },
      });
    }) as typeof fetch;

    const provider = new CompositeMarketDataProvider("td-key", mockFetch);
    const quote = await provider.fetchIntradayQuote("VOO");
    expect(quote.provider).toBe("yahoo");
    expect(quote.price).toBe(512.34);
  });

  it("protects manual HTTP endpoint with TEST_SECRET", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);

    const unauth = await worker.fetch(new Request("https://worker.test/"), env, {} as ExecutionContext);
    expect(unauth.status).toBe(401);

    const wrong = await worker.fetch(
      new Request("https://worker.test/", { headers: { "X-Test-Secret": "wrong" } }),
      env,
      {} as ExecutionContext,
    );
    expect(wrong.status).toBe(401);

    const querySecret = await worker.fetch(
      new Request("https://worker.test/?secret=super-secret-token"),
      env,
      {} as ExecutionContext,
    );
    expect(querySecret.status).toBe(401);

    const ok = await worker.fetch(
      new Request("https://worker.test/", { headers: { Authorization: "Bearer super-secret-token" } }),
      env,
      {} as ExecutionContext,
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { tickers: string[] };
    expect(body.tickers).toEqual(["VOO", "VEU"]);
  });

  it("enforces POST for mutating manual actions and GET for status", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const authHeaders = { Authorization: "Bearer super-secret-token" };

    const getCheck = await worker.fetch(
      new Request("https://worker.test/?action=check", { headers: authHeaders }),
      env,
      {} as ExecutionContext,
    );
    expect(getCheck.status).toBe(405);
    expect(getCheck.headers.get("Allow")).toBe("POST");

    const getSync = await worker.fetch(
      new Request("https://worker.test/?action=sync_daily", { headers: authHeaders }),
      env,
      {} as ExecutionContext,
    );
    expect(getSync.status).toBe(405);
    expect(getSync.headers.get("Allow")).toBe("POST");

    const postRoot = await worker.fetch(
      new Request("https://worker.test/", { method: "POST", headers: authHeaders }),
      env,
      {} as ExecutionContext,
    );
    expect(postRoot.status).toBe(405);
    expect(postRoot.headers.get("Allow")).toBe("GET");
  });

  it("does not persist alerted ticker state when ntfy delivery fails", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T15:00:00Z");

    const failingNtfyFetch = (async () => new Response("ntfy down", { status: 500 })) as typeof fetch;

    const flatBars = (val: number): DailyBar[] =>
      Array.from({ length: 100 }, (_, i) => ({
        date: new Date(Date.parse("2025-09-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10),
        close: val,
      }));

    const provider: MarketDataProvider = {
      async fetchDailyCloses(symbol) {
        return flatBars(symbol === "VOO" ? 500 : 100);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        return {
          symbol,
          price: symbol === "VOO" ? 470 : 94,
          quoteTimeMs: nowMs - 60_000,
          provider: "twelvedata",
        };
      },
    };

    await syncDailyState(env, { provider });
    const res = await checkIntraday(env, {}, { provider, nowMs: () => nowMs, fetchFn: failingNtfyFetch });

    expect(res.groupedAlertSent).toBe(false);
    expect(await kv.get("state:VOO")).toBeNull();
    expect(await kv.get("state:VEU")).toBeNull();

    const health = JSON.parse((await kv.get("health:state:intraday"))!);
    expect(health.consecutiveFailures).toBe(1);
  });

  it("tracks daily sync failures in isolated health state and persists failures even if ntfy fails", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T22:05:00Z");
    const ntfyCalls: Array<{ title: string; body: string }> = [];

    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      ntfyCalls.push({
        title: (init?.headers as Record<string, string>)?.Title ?? "",
        body: String(init?.body ?? ""),
      });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    let shouldFail = true;
    const provider: MarketDataProvider = {
      async fetchDailyCloses() {
        if (shouldFail) throw new Error("Daily API 503");
        return makeDailyBars(500);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        return { symbol, price: 480, quoteTimeMs: nowMs - 60_000, provider: "yahoo" };
      },
    };

    await syncDailyState(env, { provider, nowMs: () => nowMs, fetchFn: mockFetch });
    await syncDailyState(env, { provider, nowMs: () => nowMs + 60_000, fetchFn: mockFetch });
    expect(ntfyCalls).toHaveLength(0);

    // A successful intraday check does NOT reset daily_sync failures (isolated keys).
    await checkIntraday(env, { forceOutsideMarketHours: true }, { provider, nowMs: () => nowMs + 90_000, fetchFn: mockFetch });
    const dailyAfterIntraday = JSON.parse((await kv.get("health:state:daily_sync"))!);
    expect(dailyAfterIntraday.consecutiveFailures).toBe(2);

    // 3rd consecutive failure with failing ntfy STILL persists consecutiveFailures=3 and does not throw.
    const failingFetch = (async () => new Response("ntfy down", { status: 500 })) as typeof fetch;
    const thirdFailedNtfy = await syncDailyState(env, { provider, nowMs: () => nowMs + 120_000, fetchFn: failingFetch });
    expect(thirdFailedNtfy.degradedAlertSent).toBe(false);
    expect(JSON.parse((await kv.get("health:state:daily_sync"))!).consecutiveFailures).toBe(3);

    // Next attempt with working ntfy sends the degraded alert because lastDegradedAlertDate stayed null.
    const fourth = await syncDailyState(env, { provider, nowMs: () => nowMs + 150_000, fetchFn: mockFetch });
    expect(fourth.degradedAlertSent).toBe(true);
    expect(ntfyCalls).toHaveLength(1);
    expect(ntfyCalls[0].body).toContain("sync diario");

    shouldFail = false;
    await syncDailyState(env, { provider, nowMs: () => nowMs + 180_000, fetchFn: mockFetch });
    const health = JSON.parse((await kv.get("health:state:daily_sync"))!);
    expect(health.consecutiveFailures).toBe(0);
  });

  it("sanitizes private NTFY_TOPIC from network errors", async () => {
    const kv = new MemoryKV();
    const config = parseConfig(createEnv(kv, { NTFY_TOPIC: "ultra-secret-topic-xyz" }));
    const networkFail = (async () => {
      throw new Error("connect failed https://ntfy.sh/ultra-secret-topic-xyz");
    }) as typeof fetch;

    await expect(
      sendNtfyNotification(config, { title: "Test", body: "Body", priority: "high" }, networkFail),
    ).rejects.toSatisfy((err: Error) => !err.message.includes("ultra-secret-topic-xyz") && err.message.includes("[REDACTED]"));
  });

  it("replaces last close instead of double-counting when baseline.lastBarDate matches quote date", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-09T20:00:00Z"); // same NY date as last bar (2026-01-09)
    const flatBars = (val: number): DailyBar[] =>
      Array.from({ length: 100 }, (_, i) => ({
        date: new Date(Date.parse("2025-10-02T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10),
        close: val,
      }));

    const provider: MarketDataProvider = {
      async fetchDailyCloses() {
        return flatBars(100);
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        return { symbol, price: 100, quoteTimeMs: nowMs - 60_000, provider: "yahoo" };
      },
    };

    await syncDailyState(env, { provider, nowMs: () => nowMs });
    const res = await checkIntraday(env, {}, { provider, nowMs: () => nowMs });
    expect(res.tickers.every((t) => t.status === "evaluated" && t.dailyChangePct === 0)).toBe(true);
  });

  it("validates invalid thresholds and non-HTTPS NTFY_BASE_URL in parseConfig", () => {
    const kv = new MemoryKV();
    const config = parseConfig(
      createEnv(kv, {
        HEALTH_FAILURE_THRESHOLD: "-1",
        EXTREME_RSI_MAX: "50",
        WARN_RSI_MAX: "35",
        NTFY_BASE_URL: "http://evil.example.com",
      } as unknown as Partial<WorkerEnv>),
    );
    expect(config.healthFailureThreshold).toBe(3);
    expect(config.extremeRsiMax).toBe(35);
    expect(config.ntfyBaseUrl).toBe("https://ntfy.sh");
  });

  it("computes SMA200 and triggers enriched OVERSOLD_EXTREME alert on DD52w <= -10%", async () => {
    const kv = new MemoryKV();
    const env = createEnv(kv);
    const nowMs = Date.parse("2026-01-12T15:00:00Z");
    const ntfyCalls: Array<{ headers: Record<string, string>; body: string }> = [];

    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      ntfyCalls.push({
        headers: (init?.headers as Record<string, string>) ?? {},
        body: String(init?.body ?? ""),
      });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    // 260 days: early high of 100, then gently declining flat around 91 (SMA200 ~ 93)
    const bars260 = (): DailyBar[] =>
      Array.from({ length: 260 }, (_, i) => ({
        date: new Date(Date.parse("2025-04-27T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10),
        close: i < 20 ? 100 : 90,
      }));

    const provider: MarketDataProvider = {
      async fetchDailyCloses() {
        return bars260();
      },
      async fetchIntradayQuote(symbol): Promise<IntradayQuote> {
        // 89 vs rollingHigh252=100 => DD52w = -11.0%, RSI ~ 0..50, SMA200 = 90 => ABAJO
        return { symbol, price: 89, quoteTimeMs: nowMs - 60_000, provider: "yahoo" };
      },
    };

    const syncRes = await syncDailyState(env, { provider, nowMs: () => nowMs });
    expect(syncRes.results[0].rollingHigh252).toBe(100);
    expect(syncRes.results[0].sma200).toBe(90);

    const checkRes = await checkIntraday(env, {}, { provider, nowMs: () => nowMs, fetchFn: mockFetch });
    expect(checkRes.groupedAlertSent).toBe(true);
    expect(ntfyCalls[0].headers.Priority).toBe("urgent");
    expect(ntfyCalls[0].body).toContain("DD52w -11.0%");
    expect(ntfyCalls[0].body).toContain("SMA200: ABAJO");
  });
});
