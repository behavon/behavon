export const repeatOptions = [1, 3, 5, 9, 15, 33, 51, 99, 101];

export function distribution(ms: number[], operations: number) {
  if (!ms.length || ms.some(t => !Number.isFinite(t) || t < 0)) return undefined;
  const ordered = [...ms].sort((a,b) => a - b);
  const n = ordered.length;
  const mean = ms.reduce((sum,t) => sum + t, 0) / n;
  const deviation = Math.sqrt(ms.reduce((sum,t) => sum + (t - mean) ** 2, 0) / n);
  const p50 = (ordered[Math.floor((n - 1) / 2)] + ordered[Math.floor(n / 2)]) / 2;
  const percentile = (percent: number) => ordered[Math.ceil(percent * n / 100) - 1];
  const scale = 1000 / operations;
  const relative = p50 > 0 ? ms.filter(t => t > 5 * p50).length : null;
  const absolute = ms.filter(t => t > 1000 / 60).length;
  return {
    operations, n, meanUs: mean * scale, p50Us: p50 * scale,
    p95Us: n >= 20 ? percentile(95) * scale : null,
    p99Us: n >= 100 ? percentile(99) * scale : null,
    sdUs: n > 1 ? deviation * scale : null,
    cvPercent: n > 1 && mean > 0 ? deviation / mean * 100 : null,
    maxUs: ordered[n - 1] * scale, relative, absolute,
  };
}
