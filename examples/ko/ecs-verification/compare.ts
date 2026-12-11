// Runs the baseline R0 and the Behavon implementation R1 of the verification workload side by side on
// the small world and compares them on every Tick, as r1.test.ts does. The screen calls this function
// and shows what it returns.
import { digest, violations } from "../../ecs-verification/checks";
import { createR0 } from "../../ecs-verification/r0";
import { createR1, type Strategy } from "../../ecs-verification/r1";
import { smallParams } from "../../ecs-verification/scales";
import { DAY, buildMap } from "../../ecs-verification/world";

export interface ComparisonResult {
  readonly strategy: Strategy;
  /** Ticks compared. */
  readonly ticks: number;
  /** First Tick whose published state differed from the baseline, if any. */
  readonly mismatchTick: number | undefined;
  /** Violated correctness conditions, checked once a day on the published state. */
  readonly violations: readonly string[];
  /** Frames R1 published; one per Tick when every Tick is confirmed on its own. */
  readonly published: number;
  /** Digest of the last published state. */
  readonly digest: string;
  readonly elapsedMs: number;
}

export async function compareR0R1(strategy: Strategy, days: number): Promise<ComparisonResult> {
  const startedAt = performance.now();
  const r0 = createR0(smallParams);
  const r1 = createR1(smallParams, { strategy });
  const map = buildMap(smallParams);
  let mismatchTick: number | undefined;
  const found: string[] = [];
  let ticks = 0;
  try {
    for (let t = 1; t <= DAY * days; t += 1) {
      r0.tick();
      const frame = await r1.tick();
      if (frame === undefined) throw new Error("The Tick was refused");
      ticks = t;
      if (digest(frame.stores, frame.stockRow) !== digest(r0.stores, r0.stockRow)) {
        mismatchTick = t;
        break;
      }
      if (t % DAY === 0) {
        found.push(...violations(smallParams, map, frame.stores, frame.stockRow).map((text) => `Tick ${t}: ${text}`));
        if (found.length > 0) break;
      }
    }
    const last = r1.read();
    return {
      strategy,
      ticks,
      mismatchTick,
      violations: found,
      published: r1.published,
      digest: digest(last.stores, last.stockRow),
      elapsedMs: performance.now() - startedAt,
    };
  } finally {
    r1.dispose();
  }
}
