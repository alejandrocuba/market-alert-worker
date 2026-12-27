import { describe, expect, it } from "vitest";
import { importConfigFromFile } from "../src/data/config-io";

describe("config JSON import validation", () => {
  it("accepts valid simulator configuration and strips unknown properties", async () => {
    const payload = JSON.stringify({
      warnDrawdownPct: -6,
      warnRsiMax: 34,
      extremeRsiMax: 28,
      extremeDrawdown252Pct: -12,
      requireBelowSma200: true,
      injectedField: "ignore-me",
    });
    const file = new File([payload], "config.json", { type: "application/json" });

    const config = await importConfigFromFile(file);
    expect(config).toEqual({
      warnDrawdownPct: -6,
      warnRsiMax: 34,
      extremeRsiMax: 28,
      extremeDrawdown252Pct: -12,
      requireBelowSma200: true,
    });
    expect("injectedField" in config).toBe(false);
  });

  it("rejects oversized files, malformed JSON, and out-of-range thresholds", async () => {
    const bigBlob = new File(["x".repeat(65 * 1024)], "big.json", { type: "application/json" });
    await expect(importConfigFromFile(bigBlob)).rejects.toThrow(/64 KB/);

    const badJson = new File(["{bad"], "bad.json", { type: "application/json" });
    await expect(importConfigFromFile(badJson)).rejects.toThrow(/Invalid JSON/);

    const invalidRange = new File(
      [
        JSON.stringify({
          warnDrawdownPct: -5,
          warnRsiMax: 25,
          extremeRsiMax: 35,
          extremeDrawdown252Pct: -10,
          requireBelowSma200: false,
        }),
      ],
      "invalid.json",
      { type: "application/json" },
    );
    await expect(importConfigFromFile(invalidRange)).rejects.toThrow(/extremeRsiMax/);
  });
});
