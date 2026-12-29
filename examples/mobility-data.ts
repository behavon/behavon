import { BLOCK, WORDS, type Columns, type Kernel } from "./mobility-types";

/** Six owned columns, 24 bytes/row. No allocation or generation on import.
 * Allocation failure is intentionally surfaced to the worker for device-limit UI.
 */
export function allocate(size: number): Columns {
  if (!Number.isInteger(size) || size < 1 || size > 100_000_000) throw new RangeError("Invalid mobility size");
  return { hour: new Uint32Array(size), origin: new Uint32Array(size), destination: new Uint32Array(size),
    fare: new Uint32Array(size), minutes: new Uint32Array(size), meters: new Uint32Array(size) };
}

function range(data: Columns, offset: number, length: number): void {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 ||
      Object.values(data).some(column => offset + length > column.length)) throw new RangeError("Invalid mobility range");
}

/** Fixed seed 1013904223, indexed LCG: chunk order never changes a row.
 * Synthetic UTC trips, Monday day 0, 56 days; no missing values. Zone 0 is
 * downtown and 15 the airport. Weekday rush hours favor directional commuting;
 * every tenth trip alternates airport arrivals and departures. Cents/minutes/meters follow the types contract.
 * This is reproducible demonstration data, not evidence of actual congestion.
 */
export function fill(data: Columns, offset: number, length: number): void {
  range(data, offset, length);
  for (let i = offset, end = offset + length; i < end; i++) {
    const random = (Math.imul(i, 1664525) + 1013904223) >>> 0;
    const hour = i % 1344, time = hour % 24, weekday = Math.floor(hour / 24) % 7 < 5;
    const airport = i % 10 === 0;
    const departure = airport && i % 20 === 10;
    data.hour[i] = hour;
    data.origin[i] = departure ? 15 : weekday && time >= 17 && time < 20 ? 0 : 1 + random % 14;
    data.destination[i] = airport && !departure ? 15 : weekday && time >= 7 && time < 10 ? 0 : 1 + (random >>> 8) % 14;
    data.meters[i] = airport ? 20000 + random % 30001 : 500 + random % 19501;
    data.minutes[i] = airport ? 30 + random % 61 : 5 + random % 56;
    data.fare[i] = airport ? 2500 + random % 7500 : 300 + random % 4700;
  }
}

/** One pass per block; only 1832 bytes of reusable scratch, no row copies.
 * Output is borrowed until the next run. Empty minimum uses 0xffffffff.
 * At BLOCK rows even meters sum <= 3276800000, so every block word is exact.
 * The worker merges block sums as JS integers and derives averages from count;
 * do not accumulate a whole 100M-row result in this Uint32Array.
 */
export function createJs(): Kernel {
  const out = new Uint32Array(WORDS);
  let disposed = false;
  return {
    run(data, offset, length, query) {
      if (disposed) throw new Error("Mobility kernel disposed");
      range(data, offset, length);
      if (length > BLOCK) throw new RangeError("Mobility block too large");
      out.fill(0);
      out[4] = 0xffffffff;
      for (let i = offset, end = offset + length; i < end; i++) {
        const hour = data.hour[i], origin = data.origin[i], meters = data.meters[i];
        const time = hour % 24, period = hour < 672 ? 0 : 1;
        if ((query.zone !== -1 && origin !== query.zone) || time < query.from || time >= query.to ||
            (query.period !== -1 && period !== query.period) || meters < query.minMeters || meters > query.maxMeters) continue;
        const fare = data.fare[i];
        out[0]++; out[1] += fare; out[2] += data.minutes[i]; out[3] += meters;
        if (fare < out[4]) out[4] = fare;
        if (fare > out[5]) out[5] = fare;
        out[6 + origin]++;
        out[22 + hour % 168]++;
        out[190 + origin * 16 + data.destination[i]]++;
        out[446 + Math.floor(fare / 1000)]++;
        out[456 + period]++;
      }
      return out;
    },
    dispose() { disposed = true; },
  };
}
