import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS, type SnapshotV1 } from "@market-alerts/core";
import { createStore } from "../src/state/store";
import { renderMarketCards } from "../src/ui/market-cards";
import { mountSimulator } from "../src/ui/simulator";

const SAMPLE_SNAPSHOT: SnapshotV1 = {
  schemaVersion: 1,
  generatedAt: "2026-12-26T22:15:00.000Z",
  source: "yahoo",
  defaultThresholds: DEFAULT_THRESHOLDS,
  tickers: [
    {
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      asOfDate: "2026-12-24",
      lastClose: 500,
      previousClose: 505,
      dailyChangePct: -0.99,
      sma200: 480,
      rollingHigh60: 510,
      rollingHigh252: 520,
      dd60Pct: -1.96,
      dd52wPct: -3.85,
      rsi14: 52,
      regime: "NORMAL",
      trend: "ABOVE",
      recentCloses: Array.from({ length: 20 }, (_, i) => 490 + i),
    },
    {
      symbol: "VEU",
      name: "Vanguard FTSE All-World ex-US ETF",
      asOfDate: "2026-12-24",
      lastClose: 75,
      previousClose: 76,
      dailyChangePct: -1.32,
      sma200: 78,
      rollingHigh60: 82,
      rollingHigh252: 86,
      dd60Pct: -8.54,
      dd52wPct: -12.79,
      rsi14: 45,
      regime: "OVERSOLD_EXTREME",
      trend: "BELOW",
      recentCloses: Array.from({ length: 20 }, (_, i) => 80 - i * 0.25),
    },
  ],
};

describe("market cards and simulator UI", () => {
  it("renders VOO and VEU cards with regime and SMA200 trend badges", () => {
    document.body.innerHTML = `<div id="cards"></div><span id="asof"></span>`;
    const cardsEl = document.getElementById("cards")!;
    const asOfEl = document.getElementById("asof")!;

    renderMarketCards({ containerEl: cardsEl, asOfEl, snapshot: SAMPLE_SNAPSHOT });

    expect(cardsEl.textContent).toContain("VOO");
    expect(cardsEl.textContent).toContain("VEU");
    expect(cardsEl.textContent).toContain("ABOVE");
    expect(cardsEl.textContent).toContain("BELOW");
    expect(cardsEl.textContent).toContain("OVERSOLD EXTREME");
    expect(asOfEl.textContent).toContain("2026-12-24");
  });

  it("updates simulated regime when applying a preset or price shock", () => {
    document.body.innerHTML = `
      <div id="tabs"></div>
      <div id="sim"></div>
      <div id="announcer"></div>
    `;
    const store = createStore("dark");
    const sim = mountSimulator({
      rootEl: document.getElementById("sim")!,
      tabsEl: document.getElementById("tabs")!,
      announcerEl: document.getElementById("announcer")!,
      store,
    });

    store.setSnapshot(SAMPLE_SNAPSHOT);
    const simEl = document.getElementById("sim")!;
    expect(simEl.textContent).toContain("NORMAL");

    store.setPriceShockPct(-15);
    expect(simEl.textContent).toContain("OVERSOLD EXTREME");

    const conservativeBtn = Array.from(simEl.querySelectorAll("button")).find(
      (btn) => btn.textContent === "Conservative",
    )!;
    conservativeBtn.click();
    expect(document.getElementById("announcer")!.textContent).toContain("Conservative preset applied");

    sim.destroy();
  });
});
