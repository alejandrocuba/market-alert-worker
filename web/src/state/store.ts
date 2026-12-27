import {
  SIMULATOR_PRESETS,
  type SimulatorConfig,
  type SimulatorPresetId,
  type SnapshotV1,
} from "@market-alerts/core";

export type ThemeMode = "dark" | "light";

export interface AppState {
  theme: ThemeMode;
  snapshot: SnapshotV1 | null;
  selectedSymbol: string;
  activePreset: SimulatorPresetId | "custom";
  config: SimulatorConfig;
  priceShockPct: number;
}

export type StateChangeReason = "theme" | "snapshot" | "symbol" | "config" | "shock";

type Listener = (state: AppState, reason: StateChangeReason) => void;

const DEFAULT_CONFIG: SimulatorConfig = { ...SIMULATOR_PRESETS[0].config };

export interface AppStore {
  getState(): AppState;
  subscribe(listener: Listener): () => void;
  setTheme(theme: ThemeMode): void;
  setSnapshot(snapshot: SnapshotV1): void;
  setSelectedSymbol(symbol: string): void;
  applyPreset(presetId: SimulatorPresetId): void;
  updateConfig(partial: Partial<SimulatorConfig>): void;
  setPriceShockPct(shockPct: number): void;
  importConfig(config: SimulatorConfig): void;
  resetSimulator(): void;
}

export function createStore(initialTheme: ThemeMode = "dark"): AppStore {
  let state: AppState = {
    theme: initialTheme,
    snapshot: null,
    selectedSymbol: "VOO",
    activePreset: "default",
    config: { ...DEFAULT_CONFIG },
    priceShockPct: 0,
  };

  const listeners = new Set<Listener>();

  function emit(reason: StateChangeReason): void {
    for (const listener of listeners) {
      listener(state, reason);
    }
  }

  return {
    getState() {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setTheme(theme) {
      if (state.theme === theme) return;
      state = { ...state, theme };
      emit("theme");
    },
    setSnapshot(snapshot) {
      const firstSymbol = snapshot.tickers[0]?.symbol ?? "VOO";
      const hasSelected = snapshot.tickers.some((t) => t.symbol === state.selectedSymbol);
      state = {
        ...state,
        snapshot,
        selectedSymbol: hasSelected ? state.selectedSymbol : firstSymbol,
      };
      emit("snapshot");
    },
    setSelectedSymbol(symbol) {
      if (state.selectedSymbol === symbol) return;
      state = { ...state, selectedSymbol: symbol };
      emit("symbol");
    },
    applyPreset(presetId) {
      const preset = SIMULATOR_PRESETS.find((item) => item.id === presetId);
      if (!preset) return;
      state = {
        ...state,
        activePreset: preset.id,
        config: { ...preset.config },
      };
      emit("config");
    },
    updateConfig(partial) {
      const next: SimulatorConfig = {
        ...state.config,
        ...partial,
      };
      if (next.extremeRsiMax > next.warnRsiMax) {
        next.extremeRsiMax = next.warnRsiMax;
      }
      state = {
        ...state,
        activePreset: "custom",
        config: next,
      };
      emit("config");
    },
    setPriceShockPct(shockPct) {
      const clamped = Math.max(-40, Math.min(20, shockPct));
      state = { ...state, priceShockPct: clamped };
      emit("shock");
    },
    importConfig(config) {
      state = {
        ...state,
        activePreset: "custom",
        config: { ...config },
      };
      emit("config");
    },
    resetSimulator() {
      state = {
        ...state,
        activePreset: "default",
        config: { ...DEFAULT_CONFIG },
        priceShockPct: 0,
      };
      emit("config");
    },
  };
}
