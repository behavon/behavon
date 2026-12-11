export type Point = readonly [number, number];
export interface Box { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }

/** Points along an SVG path made of absolute M, L and C commands. */
export function samplePath(path: string, steps = 64): Point[] {
  const points: Point[] = [];
  let at: Point = [0, 0];
  for (const [, command, rest] of path.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const v = rest!.trim().split(/[\s,]+/).map(Number);
    if (v.some(Number.isNaN) || v.length !== (command === "C" ? 6 : 2)) throw new Error(`Unsupported path: ${path}`);
    const end: Point = command === "C" ? [v[4]!, v[5]!] : [v[0]!, v[1]!];
    if (command === "M") points.push(end);
    else if (command !== "L" && command !== "C") throw new Error(`Unsupported path: ${path}`);
    else {
      const c = command === "C" ? v : [...at, ...end];
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps, u = 1 - t;
        const f = (k: 0 | 1): number => u ** 3 * at[k] + 3 * u * u * t * c[k]! + 3 * u * t * t * c[k + 2]! + t ** 3 * end[k];
        points.push([f(0), f(1)]);
      }
    }
    at = end;
  }
  return points;
}

export const pathHitsBox = (path: string, box: Box): boolean =>
  samplePath(path).some(([x, y]) => x > box.left && x < box.right && y > box.top && y < box.bottom);

export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
