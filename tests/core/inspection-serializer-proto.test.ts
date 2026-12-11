import { describe, expect, it } from "vitest";
import { serializeInspectionValue } from "behavon/inspector";

describe("own __proto__ keys in serialization (BUG-143)", () => {
  it("does not let a skipped own __proto__ key use up maxEntries, and counts it as hidden", () => {
    const value = JSON.parse('{"__proto__":1,"a":1,"b":2}') as Record<string, unknown>;
    expect(Object.keys(value)).toHaveLength(3);
    const result = serializeInspectionValue(value, { maxEntries: 2 }) as Record<string, unknown>;
    const shown = Object.keys(result).filter((key) => key !== "__behavonTruncatedKeys__");
    expect(shown).toEqual(["a", "b"]);
    expect(shown.length + (result.__behavonTruncatedKeys__ as number)).toBe(3);
    expect(Object.prototype.hasOwnProperty.call(result, "__proto__")).toBe(false);
  });

  it("keeps an object without __proto__ unchanged", () => {
    expect(serializeInspectionValue({ a: 1, b: 2, c: 3 }, { maxEntries: 2 })).toEqual({ a: 1, b: 2, __behavonTruncatedKeys__: 1 });
    expect(serializeInspectionValue({ a: 1, b: 2 }, { maxEntries: 2 })).toEqual({ a: 1, b: 2 });
  });
});
