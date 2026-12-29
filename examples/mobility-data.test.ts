import { describe, expect, it } from "vitest";
import { ALL, BLOCK, type Columns } from "./mobility-types";
import { allocate, fill, createJs } from "./mobility-data";

describe("mobility data and independent JS reference", () => {
  it("generates airport arrivals and departures that remain selectable by origin", async () => {
    const data = allocate(20);
    fill(data, 10, 10);
    fill(data, 0, 10);
    // Indexed seed at row 10 is 1030549473: a return trip from the airport.
    expect([data.hour[10], data.origin[10], data.destination[10], data.fare[10], data.minutes[10], data.meters[10]])
      .toEqual([10, 15, 10, 6973, 70, 35123]);
    expect(data.destination[0]).toBe(15);
    const kernel = createJs();
    try {
      const result = await kernel.run(data, 0, 20, { ...ALL, zone: 15 });
      expect(Array.from(result.slice(0, 6))).toEqual([1, 6973, 70, 35123, 6973, 6973]);
      expect(result[21]).toBe(1);
      expect(result[440]).toBe(1); // OD 15 -> 10
      expect(result[452]).toBe(1); // 6000..6999 cents
    } finally { kernel.dispose(); }
  });
  it("allocates exactly 24 bytes per row and rejects invalid sizes before allocation", () => {
    for (const n of [0, -1, 1.5, NaN, Infinity, 100_000_001]) expect(() => allocate(n)).toThrow(RangeError);
    const data = allocate(3);
    expect(Object.values(data).map(v => v.byteLength)).toEqual([12, 12, 12, 12, 12, 12]);
  });
  it("fills absolute rows reproducibly across out-of-order chunks without touching neighbors", () => {
    const whole = allocate(1344), chunks = allocate(1344);
    fill(whole, 0, 1344);
    fill(chunks, 672, 672);
    expect(chunks.minutes[671]).toBe(0);
    fill(chunks, 0, 672);
    expect(chunks).toEqual(whole);
    expect(whole.hour[0]).toBe(0);
    expect(whole.destination[0]).toBe(15);
    // Seed 1013904223: residues mod 14/7500/61/30001 = 3/1723/43/20428.
    expect([whole.hour[0], whole.origin[0], whole.destination[0], whole.fare[0], whole.minutes[0], whole.meters[0]])
      .toEqual([0, 4, 15, 4223, 73, 40428]);
    expect(whole.hour[1343]).toBe(1343);
    // Monday 08:00 and 18:00 are directed commuting flows.
    expect(whole.destination[8]).toBe(0);
    expect(whole.origin[18]).toBe(0);
    for (const key of ["minutes", "meters"] as const) expect(Math.min(...whole[key])).toBeGreaterThan(0);
    for (const [offset, length] of [[-1, 1], [0, 1345], [0.5, 1], [0, NaN]]) expect(() => fill(chunks, offset, length)).toThrow(RangeError);
    fill(chunks, 1344, 0);
  });
  // Hand rows, independent of the synthetic generator. Repeated OD keys count twice.
  const data: Columns = {
    hour: new Uint32Array([8, 9, 680, 681, 167]),
    origin: new Uint32Array([1, 1, 1, 2, 15]),
    destination: new Uint32Array([15, 15, 2, 1, 0]),
    fare: new Uint32Array([1000, 2000, 3000, 4000, 0]),
    minutes: new Uint32Array([10, 20, 30, 40, 5]),
    meters: new Uint32Array([1000, 2000, 3000, 4000, 500]),
  };
  it("computes every statistic against a hand-written 458-word oracle", async () => {
    const kernel = createJs();
    const expected = new Uint32Array(458);
    expected.set([5, 10000, 105, 10500, 0, 4000]);
    for (const [index, value] of [[7, 3], [8, 1], [21, 1], [30, 2], [31, 2], [189, 1], [221, 2], [208, 1], [223, 1], [430, 1], [446, 1], [447, 1], [448, 1], [449, 1], [450, 1], [456, 3], [457, 2]]) expected[index] = value;
    expect(await kernel.run(data, 0, 5, ALL)).toEqual(expected);
    const filtered = await kernel.run(data, 0, 5, { ...ALL, zone: 1, from: 8, to: 9, period: 1, minMeters: 3000, maxMeters: 3000 });
    expect(Array.from(filtered.slice(0, 6))).toEqual([1, 3000, 30, 3000, 3000, 3000]);
    const empty = await kernel.run(data, 0, 5, { ...ALL, from: 10, to: 11 });
    expect(Array.from(empty.slice(0, 6))).toEqual([0, 0, 0, 0, 0xffffffff, 0]);
    expect(Array.from(empty.slice(6))).toEqual(Array(452).fill(0));
    expect((await kernel.run(data, 1, 1, ALL))[1]).toBe(2000);
    expect((await kernel.run(data, 0, 5, ALL))[0]).toBe(5);
    kernel.dispose();
    expect(() => kernel.run(data, 0, 1, ALL)).toThrow();
  });
  it("reuses bounded output and keeps worst-case block sums in uint32", async () => {
    const rows = allocate(BLOCK + 1);
    rows.fare.fill(9999); rows.minutes.fill(120); rows.meters.fill(50000);
    const kernel = createJs();
    const first = await kernel.run(rows, 0, BLOCK, ALL);
    expect(Array.from(first.slice(0, 6))).toEqual([65536, 655294464, 7864320, 3276800000, 9999, 9999]);
    expect(await kernel.run(rows, BLOCK, 1, ALL)).toBe(first);
    expect(first[0]).toBe(1);
    expect(() => kernel.run(rows, 0, BLOCK + 1, ALL)).toThrow(RangeError);
    expect(() => kernel.run(rows, -1, 1, ALL)).toThrow(RangeError);
  });
  it("applies each boundary independently and restores all rows after filter release", async () => {
    const kernel = createJs();
    for (const [query, count, fare] of [
      [{ ...ALL, zone: 1 }, 3, 6000],
      [{ ...ALL, from: 8, to: 9 }, 2, 4000],
      [{ ...ALL, period: 0 }, 3, 3000],
      [{ ...ALL, period: 1 }, 2, 7000],
      [{ ...ALL, minMeters: 2000, maxMeters: 3000 }, 2, 5000],
      [{ ...ALL, from: 9, to: 9 }, 0, 0],
    ] as const) {
      const result = await kernel.run(data, 0, 5, query);
      expect([result[0], result[1]]).toEqual([count, fare]);
    }
    const all = await kernel.run(data, 0, 5, ALL);
    expect([all[0], all[1], all[1] / all[0]]).toEqual([5, 10000, 2000]);
    const empty = await kernel.run(data, 5, 0, ALL);
    expect(Array.from(empty.slice(0, 6))).toEqual([0, 0, 0, 0, 0xffffffff, 0]);
  });
});
