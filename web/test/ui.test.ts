import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS, type SnapshotV1 } from "@market-alerts/core";
import { createStore } from "../src/state/store";
import { renderMarketCards } from "../src/ui/market-cards";
import { mountOversoldChart } from "../src/ui/oversold-chart";

const SAMPLE_DATES = Array.from({ length: 40 }, (_, i) => {
  const d = new Date(Date.parse("2026-11-01T00:00:00Z") + i * 86_400_000);
  return d.toISOString().slice(0, 10);
});

const SAMPLE_SNAPSHOT: SnapshotV1 = {
  schemaVersion: 1,
  generatedAt: "2026-12-26T22:15:00.000Z",
  source: "yahoo",
  defaultThresholds: DEFAULT_THRESHOLDS,
  tickers: [
    {
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      asOfDate: SAMPLE_DATES[SAMPLE_DATES.length - 1],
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
      recentDates: SAMPLE_DATES,
      recentCloses: Array.from({ length: 40 }, (_, i) => 480 + i * 0.5),
    },
    {
      symbol: "VEU",
      name: "Vanguard FTSE All-World ex-US ETF",
      asOfDate: SAMPLE_DATES[SAMPLE_DATES.length - 1],
      lastClose: 75,
      previousClose: 76,
      dailyChangePct: -1.32,
      sma200: 78,
      rollingHigh60: 82,
      rollingHigh252: 86,
      dd60Pct: -8.54,
      dd52wPct: -12.79,
      rsi14: 28,
      regime: "OVERSOLD_EXTREME",
      trend: "BELOW",
      recentDates: SAMPLE_DATES,
      recentCloses: Array.from({ length: 40 }, (_, i) => 85 - i * 0.25),
    },
  ],
};

describe("selectable market cards & expanded 2-pane chart", () => {
  it("renders selectable VOO/VEU cards with RSI sparklines and switches expanded chart on click", () => {
    document.body.innerHTML = `
      <div id="cards"></div>
      <span id="asof"></span>
      <span id="chart-date-range"></span>
      <div id="chart-container"></div>
      <div id="chart-legend"></div>
      <div id="chart-timeframe"></div>
      <div id="announcer"></div>
    `;

    const store = createStore("dark");
    const cardsEl = document.getElementById("cards")!;
    const asOfEl = document.getElementById("asof")!;
    const announcerEl = document.getElementById("announcer")!;
    const dateRangeEl = document.getElementById("chart-date-range")!;
    const chartContainerEl = document.getElementById("chart-container")!;

    const chart = mountOversoldChart({
      containerEl: chartContainerEl,
      dateRangeEl,
      legendEl: document.getElementById("chart-legend"),
      timeframeEl: document.getElementById("chart-timeframe"),
      store,
    });

    store.subscribe((state, reason) => {
      if (!state.snapshot) return;
      if (reason === "snapshot" || reason === "symbol") {
        renderMarketCards({
          containerEl: cardsEl,
          asOfEl,
          announcerEl,
          snapshot: state.snapshot,
          selectedSymbol: state.selectedSymbol,
          store,
        });
      }
    });

    store.setSnapshot(SAMPLE_SNAPSHOT);

    const buttons = Array.from(cardsEl.querySelectorAll("button.telemetry-card"));
    expect(buttons).toHaveLength(2);
    expect(buttons[0].getAttribute("aria-selected")).toBe("true");
    expect(buttons[1].getAttribute("aria-selected")).toBe("false");
    expect(cardsEl.querySelectorAll("svg.sparkline-svg")).toHaveLength(2);
    expect(dateRangeEl.textContent).toContain("–");
    const svgBefore = chartContainerEl.querySelector("svg.oversold-svg");
    expect(svgBefore?.getAttribute("aria-label")).toContain("VOO");

    // Click VEU card to switch expanded chart
    (buttons[1] as HTMLButtonElement).click();
    expect(store.getState().selectedSymbol).toBe("VEU");
    const svgAfter = chartContainerEl.querySelector("svg.oversold-svg");
    expect(svgAfter?.getAttribute("aria-label")).toContain("VEU");
    expect(announcerEl.textContent).toContain("VEU");

    // Verify footer legend and timeframe buttons
    expect(document.getElementById("chart-legend")!.textContent).toContain("Close Price");
    const tfButtons = Array.from(document.querySelectorAll("#chart-timeframe button"));
    expect(tfButtons).toHaveLength(3);
    expect(tfButtons.map((b) => b.textContent)).toEqual(["6M", "1Y", "5Y"]);
    (tfButtons[2] as HTMLButtonElement).click();
    expect(store.getState().timeframe).toBe("5Y");

    chart.destroy();
  });
});
