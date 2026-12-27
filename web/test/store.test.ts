import { describe, expect, it } from "vitest";
import { createStore } from "../src/state/store";

describe("web app store", () => {
  it("tracks selectedSymbol and timeframe updates", () => {
    const store = createStore("dark");
    expect(store.getState().selectedSymbol).toBe("VOO");
    expect(store.getState().timeframe).toBe("6M");

    store.setSelectedSymbol("VEU");
    expect(store.getState().selectedSymbol).toBe("VEU");

    store.setTimeframe("1Y");
    expect(store.getState().timeframe).toBe("1Y");
  });
});
