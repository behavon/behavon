import { describe, expect, it } from "vitest";
import { digest, violations } from "./checks";
import { createR0 } from "./r0";
import { createR1, restoreR1, type FlushMode, type HeldLayout, type Strategy } from "./r1";
import { smallParams } from "./scales";
import { buildMap } from "./world";

const variants: readonly (readonly [Strategy, FlushMode, HeldLayout])[] = [
  ["array", "auto", "flat"], ["array", "index", "flat"], ["array", "root", "flat"], ["array", "auto", "rows"], ["array", "auto", "boxes"],
  ["label", "root", "flat"], ["row", "auto", "flat"],
];

describe("R1 on the public API", () => {
  it.each(variants)("%s/%s/%s: the published state equals the baseline on every Tick", async (strategy, flush, held) => {
    const r0 = createR0(smallParams);
    const r1 = createR1(smallParams, { strategy, flush, held });
    const map = buildMap(smallParams);
    try {
      expect(digest(r1.read().stores, r1.read().stockRow)).toBe(digest(r0.stores, r0.stockRow));
      const days = strategy === "array" && flush === "auto" ? 45 : 12;
      for (let t = 1; t <= 24 * days; t += 1) {
        r0.tick();
        const frame = await r1.tick();
        if (frame === undefined) throw new Error("The Tick was refused");
        expect(frame.tick).toBe(t);
        // One publication per Tick: a consumer never sees a state between two Ticks.
        expect(r1.published).toBe(t);
        if (digest(frame.stores, frame.stockRow) !== digest(r0.stores, r0.stockRow)) {
          throw new Error(`Tick ${t}: the published state differs from the baseline`);
        }
        if (t % 24 === 0 || t < 30) {
          const found = violations(smallParams, map, frame.stores, frame.stockRow);
          if (found.length > 0) throw new Error(`Tick ${t}: ${found.join("; ")}`);
        }
      }
    } finally {
      r1.dispose();
    }
  });

  it("continues from a restored save with the same state on every later Tick", async () => {
    const original = createR1(smallParams);
    let restored: ReturnType<typeof restoreR1> | undefined;
    try {
      for (let t = 0; t < 24 * 35 + 7; t += 1) await original.tick();
      restored = restoreR1(original.save());
      for (let t = 0; t < 24 * 4; t += 1) {
        const a = await original.tick();
        const b = await restored.tick();
        expect(digest(b!.stores, b!.stockRow)).toBe(digest(a!.stores, a!.stockRow));
      }
    } finally {
      original.dispose();
      restored?.dispose();
    }
  });
});
