import type {
  AnomalyIncident,
  CausalityGraph,
  DroppedEventRange,
  EvaluationRecord,
  FailureActivityEntry,
  FailureCausalStep,
  FailureContext,
  FailureContextQueryOptions,
  FailureEvaluationEntry,
  FailureKind,
  FailureRecord,
  InspectionCompleteness,
  InspectionEvent,
  ModelId,
  ModelInspection,
  OperationId,
  RecordedModelSummary,
} from "../inspector.js";
import { diffInspectionValuesInternal, numericOption } from "./inspection-diff.js";
import { hasDropsBefore } from "./inspection-pending.js";

const MAX_CAUSAL_STEPS = 25;
const ACTIVITY_BEFORE = 15;
const ACTIVITY_AFTER = 5;
const RECENT_EVALUATIONS = 3;
const RELATED_BEFORE_MS = 5000;
const RELATED_AFTER_MS = 1000;
const MAX_RELATED = 5;
const PREVIEW_LENGTH = 300;

export interface FailureContextSource {
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly models: readonly RecordedModelSummary[];
  /** Hook state as the collector would send it (serialized for live collectors). */
  readonly inspectModel: (id: ModelId) => ModelInspection | undefined;
  readonly evaluationHistory: (modelId: ModelId, toSequence: number) => readonly EvaluationRecord[];
  readonly traceBackward: (operationId: OperationId) => CausalityGraph;
  readonly describe: (event: InspectionEvent) => string;
  readonly anomalies: () => readonly AnomalyIncident[];
}

function failureOf(event: InspectionEvent, nameOf: (id: ModelId) => string | undefined): FailureRecord | undefined {
  let kind: FailureKind | undefined;
  let hookIndex: number | undefined;
  let label: string | undefined;
  let error: unknown;
  switch (event.type) {
    case "evaluation-completed":
      if (event.outcome !== "error") return undefined;
      kind = "evaluation-error";
      error = event.error;
      break;
    case "signal-thrown":
      kind = "signal-thrown";
      label = event.signal;
      error = event.error;
      break;
    case "slot-thrown":
      kind = "slot-thrown";
      label = event.slot;
      error = event.error;
      break;
    case "listener-thrown":
      kind = "listener-thrown";
      label = event.callbackName;
      error = event.error;
      break;
    case "effect-executed":
      if (event.error === undefined) return undefined;
      kind = "effect-error";
      hookIndex = event.hookIndex;
      label = event.phase;
      error = event.error;
      break;
    case "transaction-rolledback":
      if (event.reason !== "exception") return undefined;
      kind = "transaction-rolledback";
      label = String(event.transactionKey);
      error = event.error;
      break;
    case "future-transition":
      if (event.transition === "rejected") kind = "future-rejected";
      else if (event.transition === "late-rejection") kind = "future-late-rejection";
      else return undefined;
      hookIndex = event.hookIndex;
      error = event.error;
      break;
    case "resource-transition":
      if (event.transition !== "open-failed" && event.transition !== "close-failed") return undefined;
      kind = "resource-failed";
      hookIndex = event.hookIndex;
      label = event.transition;
      error = event.error;
      break;
    case "model-disposed":
      if (event.reason !== "error") return undefined;
      kind = "model-terminal-error";
      error = event.error;
      break;
    case "external-operation":
      if (event.status !== "failed") return undefined;
      kind = "external-failed";
      label = `${event.source} ${event.label}`;
      error = event.error;
      break;
    default:
      return undefined;
  }
  const modelId = event.modelId;
  const modelName = modelId !== undefined ? nameOf(modelId) : undefined;
  const message = messageOf(error);
  return Object.freeze({
    kind,
    eventType: event.type,
    sequence: event.sequence,
    timestamp: event.timestamp,
    operationId: event.operationId,
    ...(modelId !== undefined ? { modelId } : {}),
    ...(modelName !== undefined ? { modelName } : {}),
    ...(hookIndex !== undefined ? { hookIndex } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(message !== undefined ? { message } : {}),
  });
}

function messageOf(error: unknown): string | undefined {
  if (error === undefined) return undefined;
  if (typeof error === "string") return error;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (record.__behavonInspect__ === "Error") return `${String(record.name ?? "Error")}: ${String(record.message ?? "")}`;
    if (record.__behavonInspect__ === "Omitted") return undefined;
    if (typeof record.message === "string") return record.message;
  }
  return preview(error);
}

function preview(value: unknown): string {
  let text: string;
  try {
    text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text;
}

/** All failures in the buffer, oldest first. */
export function collectFailuresInternal(
  events: readonly InspectionEvent[],
  models: readonly RecordedModelSummary[],
): readonly FailureRecord[] {
  const names = new Map<ModelId, string>();
  for (const model of models) names.set(model.id, model.name);
  for (const event of events) {
    if ((event.type === "model-created" || event.type === "evaluation-started") && event.modelId !== undefined) {
      names.set(event.modelId, event.modelName);
    }
  }
  const failures: FailureRecord[] = [];
  for (const event of events) {
    const failure = failureOf(event, (id) => names.get(id));
    if (failure !== undefined) failures.push(failure);
  }
  return failures;
}

export function selectFailuresInternal(
  failures: readonly FailureRecord[],
  options: FailureContextQueryOptions | undefined,
): { readonly matching: readonly FailureRecord[]; readonly selected: readonly FailureRecord[] } {
  let matching = failures;
  if (options?.operationId !== undefined) matching = matching.filter((failure) => failure.operationId === options.operationId);
  if (options?.modelId !== undefined) matching = matching.filter((failure) => failure.modelId === options.modelId);
  const limit = Math.max(1, Math.min(20, Math.trunc(numericOption(options?.limit, 1))));
  const selected = matching.slice(Math.max(0, matching.length - limit)).reverse();
  return { matching, selected };
}

export function buildFailureContextInternal(source: FailureContextSource, failure: FailureRecord): FailureContext {
  const summary = failure.modelId !== undefined ? source.models.find((model) => model.id === failure.modelId) : undefined;
  let inspection: ModelInspection | undefined;
  if (failure.modelId !== undefined && summary?.status !== "disposed") {
    try {
      inspection = source.inspectModel(failure.modelId);
    } catch {
      inspection = undefined;
    }
  }
  const status: "live" | "disposed" | "unknown" =
    summary === undefined ? "unknown" : summary.status === "disposed" ? "disposed" : "live";

  // Recent evaluations and what changed between them.
  const recentEvaluations: FailureEvaluationEntry[] = [];
  let evaluationsMissing = false;
  if (failure.modelId !== undefined) {
    const history = source.evaluationHistory(failure.modelId, failure.sequence);
    const window = history.slice(Math.max(0, history.length - (RECENT_EVALUATIONS + 1)));
    const start = Math.max(0, window.length - RECENT_EVALUATIONS);
    for (let index = start; index < window.length; index += 1) {
      const record = window[index]!;
      const previous = index > 0 ? window[index - 1] : undefined;
      recentEvaluations.push(Object.freeze({
        record,
        ...(previous !== undefined ? { inputDiff: diffInspectionValuesInternal(previous.input, record.input) } : {}),
        ...(record.output !== undefined || record.previousOutput !== undefined
          ? { outputDiff: diffInspectionValuesInternal(record.previousOutput, record.output) }
          : {}),
      }));
    }
    evaluationsMissing = history.length < RECENT_EVALUATIONS && hasDropsBefore(source.drops, failure.sequence);
  }

  // Backward causal chain, oldest first, keeping the steps nearest the failure.
  let graph: CausalityGraph | undefined;
  try {
    graph = source.traceBackward(failure.operationId);
  } catch {
    graph = undefined;
  }
  const ordered = [...(graph?.nodes ?? [])].sort((a, b) => a.timestamp - b.timestamp || a.operationId - b.operationId);
  const kept = ordered.slice(Math.max(0, ordered.length - MAX_CAUSAL_STEPS));
  const steps: FailureCausalStep[] = kept.map((node) =>
    Object.freeze({
      operationId: node.operationId,
      primaryType: node.primaryType,
      label: node.label,
      ...(node.modelId !== undefined ? { modelId: node.modelId } : {}),
      timestamp: node.timestamp,
    }),
  );
  const boundaries = graph?.unobservedBoundaries ?? [];

  // Events around the failure.
  const index = source.events.findIndex((event) => event.sequence === failure.sequence);
  const around = index < 0 ? [] : source.events.slice(Math.max(0, index - ACTIVITY_BEFORE), index + ACTIVITY_AFTER + 1);
  const surroundingActivity: FailureActivityEntry[] = around.map((event) =>
    Object.freeze({
      sequence: event.sequence,
      timestamp: event.timestamp,
      type: event.type,
      operationId: event.operationId,
      ...(event.modelId !== undefined ? { modelId: event.modelId } : {}),
      label: source.describe(event),
    }),
  );

  // Anomalies of this Model or of the Models on its causal chain, near the failure time.
  const involved = new Set<ModelId>();
  if (failure.modelId !== undefined) involved.add(failure.modelId);
  for (const step of steps) if (step.modelId !== undefined) involved.add(step.modelId);
  let relatedAnomalies: readonly AnomalyIncident[] = [];
  try {
    relatedAnomalies = source
      .anomalies()
      .filter(
        (incident) =>
          (incident.modelId === undefined || involved.has(incident.modelId)) &&
          incident.lastTimestamp >= failure.timestamp - RELATED_BEFORE_MS &&
          incident.firstTimestamp <= failure.timestamp + RELATED_AFTER_MS,
      )
      .slice(0, MAX_RELATED);
  } catch {
    relatedAnomalies = [];
  }

  const completeness: InspectionCompleteness =
    evaluationsMissing || boundaries.some((boundary) => boundary.reason === "evicted") ? "lower-bound" : "exact";

  const context = {
    failure,
    ...(failure.modelId !== undefined
      ? {
          model: Object.freeze({
            status,
            ...(summary !== undefined ? { summary } : {}),
            ...(inspection !== undefined ? { inspection } : {}),
          }),
        }
      : {}),
    recentEvaluations: Object.freeze(recentEvaluations),
    causalChain: Object.freeze({
      steps: Object.freeze(steps),
      truncatedStepCount: ordered.length - kept.length,
      unobservedBoundaries: boundaries,
    }),
    surroundingActivity: Object.freeze(surroundingActivity),
    relatedAnomalies: Object.freeze(relatedAnomalies),
    completeness,
  };
  return Object.freeze({ ...context, markdownBrief: markdownBriefOf(context) });
}

/** Puts a runtime string on one brief line: newlines become spaces and Markdown metacharacters are escaped. */
function briefText(text: string): string {
  return text.replace(/\r\n|[\r\n]/g, " ").replace(/[\\`*_[\]<&]/g, "\\$&");
}

function markdownBriefOf(context: Omit<FailureContext, "markdownBrief">): string {
  const { failure } = context;
  const lines: string[] = [];
  const target = failure.modelName !== undefined ? `${briefText(failure.modelName)} (Model #${failure.modelId})` : "the runtime";
  lines.push(`## Behavon failure: ${failure.kind} in ${target}`);
  lines.push("");
  lines.push(`- Event: \`${failure.eventType}\` at sequence ${failure.sequence}, operation ${failure.operationId}`);
  if (failure.hookIndex !== undefined) lines.push(`- Hook: #${failure.hookIndex}`);
  if (failure.label !== undefined) lines.push(`- Where: ${briefText(failure.label)}`);
  if (failure.message !== undefined) lines.push(`- Error: ${briefText(failure.message)}`);
  if (context.model !== undefined) {
    const summary = context.model.summary;
    const extra = summary?.disposeReason !== undefined ? `, disposed (${summary.disposeReason})` : "";
    lines.push(`- Model status: ${context.model.status}${extra}`);
  }
  lines.push(`- Completeness: ${context.completeness}${context.completeness === "lower-bound" ? " (some earlier events were not recorded)" : ""}`);

  if (context.recentEvaluations.length > 0) {
    lines.push("");
    lines.push("### Recent evaluations (oldest first)");
    for (const entry of context.recentEvaluations) {
      const record = entry.record;
      const changedInputs = entry.inputDiff?.entries.map((diff) => diff.path || "(input)") ?? [];
      const changedOutputs = entry.outputDiff?.entries.map((diff) => diff.path || "(output)") ?? [];
      const parts = [`operation ${record.operationId}`, `outcome ${record.outcome}`];
      if (record.durationMs !== undefined) parts.push(`${Math.round(record.durationMs * 10) / 10} ms`);
      if (entry.inputDiff?.omitted) parts.push("input values omitted");
      if (entry.outputDiff?.omitted) parts.push("output values omitted");
      if (changedInputs.length > 0) parts.push(`input changed at ${changedInputs.slice(0, 5).join(", ")}`);
      if (changedOutputs.length > 0) parts.push(`output changed at ${changedOutputs.slice(0, 5).join(", ")}`);
      lines.push(`- ${parts.join("; ")}`);
    }
  }

  if (context.causalChain.steps.length > 0) {
    lines.push("");
    lines.push("### Causal chain (root first)");
    if (context.causalChain.truncatedStepCount > 0) {
      lines.push(`- … ${context.causalChain.truncatedStepCount} earlier steps omitted`);
    }
    for (const step of context.causalChain.steps) {
      lines.push(`- ${step.operationId}: ${briefText(step.label)}`);
    }
    for (const boundary of context.causalChain.unobservedBoundaries) {
      lines.push(`- (cause of ${boundary.targetOperationId} not observed: ${boundary.reason})`);
    }
  }

  if (context.surroundingActivity.length > 0) {
    lines.push("");
    lines.push("### Around the failure");
    for (const entry of context.surroundingActivity) {
      const marker = entry.sequence === failure.sequence ? " ← failure" : "";
      lines.push(`- #${entry.sequence} ${briefText(entry.label)}${marker}`);
    }
  }

  if (context.relatedAnomalies.length > 0) {
    lines.push("");
    lines.push("### Related anomalies");
    for (const incident of context.relatedAnomalies) {
      lines.push(`- [${incident.severity}] ${briefText(incident.title)}`);
    }
  }
  return lines.join("\n");
}
