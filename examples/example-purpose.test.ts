import { describe, expect, it } from "vitest";
import { CASE_CATALOG } from "./catalog";
import { getExamplePurpose } from "./example-purpose";

describe("primary example purposes", () => {
  it("requires an explicit supported purpose for every catalog ID", () => {
    for (const entry of CASE_CATALOG) {
      expect(["api", "integration", "problem-solving", "architecture", "verification"]).toContain(getExamplePurpose(entry.id));
    }
  });
  it.each([
    ["basic-selection", "api"],
    ["selection-totals", "integration"],
    ["reflective-interpreter", "architecture"],
    ["mobility-analytics", "problem-solving"],
    ["selection-observatory", "verification"],
    ["analytics-benchmark", "verification"],
  ])("classifies %s independently of difficulty", (id, purpose) => {
    expect(getExamplePurpose(id)).toBe(purpose);
  });
  it("rejects an unclassified ID, including inherited object keys", () => {
    expect(() => getExamplePurpose("unregistered-example")).toThrow(/purpose/i);
    expect(() => getExamplePurpose("toString")).toThrow(/purpose/i);
  });
});
