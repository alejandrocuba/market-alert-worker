import "./styles/layers.css";
import "./styles/reset.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/components.css";

import { fetchMarketSnapshot } from "./data/snapshot-client";
import { createStore } from "./state/store";
import { updateFooterMetadata } from "./ui/footer-meta";
import { renderMarketCards } from "./ui/market-cards";
import { mountOversoldChart } from "./ui/oversold-chart";
import { mountThemeToggle, readStoredTheme } from "./ui/theme-toggle";

function showLoadError(containerEl: HTMLElement, message: string, onRetry: () => void): void {
  const wrapper = document.createElement("div");
  const text = document.createElement("p");
  text.className = "status-feedback status-feedback--error";
  text.textContent = message;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "control-btn control-btn--sm";
  btn.textContent = "Retry";
  btn.addEventListener("click", onRetry);

  wrapper.append(text, btn);
  containerEl.replaceChildren(wrapper);
  containerEl.setAttribute("aria-busy", "false");
}

function bootstrap(): void {
  const cardsEl = document.getElementById("market-cards");
  const asOfEl = document.getElementById("snapshot-as-of");
  const chartContainerEl = document.getElementById("chart-container");
  const chartHeadingEl = document.getElementById("chart-heading");
  const chartSubtitleEl = document.getElementById("chart-subtitle");
  const legendEl = document.getElementById("chart-legend");
  const timeframeEl = document.getElementById("chart-timeframe");
  const announcerEl = document.getElementById("sr-announcer");
  const themeBtn = document.getElementById("theme-toggle");

  if (!cardsEl || !chartContainerEl || !(themeBtn instanceof HTMLButtonElement)) {
    return;
  }

  const store = createStore(readStoredTheme());

  mountThemeToggle({
    buttonEl: themeBtn,
    announcerEl,
    store,
  });

  mountOversoldChart({
    containerEl: chartContainerEl,
    headingEl: chartHeadingEl,
    subtitleEl: chartSubtitleEl,
    legendEl,
    timeframeEl,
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

  async function load(): Promise<void> {
    if (!cardsEl) return;
    cardsEl.setAttribute("aria-busy", "true");
    try {
      const snapshot = await fetchMarketSnapshot("./data/snapshot.json");
      store.setSnapshot(snapshot);
      updateFooterMetadata({
        copyrightYearEl: document.getElementById("copyright-year"),
        updatedTimeEl: document.getElementById("updated-time") as HTMLTimeElement | null,
        freshnessRelativeEl: document.getElementById("freshness-relative"),
        infoDetailEl: document.getElementById("source-info-detail"),
        snapshot,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to load market telemetry.";
      showLoadError(cardsEl, message, load);
    }
  }

  void load();
}

bootstrap();
