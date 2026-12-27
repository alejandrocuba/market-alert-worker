import { getNewYorkParts } from "../time";
import type { DailyBar, IntradayQuote } from "../types";

export interface MarketDataProvider {
  fetchDailyCloses(symbol: string, limit?: number): Promise<DailyBar[]>;
  fetchIntradayQuote(symbol: string): Promise<IntradayQuote>;
}

const REQUEST_TIMEOUT_MS = 10_000;

interface TwelveDataTimeSeriesResponse {
  status?: string;
  message?: string;
  values?: Array<{ datetime?: string; close?: string }>;
}

interface TwelveDataQuoteResponse {
  status?: string;
  message?: string;
  close?: string;
  price?: string;
  timestamp?: number | string;
}

interface YahooChartResponse {
  chart?: {
    error?: { description?: string } | null;
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        regularMarketTime?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

/**
 * Primary market data provider backed by Twelve Data REST API.
 */
export class TwelveDataProvider implements MarketDataProvider {
  private readonly doFetch: typeof fetch;

  constructor(
    private readonly apiKey: string,
    fetchFn: typeof fetch = fetch,
  ) {
    // Wrap fetchFn so `this` is never bound to the class instance in Cloudflare workerd.
    this.doFetch = (input, init) => fetchFn(input, init);
  }

  async fetchDailyCloses(symbol: string, limit = 260): Promise<DailyBar[]> {
    const url = new URL("https://api.twelvedata.com/time_series");
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", "1day");
    url.searchParams.set("outputsize", String(limit));

    const response = await this.doFetch(url.toString(), {
      headers: { Authorization: `apikey ${this.apiKey}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`TwelveData time_series HTTP ${response.status} for ${symbol}`);
    }

    const data = (await response.json()) as TwelveDataTimeSeriesResponse;
    if (data.status === "error" || !Array.isArray(data.values)) {
      throw new Error(`TwelveData time_series error for ${symbol}: ${data.message ?? "missing values"}`);
    }

    const bars: DailyBar[] = [];
    for (const item of data.values) {
      const date = item.datetime?.slice(0, 10);
      const close = Number(item.close);
      if (date && Number.isFinite(close) && close > 0) {
        bars.push({ date, close });
      }
    }

    bars.sort((a, b) => a.date.localeCompare(b.date));
    if (bars.length === 0) {
      throw new Error(`TwelveData returned 0 valid daily bars for ${symbol}`);
    }
    return bars.slice(-limit);
  }

  async fetchIntradayQuote(symbol: string): Promise<IntradayQuote> {
    const url = new URL("https://api.twelvedata.com/quote");
    url.searchParams.set("symbol", symbol);

    const response = await this.doFetch(url.toString(), {
      headers: { Authorization: `apikey ${this.apiKey}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`TwelveData quote HTTP ${response.status} for ${symbol}`);
    }

    const data = (await response.json()) as TwelveDataQuoteResponse;
    if (data.status === "error") {
      throw new Error(`TwelveData quote error for ${symbol}: ${data.message ?? "unknown error"}`);
    }

    const price = Number(data.close ?? data.price);
    const timestampSec = Number(data.timestamp);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(timestampSec) || timestampSec <= 0) {
      throw new Error(`TwelveData quote missing valid price/timestamp for ${symbol}`);
    }

    return {
      symbol,
      price,
      quoteTimeMs: timestampSec * 1000,
      provider: "twelvedata",
    };
  }
}

/**
 * Fallback market data provider backed by Yahoo Finance chart API.
 */
export class YahooFinanceProvider implements MarketDataProvider {
  private readonly doFetch: typeof fetch;

  constructor(fetchFn: typeof fetch = fetch) {
    // Wrap fetchFn so `this` is never bound to the class instance in Cloudflare workerd.
    this.doFetch = (input, init) => fetchFn(input, init);
  }

  async fetchDailyCloses(symbol: string, limit = 260): Promise<DailyBar[]> {
    const range = limit > 500 ? "10y" : "2y";
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
    const response = await this.doFetch(url, {
      headers: { "User-Agent": "market-alert-worker/1.0" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Yahoo chart HTTP ${response.status} for ${symbol}`);
    }

    const data = (await response.json()) as YahooChartResponse;
    const result = data.chart?.result?.[0];
    if (data.chart?.error || !result) {
      throw new Error(`Yahoo chart error for ${symbol}: ${data.chart?.error?.description ?? "missing result"}`);
    }

    const timestamps = result.timestamp ?? [];
    const closes = result.indicators?.quote?.[0]?.close ?? [];
    const byDate = new Map<string, number>();

    for (let i = 0; i < Math.min(timestamps.length, closes.length); i++) {
      const ts = timestamps[i];
      const close = closes[i];
      if (typeof ts === "number" && typeof close === "number" && Number.isFinite(close) && close > 0) {
        const nyDate = getNewYorkParts(ts * 1000).dateStr;
        byDate.set(nyDate, close);
      }
    }

    const bars = Array.from(byDate.entries())
      .map(([date, close]) => ({ date, close }))
      .sort((a, b) => a.date.localeCompare(b.date));

    if (bars.length === 0) {
      throw new Error(`Yahoo returned 0 valid daily bars for ${symbol}`);
    }
    return bars.slice(-limit);
  }

  async fetchIntradayQuote(symbol: string): Promise<IntradayQuote> {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`;
    const response = await this.doFetch(url, {
      headers: { "User-Agent": "market-alert-worker/1.0" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Yahoo quote HTTP ${response.status} for ${symbol}`);
    }

    const data = (await response.json()) as YahooChartResponse;
    const meta = data.chart?.result?.[0]?.meta;
    if (data.chart?.error || !meta) {
      throw new Error(`Yahoo quote error for ${symbol}: ${data.chart?.error?.description ?? "missing meta"}`);
    }

    const price = meta.regularMarketPrice;
    const quoteTimeSec = meta.regularMarketTime;
    if (
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      price <= 0 ||
      typeof quoteTimeSec !== "number" ||
      !Number.isFinite(quoteTimeSec) ||
      quoteTimeSec <= 0
    ) {
      throw new Error(`Yahoo quote missing valid price/time for ${symbol}`);
    }

    return {
      symbol,
      price,
      quoteTimeMs: quoteTimeSec * 1000,
      provider: "yahoo",
    };
  }
}

/**
 * Tries Twelve Data when an API key is configured, automatically falling back to Yahoo Finance.
 */
export class CompositeMarketDataProvider implements MarketDataProvider {
  private readonly primary: TwelveDataProvider | null;
  private readonly fallback: YahooFinanceProvider;

  constructor(apiKey: string | null, fetchFn: typeof fetch = fetch) {
    this.primary = apiKey ? new TwelveDataProvider(apiKey, fetchFn) : null;
    this.fallback = new YahooFinanceProvider(fetchFn);
  }

  async fetchDailyCloses(symbol: string, limit = 260): Promise<DailyBar[]> {
    if (this.primary) {
      try {
        return await this.primary.fetchDailyCloses(symbol, limit);
      } catch (error) {
        console.warn(
          JSON.stringify({
            event: "provider_fallback",
            operation: "fetchDailyCloses",
            symbol,
            primary: "twelvedata",
            fallback: "yahoo",
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }
    return this.fallback.fetchDailyCloses(symbol, limit);
  }

  async fetchIntradayQuote(symbol: string): Promise<IntradayQuote> {
    if (this.primary) {
      try {
        return await this.primary.fetchIntradayQuote(symbol);
      } catch (error) {
        console.warn(
          JSON.stringify({
            event: "provider_fallback",
            operation: "fetchIntradayQuote",
            symbol,
            primary: "twelvedata",
            fallback: "yahoo",
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }
    return this.fallback.fetchIntradayQuote(symbol);
  }
}
