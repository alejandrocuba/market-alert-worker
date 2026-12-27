import {
  computeIndicatorSeries,
  type IndicatorPoint,
  type TickerSnapshot,
} from "@market-alerts/core";
import type { AppStore, ChartTimeframe } from "../state/store";

const SVG_NS = "http://www.w3.org/2000/svg";
const TIMEFRAME_BARS: Record<ChartTimeframe, number> = {
  "6M": 126,
  "1Y": 252,
  "5Y": 1260,
};

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, String(val));
  }
  return el;
}

function sliceSeries(ticker: TickerSnapshot, timeframe: ChartTimeframe): IndicatorPoint[] {
  const full = computeIndicatorSeries(ticker.recentDates, ticker.recentCloses);
  const count = TIMEFRAME_BARS[timeframe];
  return full.slice(-Math.min(full.length, count));
}

function formatMonthTick(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
}

export function mountOversoldChart(options: {
  containerEl: HTMLElement;
  headingEl: HTMLElement | null;
  subtitleEl: HTMLElement | null;
  legendEl: HTMLElement | null;
  timeframeEl: HTMLElement | null;
  store: AppStore;
}): { destroy(): void } {
  const { containerEl, headingEl, subtitleEl, legendEl, timeframeEl, store } = options;

  function renderTimeframes(active: ChartTimeframe): void {
    if (!timeframeEl) return;
    const choices: ChartTimeframe[] = ["6M", "1Y", "5Y"];
    const buttons = choices.map((tf) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "segmented-btn";
      btn.setAttribute("aria-pressed", String(tf === active));
      btn.textContent = tf;
      btn.addEventListener("click", () => store.setTimeframe(tf));
      return btn;
    });
    timeframeEl.replaceChildren(...buttons);
  }

  function renderChart(): void {
    const state = store.getState();
    renderTimeframes(state.timeframe);
    if (!state.snapshot) return;

    const ticker =
      state.snapshot.tickers.find((t) => t.symbol === state.selectedSymbol) ??
      state.snapshot.tickers[0];
    if (!ticker) return;

    const series = sliceSeries(ticker, state.timeframe);
    if (headingEl) {
      headingEl.textContent = `${ticker.symbol} — Price & Oversold RSI(14)`;
    }
    if (subtitleEl) {
      const rangeStart = series[0]?.date ?? ticker.asOfDate;
      subtitleEl.textContent = `${ticker.name} · ${rangeStart} to ${ticker.asOfDate} · Warn ≤ ${state.snapshot.defaultThresholds.warnRsiMax}, Extreme ≤ ${state.snapshot.defaultThresholds.extremeRsiMax}`;
    }

    if (series.length < 2) {
      const msg = document.createElement("p");
      msg.className = "status-feedback";
      msg.textContent = "Not enough historical closes to render chart.";
      containerEl.replaceChildren(msg);
      return;
    }

    const W = 900;
    const H = 430;
    const padL = 16;
    const padR = 64;
    const plotW = W - padL - padR;

    const topY0 = 16;
    const topY1 = 216;
    const botY0 = 248;
    const botY1 = 398;

    const prices: number[] = [];
    for (const pt of series) {
      prices.push(pt.close);
      if (pt.sma200 !== null) prices.push(pt.sma200);
    }
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const padP = Math.max(0.5, (maxP - minP) * 0.08);
    const pLow = minP - padP;
    const pHigh = maxP + padP;

    const xForIdx = (i: number): number => padL + (i / (series.length - 1)) * plotW;
    const yForPrice = (p: number): number =>
      topY1 - ((p - pLow) / (pHigh - pLow)) * (topY1 - topY0);
    const yForRsi = (r: number): number => {
      const clamped = Math.max(0, Math.min(100, r));
      return botY1 - (clamped / 100) * (botY1 - botY0);
    };

    const wrapper = document.createElement("div");
    wrapper.className = "chart-viewport";

    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      class: "oversold-svg",
      tabindex: "0",
      role: "img",
      "aria-label": `${ticker.symbol} price, SMA200, and Wilder RSI(14) chart over ${state.timeframe}`,
    });

    // Top Pane Price Gridlines & Labels
    for (const frac of [0.2, 0.5, 0.8]) {
      const priceVal = pLow + frac * (pHigh - pLow);
      const y = yForPrice(priceVal);
      svg.append(
        svgEl("line", { x1: padL, x2: padL + plotW, y1: y.toFixed(1), y2: y.toFixed(1), class: "chart-grid-line" }),
      );
      const label = svgEl("text", { x: padL + plotW + 8, y: (y + 4).toFixed(1), class: "chart-axis-text" });
      label.textContent = `$${priceVal.toFixed(0)}`;
      svg.append(label);
    }

    // SMA200 Polyline (segments where non-null)
    const smaPts = series
      .map((pt, i) => (pt.sma200 !== null ? `${xForIdx(i).toFixed(1)},${yForPrice(pt.sma200).toFixed(1)}` : null))
      .filter((v): v is string => v !== null);
    if (smaPts.length >= 2) {
      svg.append(svgEl("polyline", { points: smaPts.join(" "), class: "chart-sma-line" }));
    }

    // Price Polyline
    const pricePts = series.map((pt, i) => `${xForIdx(i).toFixed(1)},${yForPrice(pt.close).toFixed(1)}`);
    svg.append(svgEl("polyline", { points: pricePts.join(" "), class: "chart-price-line" }));

    // Bottom Pane: Oversold Zone (0..35) + Reference Lines
    const warnRsi = state.snapshot.defaultThresholds.warnRsiMax;
    const extremeRsi = state.snapshot.defaultThresholds.extremeRsiMax;
    const warnY = yForRsi(warnRsi);
    const extremeY = yForRsi(extremeRsi);
    const midY = yForRsi(50);
    const topRsiY = yForRsi(70);

    svg.append(
      svgEl("rect", {
        x: padL,
        y: warnY.toFixed(1),
        width: plotW,
        height: (botY1 - warnY).toFixed(1),
        class: "chart-oversold-zone",
      }),
    );

    for (const [val, y, cls] of [
      [70, topRsiY, "chart-grid-line"],
      [50, midY, "chart-grid-line"],
      [warnRsi, warnY, "chart-warn-line"],
      [extremeRsi, extremeY, "chart-extreme-line"],
    ] as const) {
      svg.append(svgEl("line", { x1: padL, x2: padL + plotW, y1: y.toFixed(1), y2: y.toFixed(1), class: cls }));
      const lbl = svgEl("text", { x: padL + plotW + 8, y: (y + 4).toFixed(1), class: "chart-axis-text" });
      lbl.textContent = String(val);
      svg.append(lbl);
    }

    // RSI Polyline & Oversold Breach Dots
    const rsiCoords: string[] = [];
    for (let i = 0; i < series.length; i++) {
      const pt = series[i];
      if (pt.rsi14 === null) continue;
      const x = xForIdx(i);
      const y = yForRsi(pt.rsi14);
      rsiCoords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      if (pt.rsi14 <= warnRsi) {
        svg.append(
          svgEl("circle", {
            cx: x.toFixed(1),
            cy: y.toFixed(1),
            r: pt.rsi14 <= extremeRsi ? "3.2" : "2.6",
            class: pt.rsi14 <= extremeRsi ? "chart-dot--extreme" : "chart-dot--warn",
          }),
        );
      }
    }
    if (rsiCoords.length >= 2) {
      svg.append(svgEl("polyline", { points: rsiCoords.join(" "), class: "chart-rsi-line" }));
    }

    // X-Axis Ticks
    const tickCount = 5;
    for (let t = 0; t < tickCount; t++) {
      const idx = Math.round((t / (tickCount - 1)) * (series.length - 1));
      const x = xForIdx(idx);
      const tickLbl = svgEl("text", {
        x: x.toFixed(1),
        y: H - 8,
        "text-anchor": t === 0 ? "start" : t === tickCount - 1 ? "end" : "middle",
        class: "chart-axis-text",
      });
      tickLbl.textContent = formatMonthTick(series[idx].date);
      svg.append(tickLbl);
    }

    // Interactive Crosshair & Active Dots
    const crosshair = svgEl("line", { x1: 0, x2: 0, y1: topY0, y2: botY1, class: "chart-crosshair" });
    crosshair.style.display = "none";
    const activePriceDot = svgEl("circle", { cx: 0, cy: 0, r: "4", class: "chart-active-price" });
    activePriceDot.style.display = "none";
    const activeRsiDot = svgEl("circle", { cx: 0, cy: 0, r: "4", class: "chart-active-rsi" });
    activeRsiDot.style.display = "none";
    svg.append(crosshair, activePriceDot, activeRsiDot);

    const tooltip = document.createElement("div");
    tooltip.className = "chart-tooltip";
    tooltip.hidden = true;

    let activeIdx = series.length - 1;

    function updateHover(idx: number): void {
      activeIdx = Math.max(0, Math.min(series.length - 1, idx));
      const pt = series[activeIdx];
      const x = xForIdx(activeIdx);
      const py = yForPrice(pt.close);

      crosshair.setAttribute("x1", x.toFixed(1));
      crosshair.setAttribute("x2", x.toFixed(1));
      crosshair.style.display = "";

      activePriceDot.setAttribute("cx", x.toFixed(1));
      activePriceDot.setAttribute("cy", py.toFixed(1));
      activePriceDot.style.display = "";

      if (pt.rsi14 !== null) {
        activeRsiDot.setAttribute("cx", x.toFixed(1));
        activeRsiDot.setAttribute("cy", yForRsi(pt.rsi14).toFixed(1));
        activeRsiDot.style.display = "";
      } else {
        activeRsiDot.style.display = "none";
      }

      const dateEl = document.createElement("strong");
      dateEl.textContent = pt.date;
      const line1 = document.createElement("span");
      line1.textContent = `Close $${pt.close.toFixed(2)}${pt.sma200 !== null ? ` · SMA200 $${pt.sma200.toFixed(2)}` : ""}`;
      const line2 = document.createElement("span");
      line2.textContent =
        pt.rsi14 !== null
          ? `RSI(14) ${pt.rsi14.toFixed(2)}${pt.rsi14 <= extremeRsi ? " · EXTREME" : pt.rsi14 <= warnRsi ? " · WARN" : ""}`
          : "RSI(14) warming up";

      tooltip.replaceChildren(dateEl, line1, line2);
      tooltip.hidden = false;

      const pctX = (x / W) * 100;
      tooltip.style.left = pctX > 65 ? "auto" : `${pctX.toFixed(1)}%`;
      tooltip.style.right = pctX > 65 ? `${(100 - pctX).toFixed(1)}%` : "auto";
    }

    function hideHover(): void {
      crosshair.style.display = "none";
      activePriceDot.style.display = "none";
      activeRsiDot.style.display = "none";
      tooltip.hidden = true;
    }

    function handlePointer(clientX: number): void {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * W;
      const norm = Math.max(0, Math.min(1, (svgX - padL) / plotW));
      updateHover(Math.round(norm * (series.length - 1)));
    }

    svg.addEventListener("mousemove", (e) => handlePointer(e.clientX));
    svg.addEventListener("touchmove", (e) => {
      if (e.touches[0]) handlePointer(e.touches[0].clientX);
    }, { passive: true });
    svg.addEventListener("mouseleave", hideHover);
    svg.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        updateHover(activeIdx - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        updateHover(activeIdx + 1);
      } else if (e.key === "Escape") {
        hideHover();
      }
    });

    const legendItems: HTMLElement[] = [];
    for (const [cls, labelText] of [
      ["legend-swatch--price", "Close Price"],
      ["legend-swatch--sma", "SMA200"],
      ["legend-swatch--rsi", "RSI(14)"],
      ["legend-swatch--warn", `Warn ≤ ${warnRsi}`],
      ["legend-swatch--extreme", `Extreme ≤ ${extremeRsi}`],
    ] as const) {
      const item = document.createElement("span");
      item.className = "chart-legend__item";
      const swatch = document.createElement("span");
      swatch.className = `legend-swatch ${cls}`;
      const text = document.createElement("span");
      text.textContent = labelText;
      item.append(swatch, text);
      legendItems.push(item);
    }

    if (legendEl) {
      legendEl.replaceChildren(...legendItems);
    }

    wrapper.append(svg, tooltip);
    containerEl.replaceChildren(wrapper);
  }

  const unsubscribe = store.subscribe((_state, reason) => {
    if (reason === "snapshot" || reason === "symbol" || reason === "timeframe") {
      renderChart();
    }
  });

  renderTimeframes(store.getState().timeframe);

  return {
    destroy() {
      unsubscribe();
    },
  };
}
