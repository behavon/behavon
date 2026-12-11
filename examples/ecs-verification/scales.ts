// Scales of the verification workload.
import { baseParams, type Params } from "./world";

/** A small world for correctness tests: every System and every creation and destruction path runs within days. */
export const smallParams: Params = {
  provinces: 420,
  sea: 100,
  states: 34,
  countries: 12,
  equipment: 10,
  battalions: 4,
  support: 2,
  divisions: 300,
  activeTwentieths: 20,
  seed: 1936,
};

/** The reference scale with the province count divided, and sea and states in the same proportion. */
export function withProvinceDivisor(p: Params, divisor: number): Params {
  return {
    ...p,
    provinces: Math.floor(baseParams.provinces / divisor),
    sea: Math.floor(baseParams.sea / divisor),
    states: Math.floor(baseParams.states / divisor),
  };
}
