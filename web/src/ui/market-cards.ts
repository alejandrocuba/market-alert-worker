import { computeIndicatorSeries, type Regime, type SnapshotV1, type TickerSnapshot } from "@market-alerts/core";
import type { AppStore } from "../state/store";

const SVG_NS = "http://www.w3.org/2000/svg";

export function formatRegimeBadge(regime: Regime): { label: string; className: string } {
  switch (regime) {
    case "OVERSOLD_EXTREME":
      return { label: "OVERSOLD EXTREME", className: "badge badge--extreme" };
    case "OVERSOLD_WARN":
      return { label: "OVERSOLD WARN", className: "badge badge--warn" };
    case "NORMAL":
      return { label: "NORMAL", className: "badge badge--normal" };
  }
}

function createMetricItem(label: string, value: string, extraBadge?: HTMLElement): HTMLElement {
  const item = document.createElement("div");
  item.className = "metric-item";

  const labelEl = document.createElement("span");
  labelEl.className = "metric-item__label";
  labelEl.textContent = label;

  const valueEl = document.createElement("span");
  valueEl.className = "metric-item__value";
  valueEl.textContent = value;

  if (extraBadge) {
    valueEl.append(extraBadge);
  }

  item.append(labelEl, valueEl);
  return item;
}

function createRsiSparkline(ticker: TickerSnapshot): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 180 34");
  svg.setAttribute("class", "sparkline-svg");
  svg.setAttribute("aria-hidden", "true");

  const series = computeIndicatorSeries(ticker.recentDates, ticker.recentCloses)
    .filter((pt): pt is typeof pt & { rsi14: number } => pt.rsi14 !== null)
    .slice(-30);

  if (series.length < 2) {
    return svg;
  }

  const width = 180;
  const height = 34;
  const padY = 4;
  const yForRsi = (rsi: number): number => {
    const clamped = Math.max(10, Math.min(90, rsi));
    return padY + ((90 - clamped) / 80) * (height - padY * 2);
  };

  // Subtle 35 Warn reference line
  const warnY = yForRsi(35);
  const refLine = document.createElementNS(SVG_NS, "line");
  refLine.setAttribute("x1", "0");
  refLine.setAttribute("x2", String(width));
  refLine.setAttribute("y1", warnY.toFixed(1));
  refLine.setAttribute("y2", warnY.toFixed(1));
  refLine.setAttribute("class", "sparkline-ref");
  svg.append(refLine);

  const coords = series.map((pt, idx) => {
    const x = (idx / (series.length - 1)) * (width - 6) + 3;
    const y = yForRsi(pt.rsi14);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const polyline = document.createElementNS(SVG_NS, "polyline");
  polyline.setAttribute("points", coords.join(" "));
  polyline.setAttribute("class", "sparkline-line");
  svg.append(polyline);

  const lastPt = series[series.length - 1];
  const lastX = width - 3;
  const lastY = yForRsi(lastPt.rsi14);
  const dot = document.createElementNS(SVG_NS, "circle");
  dot.setAttribute("cx", String(lastX));
  dot.setAttribute("cy", lastY.toFixed(1));
  dot.setAttribute("r", "2.8");
  dot.setAttribute(
    "class",
    lastPt.rsi14 <= 30
      ? "sparkline-dot sparkline-dot--extreme"
      : lastPt.rsi14 <= 35
        ? "sparkline-dot sparkline-dot--warn"
        : "sparkline-dot sparkline-dot--normal",
  );
  svg.append(dot);

  return svg;
}

function createTickerCard(
  ticker: TickerSnapshot,
  isSelected: boolean,
  onSelect: () => void,
): HTMLButtonElement {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "telemetry-card";
  card.setAttribute("role", "tab");
  card.setAttribute("aria-selected", String(isSelected));
  card.setAttribute("aria-controls", "expanded-chart-panel");
  card.setAttribute("aria-label", `${ticker.symbol} market telemetry`);
  card.addEventListener("click", onSelect);

  const top = document.createElement("div");
  top.className = "telemetry-card__top";

  const titleWrap = document.createElement("div");
  const symbolEl = document.createElement("h3");
  symbolEl.className = "telemetry-card__symbol";
  symbolEl.textContent = ticker.symbol;

  const nameEl = document.createElement("p");
  nameEl.className = "telemetry-card__name";
  nameEl.textContent = ticker.name;
  titleWrap.append(symbolEl, nameEl);

  const regimeMeta = formatRegimeBadge(ticker.regime);
  const regimeBadge = document.createElement("span");
  regimeBadge.className = regimeMeta.className;
  regimeBadge.textContent = regimeMeta.label;

  top.append(titleWrap, regimeBadge);

  const priceRow = document.createElement("div");
  priceRow.className = "telemetry-card__price-row";

  const priceEl = document.createElement("span");
  priceEl.className = "telemetry-card__price";
  priceEl.textContent = `$${ticker.lastClose.toFixed(2)}`;
  priceRow.append(priceEl);

  if (ticker.dailyChangePct !== null) {
    const changeEl = document.createElement("span");
    const sign = ticker.dailyChangePct >= 0 ? "+" : "";
    changeEl.className =
      ticker.dailyChangePct >= 0
        ? "telemetry-card__change telemetry-card__change--up"
        : "telemetry-card__change telemetry-card__change--down";
    changeEl.textContent = `${sign}${ticker.dailyChangePct.toFixed(2)}%`;
    priceRow.append(changeEl);
  }

  const metrics = document.createElement("div");
  metrics.className = "metrics-grid";

  const trendBadge = document.createElement("span");
  trendBadge.className =
    ticker.trend === "ABOVE"
      ? "badge badge--normal"
      : ticker.trend === "BELOW"
        ? "badge badge--warn"
        : "badge badge--neutral";
  trendBadge.textContent = ticker.trend ?? "N/A";

  metrics.append(
    createMetricItem("DD60", `${ticker.dd60Pct.toFixed(2)}%`),
    createMetricItem("DD52w", `${ticker.dd52wPct.toFixed(2)}%`),
    createMetricItem("RSI (14)", ticker.rsi14.toFixed(2)),
    createMetricItem(
      "SMA200",
      ticker.sma200 !== null ? `$${ticker.sma200.toFixed(2)}` : "N/A",
      trendBadge,
    ),
  );

  const sparkRow = document.createElement("div");
  sparkRow.className = "sparkline-row";

  const sparkLabel = document.createElement("span");
  sparkLabel.className = "sparkline-label";
  sparkLabel.textContent = "30d RSI(14)";
  sparkRow.append(sparkLabel, createRsiSparkline(ticker));

  const footerCue = document.createElement("div");
  footerCue.className = "telemetry-card__cue";
  footerCue.textContent = isSelected ? "Viewing chart below ↓" : "Inspect chart ↓";

  card.append(top, priceRow, metrics, sparkRow, footerCue);
  return card;
}

export function renderMarketCards(options: {
  containerEl: HTMLElement;
  asOfEl: HTMLElement | null;
  announcerEl: HTMLElement | null;
  snapshot: SnapshotV1;
  selectedSymbol: string;
  store: AppStore;
}): void {
  const { containerEl, asOfEl, announcerEl, snapshot, selectedSymbol, store } = options;
  containerEl.setAttribute("aria-busy", "false");

  if (asOfEl) {
    const firstDate = snapshot.tickers[0]?.asOfDate ?? "";
    asOfEl.textContent = firstDate ? `Market close: ${firstDate}` : "";
  }

  const cards = snapshot.tickers.map((ticker) =>
    createTickerCard(ticker, ticker.symbol === selectedSymbol, () => {
      store.setSelectedSymbol(ticker.symbol);
      if (announcerEl) {
        announcerEl.textContent = `Expanded chart switched to ${ticker.symbol}.`;
      }
    }),
  );
  containerEl.replaceChildren(...cards);
}
