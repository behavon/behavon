export type SiteId = "A" | "B" | "C" | "D";
export type Reading = readonly [number | null, number | null, number | null, number | null];
// Synthetic unitless demonstration scores.
export const READINGS: readonly Reading[] = [
  [90, 70, 50, 10], [45, 95, 15, 80], [10, 60, 50, 90],
  [45, null, 50, 80], [45, 70, 15, 80],
];
export const ADJACENCY: readonly (readonly [SiteId, SiteId])[] = [["A", "B"], ["B", "C"], ["C", "D"]];
