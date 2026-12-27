import type { Regime, SnapshotV1, TickerSnapshot } from "@market-alerts/core";
import type { AppStore } from "../state/store";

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

  card.append(top, priceRow, metrics);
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
