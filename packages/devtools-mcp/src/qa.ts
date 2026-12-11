import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ExportedInspectionSession, QaStep, QaPhase } from "behavon/inspector";
import { z } from "zod";

const scalar = z.union([z.boolean(), z.string(), z.number().finite(), z.null()]);
export type QaScalar = z.infer<typeof scalar>;
const inspected = z.object({
  assertion: z.object({
    expected: scalar, outcome: z.enum(["passed", "failed", "unavailable"]),
    reason: z.string(), observedAt: z.number().optional(),
  }),
  data: z.object({ modelId: z.number().optional(), path: z.string().optional(), canonicalPath: z.string().optional(), value: z.unknown().optional() }),
  uiPath: z.string().optional(),
});

/** Call after the browser has observed business completion. Only inspect_model is invoked. */
export async function checkQaTarget(
  client: Pick<Client, "callTool">,
  target: { sessionId: string; modelId: number; path: string; expected: QaScalar },
  readScreen: () => Promise<QaScalar | undefined>,
) {
  const { sessionId, modelId, path, expected } = target;
  const cleanSessionId = sessionId.trim();
  const bridgeId = cleanSessionId.startsWith("bridge:") ? cleanSessionId.slice(7).trim() : "";
  const cleanPath = path.trim();
  if (!bridgeId || !cleanPath ||
      !Number.isSafeInteger(modelId) || modelId < 1 || !scalar.safeParse(expected).success) {
    throw new Error("Provide a bridge session, model, path and scalar expectation");
  }
  const normalizedSessionId = `bridge:${bridgeId}`;
  let shown: QaScalar | undefined;
  try { shown = await readScreen(); } catch { shown = undefined; }
  const screen = shown === undefined ? "unavailable" : shown === expected ? "passed" : "failed";
  const unavailable = (reason: string) => ({
    outcome: screen === "failed" ? "failed" as const : "unavailable" as const,
    screen, shown, expected, model: "unavailable" as const, reason, uiPath: undefined,
  });
  let result;
  try {
    result = await client.callTool({
      name: "inspect_model",
      arguments: { sessionId: normalizedSessionId, modelId, path: cleanPath, expected },
    });
  }
  catch { return unavailable("query-failed"); }
  if (result.isError) return unavailable("query-rejected");
  const first = Array.isArray(result.content) ? result.content[0] : undefined;
  if (first?.type !== "text" || typeof first.text !== "string") return unavailable("invalid-response");
  let payload: unknown;
  try { payload = JSON.parse(first.text); } catch { return unavailable("invalid-response"); }
  const reply = inspected.safeParse(payload);
  if (!reply.success) return unavailable("invalid-response");
  const { assertion, data, uiPath } = reply.data;
  if (assertion.expected === expected && assertion.outcome === "unavailable" &&
      (assertion.reason === "model-unavailable" || assertion.reason === "disposed")) {
    return unavailable(assertion.reason);
  }
  const params = new URLSearchParams(uiPath);
  if (data.modelId !== modelId || data.path !== cleanPath || params.get("field") !== (data.canonicalPath ?? cleanPath) || assertion.expected !== expected || !uiPath ||
      params.get("bridge") !== bridgeId || params.get("model") !== String(modelId)) {
    return unavailable("location-unconfirmed");
  }
  const model = assertion.outcome === "unavailable" || !scalar.safeParse(data.value).success
    ? "unavailable" : data.value === expected ? "passed" : "failed";
  if (model !== assertion.outcome) return unavailable("inconsistent-response");
  const outcome = screen === "failed" || model === "failed" ? "failed"
    : screen === "passed" && model === "passed" ? "passed" : "unavailable";
  return { outcome, screen, shown, expected, model, actual: model === "unavailable" ? undefined : data.value,
    reason: assertion.reason, observedAt: assertion.observedAt, uiPath };
}

type Run = { readonly session: ExportedInspectionSession; readonly step: QaStep;
  /** Same business key and field across runs. Omit when unavailable. */
  readonly state?: { key: string; path: string; value: QaScalar };
};
function stepWindow({ session, step }: Run) {
  const key = JSON.stringify([step.scenarioId, step.inputVersion, step.runId, step.stepId, step.attempt]);
  let start: number | undefined;
  let end: number | undefined;
  let phase: QaPhase | undefined;
  for (let i = 0; i < session.events.length; ++i) {
    const e = session.events[i]!;
    if (e.type !== "external-operation" || e.source !== "behavon.qa" || e.externalId !== key) continue;
    if (e.eventKind === "begin" && start === undefined) start = i;
    else if (start !== undefined && end === undefined && ["passed", "failed", "timeout", "cancelled", "unavailable"].includes(e.eventKind)) {
      end = i;
      phase = e.eventKind as QaPhase;
    } else return;
  }
  if (start === undefined || end === undefined || !phase) return;
  const a = session.events[start]!, b = session.events[end]!;
  if (!session.recordingIntervals?.some(([, first, last]) => first <= a.sequence && b.sequence <= last) ||
      session.drops.some((d) => d.toSequence >= a.sequence && d.fromSequence <= b.sequence) ||
      b.sequence - a.sequence !== end - start || b.timestamp < a.timestamp) return;
  return { start, end, phase, durationMs: b.timestamp - a.timestamp, from: a.sequence, to: b.sequence };
}

/** Compare one selected step in two exports. Sequence numbers are local to each export. */
export function compareQaStep(left: Run, right: Run) {
  const a = stepWindow(left), b = stepWindow(right);
  if (!a || !b || left.step.scenarioId !== right.step.scenarioId || left.step.inputVersion !== right.step.inputVersion ||
      left.step.stepId !== right.step.stepId || left.step.attempt !== right.step.attempt) {
    return { comparable: false as const, reason: "incomplete-or-different-step" };
  }
  let sameEventTypes = a.end - a.start === b.end - b.start;
  for (let i = 1; sameEventTypes && i < a.end - a.start; ++i) {
    sameEventTypes = left.session.events[a.start + i]!.type === right.session.events[b.start + i]!.type;
  }
  const x = left.state, y = right.state;
  const state = x?.key.trim() && x.path.trim() && x.key === y?.key && x.path === y.path &&
    scalar.safeParse(x.value).success && scalar.safeParse(y.value).success
    ? x.value === y.value ? "same" : "different" : "unavailable";
  return {
    state, comparable: true as const, left: a, right: b, sameEventTypes, durationDeltaMs: b.durationMs - a.durationMs,
    builds: [left.session.build, right.session.build],
    includeValuesAtExport: [left.session.recording?.includeValues, right.session.recording?.includeValues],
  };
}

export interface QaBaseline {
  readonly approvedId: string;
  readonly conditions: string;
  readonly minimumSamples: number;
  readonly p95Ms: number;
  readonly toleranceMs: number;
}

/** Caller supplies an approved baseline and an exact workload/environment key. Never trains on results. */
export function evaluateQaRegression(
  required: readonly (QaPhase | undefined)[], samplesMs: readonly number[], conditions: string, baseline?: QaBaseline,
) {
  let functional: "passed" | "failed" | "unavailable" = required.length ? "passed" : "unavailable";
  for (const phase of required) {
    if (phase === "failed") { functional = "failed"; break; }
    if (phase !== "passed") functional = "unavailable";
  }
  if (functional !== "passed" || !baseline?.approvedId.trim() || !conditions.trim() || conditions !== baseline.conditions ||
      !Number.isSafeInteger(baseline.minimumSamples) || baseline.minimumSamples < 1 || samplesMs.length < baseline.minimumSamples ||
      !Number.isFinite(baseline.p95Ms + baseline.toleranceMs) || baseline.p95Ms < 0 || baseline.toleranceMs < 0) {
    return { functional, performance: "unavailable" };
  }
  const limitMs = baseline.p95Ms + baseline.toleranceMs;
  let within = 0;
  for (const ms of samplesMs) {
    if (!Number.isFinite(ms) || ms < 0) return { functional, performance: "unavailable" };
    if (ms <= limitMs) ++within;
  }
  return { functional, performance: within >= Math.ceil(samplesMs.length * 0.95) ? "passed" : "regression",
    limitMs, approvedId: baseline.approvedId };
}
