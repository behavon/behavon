import { describe, expect, it, vi } from "vitest";
import { analyze, compare, validate, currentOnly } from "./mobility-analytics";
import { ALL, BLOCK, WORDS, type Columns, type Kernel } from "./mobility-types";

function trips(size = 4): Columns {
  const hour = new Uint32Array(size);
  return { hour, origin: hour, destination: hour, minutes: hour, fare: hour, meters: hour };
}
const ok: Kernel = {
  run(_, offset, length) {
    const stats = new Uint32Array(WORDS);
    stats[0] = length;
    stats[1] = length * 9999;
    stats[4] = offset ? 1 : 9;
    stats[5] = 9999;
    return stats;
  },
  dispose() {},
};
describe("dashboard query and benchmark", () => {
  it("merges block tails without overflowing a u32 fare or summing extrema", async () => {
    const n = BLOCK * 7 + 1;
    const result = await analyze(trips(n), ALL, "wasm", () => ok);
    expect(result.blocks).toBe(8);
    expect(result.stats.slice(0, 6)).toEqual([n, n * 9999, 0, 0, 1, 9999]);
  });
  it("drops a late result, including after disposal", () => {
    const gate = currentOnly();
    const first = gate.next();
    const second = gate.next();
    expect([gate.accept(first), gate.accept(second)]).toEqual([false, true]);
    gate.dispose();
    expect(gate.accept(second)).toBe(false);
  });
  it("does not publish a partial frame after cancellation", async () => {
    const dispose = vi.fn();
    let stopped = false;
    const delayed = { ...ok, dispose, run() { stopped = true; return new Uint32Array(WORDS); } };
    await expect(analyze(trips(), ALL, "webgpu", () => delayed, () => stopped)).rejects.toThrow(/cancel/i);
    expect(dispose).toHaveBeenCalledOnce();
  });
  it("distinguishes a failed backend from wrong totals and calls all paths", async () => {
    const broken = { ...ok, run() { return new Uint32Array(WORDS); } };
    const report = await compare(trips(), ALL, 2, b => {
      if (b === "webgpu") throw Error("no GPU");
      return b === "wasm" ? broken : ok;
    });
    expect(report.map(row => [row.backend, row.status])).toEqual([["js","reference"],["wasm","mismatch"],["webgpu","error"]]);
    expect(report[0].samples).toHaveLength(2);
    expect(report[2].error).toContain("no GPU");
  });
  it("rejects malformed and empty intervals", () => {
    for (const q of [{from: 24}, {zone: 16}, {period: 2}, {minMeters: 2,maxMeters: 1}, {to: NaN}]) {
      expect(() => validate({...ALL,...q})).toThrow();
    }
  });
});

it("overlaps two independent GPU slots, merges exact wide totals and consumes the tail once", async () => {
  const offsets: number[] = [];
  let live = 0, peak = 0;
  const kernel = { ...ok, async runBatch(_: Columns, offset: number, length: number) {
    offsets.push(offset);
    peak = Math.max(peak, ++live);
    await new Promise(resolve => setTimeout(resolve, offset ? 0 : 3));
    live--;
    const out = new Float64Array(WORDS);
    out[0] = length; out[3] = length * 50000; out[4] = offset ? 1 : 2;
    return out;
  } };
  const size = 6 * BLOCK + 1;
  const result = await analyze(trips(size), ALL, "webgpu", () => kernel);
  expect(offsets).toEqual([0, 3 * BLOCK, 6 * BLOCK]);
  expect(peak).toBe(2);
  expect(result.stats.slice(0,5)).toEqual([size,0,0,size*50000,1]);
});

it("scores only complete, correct full-length trials against provisional p95 goals", async () => {
  const { assessLatency } = await import("./mobility-analytics");
  const report = { backend:"webgpu",status:"match",initMs:1,samples:Array(34).fill(300) } as const;
  expect(assessLatency(10_000_000,report)).toBe("met");
  report.samples[33] = 301;
  expect(assessLatency(10_000_000,report)).toBe("met");
  report.samples[32] = 301;
  expect(assessLatency(10_000_000,report)).toBe("missed");
  expect(assessLatency(1_000_000,report)).toBe("missed");
  expect(assessLatency(100_000,report)).toBe("unmeasured");
  expect(assessLatency(10_000_000,{...report,samples:[1]})).toBe("unmeasured");
  expect(assessLatency(10_000_000,{...report,status:"mismatch"})).toBe("invalid");
  expect(assessLatency(10_000_000,{...report,status:"error"})).toBe("invalid");
});
