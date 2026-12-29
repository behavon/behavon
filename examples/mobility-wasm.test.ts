import { describe, expect, it, vi } from "vitest";
import { ALL, BLOCK, WORDS, type Columns } from "./mobility-types";
import { createWasm } from "./mobility-wasm";
import { createJs } from "./mobility-data";
import { analyze } from "./mobility-analytics";

function columns(rows: number[][]): Columns {
  return Object.fromEntries(["hour", "origin", "destination", "fare", "minutes", "meters"].map((key, i) =>
    [key, Uint32Array.from(rows.map(row => row[i]))])) as Columns;
}

describe("mobility WASM SIMD", () => {
  it.each(["js", "wasm"] as const)("merges %s blocks and a three-lane tail into exact wide totals", async backend => {
    // Two full blocks plus three rows; sentinels outside the views must not leak in.
    const raw = columns([[0, 0, 0, 1, 1, 1]]);
    const data = Object.fromEntries(Object.entries(raw).map(([key, sentinel]) => {
      const column = new Uint32Array(131077);
      const value = { hour: 1343, origin: 15, destination: 2, fare: 9999, minutes: 120, meters: 50000 }[key]!;
      column.fill(value, 1, 131076);
      column[0] = sentinel[0]; column[131076] = sentinel[0];
      return [key, column.subarray(1, 131076)];
    })) as Columns;
    const expected = Array(WORDS).fill(0);
    expected.splice(0, 6, 131075, 1310618925, 15729000, 6553750000, 9999, 9999);
    for (const index of [21, 189, 432, 455, 457]) expected[index] = 131075;
    const result = await analyze(data, ALL, backend, () => backend === "wasm" ? createWasm() : createJs());
    expect(result.backend).toBe(backend);
    expect(result.blocks).toBe(3);
    expect(result.stats).toEqual(expected);
    expect(data.fare[0]).toBe(9999);
    expect(data.fare.at(-1)).toBe(9999);
  });
  it("filters SIMD lanes and masked tails, respecting offset and all query boundaries", async () => {
    const kernel = await createWasm();
    const data = columns([
      [680, 2, 15, 9999, 120, 200], // outside requested slice
      [680, 2, 15, 1000, 10, 200], // current, hour 8, match
      [681, 2, 3, 2000, 20, 400], // current, hour 9, match
      [682, 2, 3, 9000, 30, 300], // exclusive hour end
      [680, 3, 3, 9000, 30, 300], // wrong origin
      [8, 2, 3, 9000, 30, 300], // wrong period
      [680, 2, 3, 9000, 30, 199], // below distance
      [680, 2, 3, 9000, 30, 401], // above distance
      [680, 2, 15, 3000, 30, 300], // second SIMD group
      [681, 2, 3, 4000, 40, 300], // scalar tail
    ]);
    const result = await kernel.run(data, 1, 9, { zone: 2, from: 8, to: 10, period: 1, minMeters: 200, maxMeters: 400 });
    const expected = new Uint32Array(WORDS);
    expected.set([4, 10000, 100, 1200, 1000, 4000]);
    expected[8] = 4; expected[30] = 2; expected[31] = 2;
    expected[237] = 2; expected[225] = 2;
    expected[447] = 1; expected[448] = 1; expected[449] = 1; expected[450] = 1;
    expected[457] = 4;
    expect(result).toEqual(expected);
    const empty = await kernel.run(data, 0, 0, ALL);
    expect(empty[0]).toBe(0); expect(empty[4]).toBe(0xffffffff);
    expect(empty).toBe(result); // fixed output workspace is reused
    expect(empty.buffer.byteLength).toBeLessThanOrEqual(16 * 1024 * 1024);
    kernel.dispose();
    expect(() => kernel.run(data, 0, 1, ALL)).toThrow();
  });

  it("uses view byte offsets and preserves calendar, OD and fare histogram boundaries", async () => {
    const kernel = await createWasm();
    const raw = columns([
      [999, 9, 9, 9999, 1, 1],
      [0, 0, 0, 0, 1, 1], [23, 1, 1, 999, 2, 2],
      [24, 2, 2, 1000, 3, 3], [167, 3, 3, 1999, 4, 4],
      [168, 4, 4, 2000, 5, 5], [671, 5, 5, 2999, 6, 6],
      [672, 6, 6, 9000, 7, 7], [1343, 7, 7, 9999, 8, 8],
    ]);
    const data = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v.subarray(1)])) as Columns;
    const expected = new Uint32Array(WORDS);
    expected.set([8, 27996, 36, 36, 0, 9999]);
    for (const index of [6, 7, 8, 9, 10, 11, 12, 13, 45, 46, 190, 207, 224, 241, 258, 275, 292, 309]) expected[index] = 1;
    expected[22] = 3; expected[189] = 3;
    expected[446] = 2; expected[447] = 2; expected[448] = 2; expected[455] = 2;
    expected[456] = 6; expected[457] = 2;
    expect(await kernel.run(data, 0, 8, ALL)).toEqual(expected);
    const previous = await kernel.run(data, 0, 8, { ...ALL, period: 0 });
    expect(Array.from(previous.slice(0, 6))).toEqual([6, 8997, 21, 21, 0, 2999]);
    const missing = await kernel.run(data, 0, 8, { ...ALL, zone: 15 });
    expect(Array.from(missing.slice(0, 6))).toEqual([0, 0, 0, 0, 0xffffffff, 0]);
    expect(Array.from(missing.slice(6)).every(n => n === 0)).toBe(true);
    const other = await createWasm();
    kernel.dispose(); kernel.dispose();
    expect((await other.run(data, 0, 1, ALL))[0]).toBe(1);
    expect(raw.fare[0]).toBe(9999);
    other.dispose();
  });

  it("propagates unavailable WASM instead of silently reporting a JS result", () => {
    vi.stubGlobal("WebAssembly", undefined);
    try { expect(() => createWasm()).toThrow(); }
    finally { vi.unstubAllGlobals(); }
  });

  it.each([1, 3, 4, 5, BLOCK - 1, BLOCK])("counts and sums %i identical rows exactly without growing memory", async length => {
    const kernel = await createWasm();
    const data: Columns = {
      hour: new Uint32Array(length).fill(1343), origin: new Uint32Array(length).fill(15),
      destination: new Uint32Array(length).fill(15), fare: new Uint32Array(length).fill(9999),
      minutes: new Uint32Array(length).fill(120), meters: new Uint32Array(length).fill(50000),
    };
    const result = await kernel.run(data, 0, length, ALL);
    const workspace = result.buffer;
    expect(Array.from(result.slice(0, 6))).toEqual([length, length * 9999, length * 120, length * 50000, 9999, 9999]);
    for (const index of [21, 189, 445, 455, 457]) expect(result[index]).toBe(length);
    expect(Array.from(await kernel.run(data, 0, 1, ALL)).slice(0, 6)).toEqual([1, 9999, 120, 50000, 9999, 9999]);
    expect(result.buffer).toBe(workspace);
    expect(workspace.byteLength).toBe(1_638_400);
    expect(() => kernel.run(data, 0, BLOCK + 1, ALL)).toThrow();
    expect(() => kernel.run(data, -1, 1, ALL)).toThrow();
    expect(() => kernel.run(data, 0, 0.5, ALL)).toThrow();
    expect(() => kernel.run(data, length, 1, ALL)).toThrow();
    kernel.dispose();
  });
});
