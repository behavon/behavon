import {
  createInspectionCollector,
  longTermHistogramBoundsMs,
  mergeLongTermStatsReports,
  recordExternalEvent,
  type LongTermStatsReport,
} from "behavon/inspector";

function capture(run: string, samples: readonly number[]) {
  const collector = createInspectionCollector();
  try {
    collector.startLongTermStats();
    samples.forEach((durationMs, index) => {
      recordExternalEvent({
        source: "stats-demo",
        externalId: run + "-" + index,
        eventKind: "request",
        label: "sample",
        status: "completed",
        durationMs,
      });
    });
    return collector.getLongTermStats();
  } finally {
    collector.disconnect();
  }
}

function summarize(report: LongTermStatsReport) {
  const series = report.io.find(item => item.targetLabel === "[stats-demo] sample");
  if (!series) throw new Error("Missing stats-demo samples");
  const { count, meanMs, bins } = series.waitMs;
  const ranges = bins.flatMap((n, i) => {
    if (!n) return [];
    const upper = longTermHistogramBoundsMs[i];
    const lower = longTermHistogramBoundsMs[i - 1];
    const interval = upper === undefined ? "> " + lower : i === 0 ? "0" : "(" + lower + ", " + upper + "]";
    return [interval + " ms × " + n];
  });
  return { count, meanMs, ranges };
}

export function collectSampleStats() {
  const first = capture("A", [1, 1]);
  const second = capture("B", [10]);
  return [first, second, mergeLongTermStatsReports(first, second)].map(summarize);
}
