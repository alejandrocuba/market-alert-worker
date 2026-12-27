import type { PublicThresholds, SimulatorPreset } from "./types";

export const DEFAULT_THRESHOLDS: PublicThresholds = {
  warnDrawdownPct: -5,
  warnRsiMax: 35,
  extremeRsiMax: 30,
  extremeDrawdown252Pct: -10,
  rearmRsiMin: 45,
  rearmMinBusinessDays: 10,
  rearmDropPct: 2,
};

export const SIMULATOR_PRESETS: readonly SimulatorPreset[] = [
  {
    id: "default",
    name: "Worker Default",
    description: "Production thresholds configured in wrangler.jsonc.",
    config: {
      warnDrawdownPct: -5,
      warnRsiMax: 35,
      extremeRsiMax: 30,
      extremeDrawdown252Pct: -10,
      requireBelowSma200: false,
    },
  },
  {
    id: "conservative",
    name: "Conservative",
    description: "Deeper drawdowns and requires price below SMA200.",
    config: {
      warnDrawdownPct: -8,
      warnRsiMax: 30,
      extremeRsiMax: 25,
      extremeDrawdown252Pct: -15,
      requireBelowSma200: true,
    },
  },
  {
    id: "tactical",
    name: "Tactical",
    description: "Balanced momentum-pullback thresholds across trends.",
    config: {
      warnDrawdownPct: -5,
      warnRsiMax: 35,
      extremeRsiMax: 30,
      extremeDrawdown252Pct: -10,
      requireBelowSma200: false,
    },
  },
  {
    id: "contrarian",
    name: "Contrarian",
    description: "Early dip detection with higher RSI tolerance.",
    config: {
      warnDrawdownPct: -3,
      warnRsiMax: 40,
      extremeRsiMax: 32,
      extremeDrawdown252Pct: -8,
      requireBelowSma200: false,
    },
  },
];
