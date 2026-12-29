import { expect, it } from "vitest";
import { parseBlockCount } from "../src/connection-guard.js";

it("BUG-244: accepts inclusive boundaries and explains invalid block counts", () => {
  for (const value of [1, "1", 1_000_000, "1000000"]) {
    expect(parseBlockCount(value, "count")).toBe(Number(value));
  }
  for (const value of [0, "0", 1.5, "1.5", 1_000_001, "1000001"]) {
    expect(() => parseBlockCount(value, "count")).toThrow(/1.*1,000,000/);
  }
});
