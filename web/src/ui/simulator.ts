import {
  SIMULATOR_PRESETS,
  simulateTickerScenario,
  type SimulatorConfig,
  type SnapshotV1,
} from "@market-alerts/core";
import { exportConfigToJson, importConfigFromFile } from "../data/config-io";
import type { AppStore } from "../state/store";
import { formatRegimeBadge } from "./market-cards";

interface SliderSpec {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  getValue: () => number;
  onChange: (value: number) => void;
}

function createSliderField(spec: SliderSpec): {
  root: HTMLElement;
  input: HTMLInputElement;
  output: HTMLOutputElement;
} {
  const root = document.createElement("div");
  root.className = "slider-field";

  const header = document.createElement("div");
  header.className = "slider-field__header";

  const label = document.createElement("label");
  label.className = "slider-field__label";
  label.htmlFor = spec.id;
  label.textContent = spec.label;

  const output = document.createElement("output");
  output.className = "slider-field__value";
  output.htmlFor = spec.id;
  output.textContent = `${spec.getValue()}${spec.unit}`;

  header.append(label, output);

  const input = document.createElement("input");
  input.id = spec.id;
  input.className = "slider-input";
  input.type = "range";
  input.min = String(spec.min);
  input.max = String(spec.max);
  input.step = String(spec.step);
  input.value = String(spec.getValue());

  input.addEventListener("input", () => {
    const value = Number(input.value);
    output.textContent = `${value}${spec.unit}`;
    spec.onChange(value);
  });

  root.append(header, input);
  return { root, input, output };
}

export function mountSimulator(options: {
  rootEl: HTMLElement;
  tabsEl: HTMLElement;
  announcerEl: HTMLElement | null;
  store: AppStore;
}): { destroy(): void } {
  const { rootEl, tabsEl, announcerEl, store } = options;

  let feedbackEl: HTMLParagraphElement | null = null;

  function announce(message: string): void {
    if (announcerEl) {
      announcerEl.textContent = message;
    }
  }

  function renderTabs(snapshot: SnapshotV1, selectedSymbol: string): void {
    const buttons = snapshot.tickers.map((ticker) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "segmented-btn";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(ticker.symbol === selectedSymbol));
      btn.textContent = ticker.symbol;
      btn.addEventListener("click", () => {
        store.setSelectedSymbol(ticker.symbol);
        announce(`Simulator switched to ${ticker.symbol}.`);
      });
      return btn;
    });
    tabsEl.replaceChildren(...buttons);
  }

  function buildEvaluationPanel(): {
    panel: HTMLElement;
    update: (snapshot: SnapshotV1) => void;
  } {
    const panel = document.createElement("div");
    panel.className = "evaluation-panel";

    const header = document.createElement("div");
    header.className = "eval-header";

    const title = document.createElement("h3");
    title.className = "eval-title";
    title.textContent = "Simulated Evaluation";

    const regimeBadge = document.createElement("span");
    header.append(title, regimeBadge);

    const metricsGrid = document.createElement("div");
    metricsGrid.className = "metrics-grid";

    const rulesBox = document.createElement("div");
    rulesBox.className = "eval-rules";

    panel.append(header, metricsGrid, rulesBox);

    function createEvalMetric(label: string, value: string, badge?: HTMLElement): HTMLElement {
      const item = document.createElement("div");
      item.className = "metric-item";

      const l = document.createElement("span");
      l.className = "metric-item__label";
      l.textContent = label;

      const v = document.createElement("span");
      v.className = "metric-item__value";
      v.textContent = value;
      if (badge) v.append(badge);

      item.append(l, v);
      return item;
    }

    function update(snapshot: SnapshotV1): void {
      const state = store.getState();
      const ticker =
        snapshot.tickers.find((t) => t.symbol === state.selectedSymbol) ?? snapshot.tickers[0];
      if (!ticker) return;

      const scenario = simulateTickerScenario(ticker, state.config, state.priceShockPct);
      const badgeMeta = formatRegimeBadge(scenario.regime);
      regimeBadge.className = badgeMeta.className;
      regimeBadge.textContent = badgeMeta.label;

      const trendBadge = document.createElement("span");
      trendBadge.className =
        scenario.trend === "ABOVE"
          ? "badge badge--normal"
          : scenario.trend === "BELOW"
            ? "badge badge--warn"
            : "badge badge--neutral";
      trendBadge.textContent = scenario.trend ?? "N/A";

      metricsGrid.replaceChildren(
        createEvalMetric("Simulated Price", `$${scenario.simulatedPrice.toFixed(2)}`),
        createEvalMetric("Priority", scenario.priority.toUpperCase()),
        createEvalMetric("RSI (14)", scenario.rsi14.toFixed(2)),
        createEvalMetric("DD60 / DD52w", `${scenario.dd60Pct.toFixed(2)}% / ${scenario.dd52wPct.toFixed(2)}%`),
        createEvalMetric(
          "SMA200",
          scenario.sma200 !== null ? `$${scenario.sma200.toFixed(2)}` : "N/A",
          trendBadge,
        ),
      );

      const ruleNodes: HTMLElement[] = [];
      if (scenario.triggeredRules.length === 0) {
        const p = document.createElement("p");
        p.textContent = "No alert thresholds breached under this configuration.";
        ruleNodes.push(p);
      } else {
        for (const rule of scenario.triggeredRules) {
          const item = document.createElement("p");
          item.className = "eval-rule-item";
          item.textContent = `• ${rule}`;
          ruleNodes.push(item);
        }
      }
      rulesBox.replaceChildren(...ruleNodes);
    }

    return { panel, update };
  }

  function renderFull(snapshot: SnapshotV1) {
    const state = store.getState();
    renderTabs(snapshot, state.selectedSymbol);

    const controlsPanel = document.createElement("div");
    controlsPanel.className = "simulator-panel";

    // Presets
    const presetRow = document.createElement("div");
    presetRow.className = "preset-row";
    presetRow.setAttribute("role", "group");
    presetRow.setAttribute("aria-label", "Threshold presets");

    const presetButtons = SIMULATOR_PRESETS.map((preset) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn";
      btn.title = preset.description;
      btn.setAttribute("aria-pressed", String(state.activePreset === preset.id));
      btn.textContent = preset.name;
      btn.addEventListener("click", () => {
        store.applyPreset(preset.id);
        announce(`${preset.name} preset applied.`);
      });
      return { id: preset.id, btn };
    });
    presetRow.append(...presetButtons.map((item) => item.btn));

    // Sliders
    const sliderList = document.createElement("div");
    sliderList.className = "slider-list";

    const shockSlider = createSliderField({
      id: "sim-shock",
      label: "Simulated Price Shock",
      min: -25,
      max: 10,
      step: 0.5,
      unit: "%",
      getValue: () => store.getState().priceShockPct,
      onChange: (val) => store.setPriceShockPct(val),
    });

    const warnDdSlider = createSliderField({
      id: "sim-warn-dd",
      label: "Warn DD60 Threshold",
      min: -20,
      max: -1,
      step: 0.5,
      unit: "%",
      getValue: () => store.getState().config.warnDrawdownPct,
      onChange: (val) => store.updateConfig({ warnDrawdownPct: val }),
    });

    const warnRsiSlider = createSliderField({
      id: "sim-warn-rsi",
      label: "Warn RSI(14) Max",
      min: 20,
      max: 50,
      step: 1,
      unit: "",
      getValue: () => store.getState().config.warnRsiMax,
      onChange: (val) => store.updateConfig({ warnRsiMax: val }),
    });

    const extremeRsiSlider = createSliderField({
      id: "sim-extreme-rsi",
      label: "Extreme RSI(14) Max",
      min: 15,
      max: 45,
      step: 1,
      unit: "",
      getValue: () => store.getState().config.extremeRsiMax,
      onChange: (val) => store.updateConfig({ extremeRsiMax: val }),
    });

    const extremeDdSlider = createSliderField({
      id: "sim-extreme-dd252",
      label: "Extreme DD52w Threshold",
      min: -30,
      max: -3,
      step: 0.5,
      unit: "%",
      getValue: () => store.getState().config.extremeDrawdown252Pct,
      onChange: (val) => store.updateConfig({ extremeDrawdown252Pct: val }),
    });

    sliderList.append(
      shockSlider.root,
      warnDdSlider.root,
      warnRsiSlider.root,
      extremeRsiSlider.root,
      extremeDdSlider.root,
    );

    // Require below SMA200 toggle
    const smaLabel = document.createElement("label");
    smaLabel.className = "checkbox-field";
    const smaCheckbox = document.createElement("input");
    smaCheckbox.type = "checkbox";
    smaCheckbox.className = "checkbox-input";
    smaCheckbox.checked = state.config.requireBelowSma200;
    smaCheckbox.addEventListener("change", () => {
      store.updateConfig({ requireBelowSma200: smaCheckbox.checked });
    });
    const smaText = document.createElement("span");
    smaText.textContent = "Require price below SMA200 to trigger alerts";
    smaLabel.append(smaCheckbox, smaText);

    // Import / Export / Reset actions
    const actionsRow = document.createElement("div");
    actionsRow.className = "config-actions";

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "control-btn control-btn--sm";
    exportBtn.textContent = "Export JSON";
    exportBtn.addEventListener("click", () => {
      exportConfigToJson(store.getState().config);
      announce("Simulator configuration exported as JSON.");
    });

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "application/json,.json";
    fileInput.className = "visually-hidden";
    fileInput.setAttribute("aria-label", "Import simulator configuration JSON");

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "control-btn control-btn--sm";
    importBtn.textContent = "Import JSON";
    importBtn.addEventListener("click", () => fileInput.click());

    feedbackEl = document.createElement("p");
    feedbackEl.className = "status-feedback";
    feedbackEl.hidden = true;

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (!file) return;
      try {
        const imported: SimulatorConfig = await importConfigFromFile(file);
        store.importConfig(imported);
        if (feedbackEl) {
          feedbackEl.hidden = true;
          feedbackEl.textContent = "";
        }
        announce("Configuration JSON imported.");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to import configuration.";
        if (feedbackEl) {
          feedbackEl.className = "status-feedback status-feedback--error";
          feedbackEl.textContent = msg;
          feedbackEl.hidden = false;
        }
        announce(msg);
      }
    });

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "control-btn control-btn--sm";
    resetBtn.textContent = "Reset";
    resetBtn.addEventListener("click", () => {
      store.resetSimulator();
      if (feedbackEl) feedbackEl.hidden = true;
      announce("Simulator reset to Worker defaults.");
    });

    actionsRow.append(exportBtn, importBtn, fileInput, resetBtn);
    controlsPanel.append(presetRow, sliderList, smaLabel, actionsRow, feedbackEl);

    const evaluation = buildEvaluationPanel();
    evaluation.update(snapshot);

    rootEl.replaceChildren(controlsPanel, evaluation.panel);

    return {
      syncInputs(nextState: ReturnType<AppStore["getState"]>) {
        for (const item of presetButtons) {
          item.btn.setAttribute("aria-pressed", String(nextState.activePreset === item.id));
        }
        shockSlider.input.value = String(nextState.priceShockPct);
        shockSlider.output.textContent = `${nextState.priceShockPct}%`;
        warnDdSlider.input.value = String(nextState.config.warnDrawdownPct);
        warnDdSlider.output.textContent = `${nextState.config.warnDrawdownPct}%`;
        warnRsiSlider.input.value = String(nextState.config.warnRsiMax);
        warnRsiSlider.output.textContent = String(nextState.config.warnRsiMax);
        extremeRsiSlider.input.value = String(nextState.config.extremeRsiMax);
        extremeRsiSlider.output.textContent = String(nextState.config.extremeRsiMax);
        extremeDdSlider.input.value = String(nextState.config.extremeDrawdown252Pct);
        extremeDdSlider.output.textContent = `${nextState.config.extremeDrawdown252Pct}%`;
        smaCheckbox.checked = nextState.config.requireBelowSma200;

        if (nextState.snapshot) {
          renderTabs(nextState.snapshot, nextState.selectedSymbol);
          evaluation.update(nextState.snapshot);
        }
      },
    };
  }

  let viewControls: ReturnType<typeof renderFull> | null = null;

  const unsubscribe = store.subscribe((state, reason) => {
    if (!state.snapshot) return;
    if (reason === "snapshot" || !viewControls) {
      viewControls = renderFull(state.snapshot);
      return;
    }
    if (reason === "symbol" || reason === "config" || reason === "shock") {
      viewControls.syncInputs(state);
    }
  });

  return {
    destroy() {
      unsubscribe();
    },
  };
}
