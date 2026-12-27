import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_THRESHOLDS,
  buildSnapshot,
  buildTickerSnapshot,
  validateSnapshot,
  type TickerSnapshot,
} from "@market-alerts/core";
import { CompositeMarketDataProvider } from "../src/providers/marketData";

const TRACKED_ETFS = [
  { symbol: "VOO", name: "Vanguard S&P 500 ETF" },
  { symbol: "VEU", name: "Vanguard FTSE All-World ex-US ETF" },
] as const;

async function main(): Promise<void> {
  const apiKey = process.env.MARKET_API_KEY?.trim() || null;
  const source = apiKey ? "twelvedata" : "yahoo";
  const provider = new CompositeMarketDataProvider(apiKey);

  const tickers: TickerSnapshot[] = [];
  for (const etf of TRACKED_ETFS) {
    const bars = await provider.fetchDailyCloses(etf.symbol, 1500);
    tickers.push(
      buildTickerSnapshot({
        symbol: etf.symbol,
        name: etf.name,
        bars,
        thresholds: DEFAULT_THRESHOLDS,
      }),
    );
  }

  const snapshot = validateSnapshot(
    buildSnapshot({
      generatedAt: new Date().toISOString(),
      source,
      defaultThresholds: DEFAULT_THRESHOLDS,
      tickers,
    }),
  );

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(scriptDir, "../web/public/data/snapshot.json");
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

  console.log(
    JSON.stringify({
      event: "snapshot_generated",
      outPath: path.relative(process.cwd(), outPath),
      source: snapshot.source,
      tickers: snapshot.tickers.map((t) => ({
        symbol: t.symbol,
        asOfDate: t.asOfDate,
        lastClose: t.lastClose,
        rsi14: t.rsi14,
        dd60Pct: t.dd60Pct,
        dd52wPct: t.dd52wPct,
        regime: t.regime,
        trend: t.trend,
      })),
    }),
  );
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      event: "snapshot_generation_failed",
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
