import { describe, expect, it } from "vitest";
import { createStore } from "../src/state/store";

describe("web app store", () => {
  it("applies presets and clamps extremeRsiMax <= warnRsiMax", () => {
    const store = createStore("dark");
    expect(store.getState().activePreset).toBe("default");

    store.applyPreset("conservative");
    expect(store.getState().activePreset).toBe("conservative");
    expect(store.getState().config.requireBelowSma200).toBe(true);
    expect(store.getState().config.warnDrawdownPct).toBe(-8);

    store.updateConfig({ warnRsiMax: 20, extremeRsiMax: 30 });
    expect(store.getState().activePreset).toBe("custom");
    expect(store.getState().config.extremeRsiMax).toBe(20);
  });

  it("clamps price shock percentage and resets cleanly", () => {
    const store = createStore("light");
    store.setPriceShockPct(-100);
    expect(store.getState().priceShockPct).toBe(-40);

    store.resetSimulator();
    expect(store.getState().priceShockPct).toBe(0);
    expect(store.getState().activePreset).toBe("default");
  });
});
