import type { SnapshotV1 } from "@market-alerts/core";

export type ThemeMode = "dark" | "light";
export type ChartTimeframe = "6M" | "1Y" | "5Y";

export interface AppState {
  theme: ThemeMode;
  snapshot: SnapshotV1 | null;
  selectedSymbol: string;
  timeframe: ChartTimeframe;
}

export type StateChangeReason = "theme" | "snapshot" | "symbol" | "timeframe";

type Listener = (state: AppState, reason: StateChangeReason) => void;

export interface AppStore {
  getState(): AppState;
  subscribe(listener: Listener): () => void;
  setTheme(theme: ThemeMode): void;
  setSnapshot(snapshot: SnapshotV1): void;
  setSelectedSymbol(symbol: string): void;
  setTimeframe(timeframe: ChartTimeframe): void;
}

export function createStore(initialTheme: ThemeMode = "dark"): AppStore {
  let state: AppState = {
    theme: initialTheme,
    snapshot: null,
    selectedSymbol: "VOO",
    timeframe: "6M",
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
    setTimeframe(timeframe) {
      if (state.timeframe === timeframe) return;
      state = { ...state, timeframe };
      emit("timeframe");
    },
  };
}
