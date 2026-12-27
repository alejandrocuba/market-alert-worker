import { describe, expect, it } from "vitest";
import { createStore } from "../src/state/store";

describe("web app store", () => {
  it("tracks selectedSymbol and timeframe updates", () => {
    const store = createStore("dark");
    expect(store.getState().selectedSymbol).toBe("VOO");
    expect(store.getState().timeframe).toBe("1Y");

    store.setSelectedSymbol("VEU");
    expect(store.getState().selectedSymbol).toBe("VEU");

    store.setTimeframe("5Y");
    expect(store.getState().timeframe).toBe("5Y");
  });
});
