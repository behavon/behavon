import { describe, expect, it } from "vitest";
import { compareR0R1 } from "./compare";

describe("compareR0R1", () => {
  it.each(["array", "label", "row"] as const)("%s: R1 publishes the baseline state on every Tick of one day", async (strategy) => {
    const result = await compareR0R1(strategy, 1);
    expect(result.ticks).toBe(24);
    expect(result.mismatchTick).toBeUndefined();
    expect(result.violations).toEqual([]);
    expect(result.published).toBe(24);
    expect(result.digest).toMatch(/^[0-9a-f]{16}$/);
  });

  it("gives the result the demo guide describes for the default three days, the same digest in every layout", async () => {
    const results = [];
    for (const strategy of ["array", "label", "row"] as const) results.push(await compareR0R1(strategy, 3));
    for (const result of results) {
      expect(result.ticks).toBe(72);
      expect(result.mismatchTick).toBeUndefined();
      expect(result.violations).toEqual([]);
      expect(result.published).toBe(72);
    }
    expect(new Set(results.map((result) => result.digest)).size).toBe(1);
  });
});
