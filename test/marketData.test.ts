import { describe, expect, it } from "vitest";
import { TwelveDataProvider, YahooFinanceProvider } from "../src/providers/marketData";

describe("TwelveDataProvider", () => {
  it("parses, filters invalid values, and sorts daily closes ascending", async () => {
    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)?.Authorization).toBe("apikey td-secret");
      return Response.json({
        values: [
          { datetime: "2026-01-09 00:00:00", close: "502.50" },
          { datetime: "2026-01-08", close: "invalid" },
          { datetime: "2026-01-07", close: "-10" },
          { datetime: "2026-01-06", close: "498.10" },
        ],
      });
    }) as typeof fetch;

    const provider = new TwelveDataProvider("td-secret", mockFetch);
    const bars = await provider.fetchDailyCloses("VOO", 10);
    expect(bars).toEqual([
      { date: "2026-01-06", close: 498.1 },
      { date: "2026-01-09", close: 502.5 },
    ]);
  });

  it("throws on Twelve Data API error payload", async () => {
    const mockFetch = (async () =>
      Response.json({ status: "error", message: "limit reached" })) as typeof fetch;

    const provider = new TwelveDataProvider("td-secret", mockFetch);
    await expect(provider.fetchDailyCloses("VOO")).rejects.toThrow("limit reached");
  });

  it("parses intraday quote and rejects missing fields", async () => {
    const okFetch = (async () =>
      Response.json({ close: "510.25", timestamp: 1768230000 })) as typeof fetch;
    const provider = new TwelveDataProvider("td-secret", okFetch);
    const quote = await provider.fetchIntradayQuote("VOO");
    expect(quote).toEqual({
      symbol: "VOO",
      price: 510.25,
      quoteTimeMs: 1768230000 * 1000,
      provider: "twelvedata",
    });

    const badFetch = (async () => Response.json({ close: "0", timestamp: 0 })) as typeof fetch;
    const badProvider = new TwelveDataProvider("td-secret", badFetch);
    await expect(badProvider.fetchIntradayQuote("VOO")).rejects.toThrow("missing valid price/timestamp");
  });
});

describe("YahooFinanceProvider", () => {
  it("deduplicates same NY date and filters null closes", async () => {
    const mockFetch = (async () =>
      Response.json({
        chart: {
          result: [
            {
              timestamp: [
                Date.parse("2026-01-08T15:00:00Z") / 1000,
                Date.parse("2026-01-08T21:00:00Z") / 1000, // same NY date -> overwrites
                Date.parse("2026-01-09T21:00:00Z") / 1000,
                Date.parse("2026-01-10T21:00:00Z") / 1000, // null close -> skipped
              ],
              indicators: {
                quote: [{ close: [499.0, 500.5, 503.2, null] }],
              },
            },
          ],
        },
      })) as typeof fetch;

    const provider = new YahooFinanceProvider(mockFetch);
    const bars = await provider.fetchDailyCloses("VOO", 10);
    expect(bars).toEqual([
      { date: "2026-01-08", close: 500.5 },
      { date: "2026-01-09", close: 503.2 },
    ]);
  });

  it("throws on Yahoo HTTP error or missing quote meta", async () => {
    const httpErr = (async () => new Response("err", { status: 502 })) as typeof fetch;
    await expect(new YahooFinanceProvider(httpErr).fetchIntradayQuote("VOO")).rejects.toThrow(
      "Yahoo quote HTTP 502",
    );

    const missingMeta = (async () => Response.json({ chart: { result: [{}] } })) as typeof fetch;
    await expect(new YahooFinanceProvider(missingMeta).fetchIntradayQuote("VOO")).rejects.toThrow(
      "missing meta",
    );
  });

  it("does not bind `this` to provider instance when calling fetch (workerd compatibility)", async () => {
    let tdThis: unknown = "unset";
    let yahooThis: unknown = "unset";

    const tdFetch = function (this: unknown) {
      tdThis = this;
      return Promise.resolve(Response.json({ close: "500.00", timestamp: 1768230000 }));
    } as typeof fetch;

    const yahooFetch = function (this: unknown) {
      yahooThis = this;
      return Promise.resolve(
        Response.json({
          chart: { result: [{ meta: { regularMarketPrice: 500, regularMarketTime: 1768230000 } }] },
        }),
      );
    } as typeof fetch;

    const td = new TwelveDataProvider("key", tdFetch);
    const yahoo = new YahooFinanceProvider(yahooFetch);
    await td.fetchIntradayQuote("VOO");
    await yahoo.fetchIntradayQuote("VOO");

    expect(tdThis).not.toBe(td);
    expect(yahooThis).not.toBe(yahoo);
  });
});
