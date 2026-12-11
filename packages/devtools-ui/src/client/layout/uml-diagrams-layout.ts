import type {
  CausalityGraph,
  CausalityNode,
  InspectionEvent,
  ModelId,
  OperationId,
  RecordedModelSummary,
} from "behavon/inspector";
import { causalityNodeLabel } from "./graph-layout.js";

// ============================================================================
// 1. UML Sequence Diagram Layout
// ============================================================================

export interface SequenceLifeline {
  readonly key: string;
  readonly kind: "external-caller" | "model" | "external-source";
  readonly label: string;
  readonly subLabel: string;
  readonly modelId?: ModelId;
  readonly centerX: number;
  readonly headerWidth: number;
  readonly topY: number;
  readonly bottomY: number;
}

export interface SequenceActivationBar {
  readonly key: string;
  readonly lifelineKey: string;
  readonly operationId: OperationId;
  readonly category: "dispatch" | "evaluation" | "effect" | "external" | "error";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly label: string;
}

export interface SequenceMessageArrow {
  readonly key: string;
  readonly operationId: OperationId;
  readonly fromX: number;
  readonly toX: number;
  readonly y: number;
  readonly isSelf: boolean;
  readonly style: "sync" | "return" | "async" | "error";
  readonly label: string;
  readonly durationLabel?: string;
}

export interface SequenceLifelineNote {
  readonly key: string;
  readonly operationId: OperationId;
  readonly lifelineX: number;
  readonly y: number;
  readonly category: "state" | "tx-commit" | "tx-rollback" | "snapshot" | "async";
  readonly label: string;
}

export interface SequencePhaseDivider {
  readonly key: string;
  readonly y: number;
  readonly label: string;
}

export interface SequenceDiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly lifelines: readonly SequenceLifeline[];
  readonly activations: readonly SequenceActivationBar[];
  readonly messages: readonly SequenceMessageArrow[];
  readonly notes: readonly SequenceLifelineNote[];
  readonly dividers: readonly SequencePhaseDivider[];
}

function buildModelNameLookup(
  models: readonly RecordedModelSummary[],
  graph: CausalityGraph,
): Map<ModelId, string> {
  const map = new Map<ModelId, string>();
  for (const m of models) {
    map.set(m.id, m.name);
  }
  for (const node of graph.nodes) {
    for (const ev of node.events) {
      if (
        (ev.type === "model-created" ||
          ev.type === "model-disposed" ||
          ev.type === "evaluation-started" ||
          ev.type === "evaluation-completed" ||
          ev.type === "model-committed") &&
        !map.has(ev.modelId)
      ) {
        map.set(ev.modelId, ev.modelName);
      }
    }
  }
  return map;
}

function receiverLabel(
  ev: Extract<
    InspectionEvent,
    { readonly type: "slot-delivered" | "slot-thrown" | "listener-delivered" | "listener-thrown" }
  >,
): string {
  return "slot" in ev ? `Slot .${ev.slot}` : `Listener ${ev.callbackName}`;
}

function lifelineKeyForNode(node: CausalityNode): string | undefined {
  if (node.modelId !== undefined) return `model:${node.modelId}`;
  const extEv = node.events.find((e) => e.type === "external-operation");
  if (extEv !== undefined && extEv.type === "external-operation") {
    return `source:${extEv.source}`;
  }
  return undefined;
}

function lifelineKeyForEvent(
  ev: InspectionEvent,
  nodeByOp: ReadonlyMap<OperationId, CausalityNode>,
): string | undefined {
  if (ev.modelId !== undefined) return `model:${ev.modelId}`;
  if (ev.type === "external-operation") return `source:${ev.source}`;
  const node = nodeByOp.get(ev.operationId);
  return node !== undefined ? lifelineKeyForNode(node) : undefined;
}

export function layoutCausalitySequence(
  graph: CausalityGraph,
  models: readonly RecordedModelSummary[] = [],
): SequenceDiagramLayout {
  if (graph.nodes.length === 0) {
    return {
      width: 680,
      height: 280,
      lifelines: [],
      activations: [],
      messages: [],
      notes: [],
      dividers: [],
    };
  }

  const modelNames = buildModelNameLookup(models, graph);
  const nodeByOp = new Map<OperationId, CausalityNode>();
  for (const node of graph.nodes) {
    nodeByOp.set(node.operationId, node);
  }

  const externalBoundaryByTargetOp = new Map<OperationId, string>();
  for (const b of graph.unobservedBoundaries) {
    if (b.reason === "external" && b.externalSource !== undefined) {
      externalBoundaryByTargetOp.set(
        b.targetOperationId,
        b.externalSource.label ?? `${b.externalSource.source}:${b.externalSource.externalId}`,
      );
    }
  }

  // Collect all events across nodes in deterministic sequence order
  const allEvents: InspectionEvent[] = [];
  const seenSeq = new Set<number>();
  for (const node of graph.nodes) {
    for (const ev of node.events) {
      if (!seenSeq.has(ev.sequence)) {
        seenSeq.add(ev.sequence);
        allEvents.push(ev);
      }
    }
  }
  allEvents.sort((a, b) => a.sequence - b.sequence);

  if (allEvents.length === 0) {
    return {
      width: 680,
      height: 280,
      lifelines: [],
      activations: [],
      messages: [],
      notes: [],
      dividers: [],
    };
  }

  // Determine participating lifelines in first-appearance order
  const CALLER_KEY = "ext:caller";
  let needsExternalCaller = graph.unobservedBoundaries.some((b) => b.reason === "external");
  const orderedModelIds: ModelId[] = [];
  const seenModelIds = new Set<ModelId>();
  const orderedSources: string[] = [];
  const seenSources = new Set<string>();

  for (const ev of allEvents) {
    if (
      (ev.type === "signal-invoked" ||
        (ev.type === "slot-delivered" && ev.delivery === "direct") ||
        ev.type === "input-enqueued") &&
      (ev.parentOperationId === undefined || !nodeByOp.has(ev.parentOperationId))
    ) {
      needsExternalCaller = true;
    }
    if (ev.type === "snapshot-published" && ev.subscriberCount > 0) {
      needsExternalCaller = true;
    }
    if (ev.modelId !== undefined && !seenModelIds.has(ev.modelId)) {
      seenModelIds.add(ev.modelId);
      orderedModelIds.push(ev.modelId);
    }
    if (ev.type === "external-operation" && !seenSources.has(ev.source)) {
      seenSources.add(ev.source);
      orderedSources.push(ev.source);
    }
  }

  const COL_SPACING = 228;
  const PAD_X = 124;
  const HEADER_TOP_Y = 20;
  const HEADER_HEIGHT = 48;
  const LIFELINE_START_Y = HEADER_TOP_Y + HEADER_HEIGHT + 16;
  const ROW_STEP = 38;

  const lifelineSpecs: Array<{
    readonly key: string;
    readonly kind: SequenceLifeline["kind"];
    readonly label: string;
    readonly subLabel: string;
    readonly modelId?: ModelId;
  }> = [];

  if (needsExternalCaller) {
    lifelineSpecs.push({
      key: CALLER_KEY,
      kind: "external-caller",
      label: "External / View",
      subLabel: "Caller / Subscribers",
    });
  }
  for (const mId of orderedModelIds) {
    const name = modelNames.get(mId) ?? "Model";
    const summary = models.find((m) => m.id === mId);
    lifelineSpecs.push({
      key: `model:${mId}`,
      kind: "model",
      label: `${name} #${mId}`,
      subLabel: summary !== undefined ? summary.status : "Model instance",
      modelId: mId,
    });
  }
  for (const src of orderedSources) {
    lifelineSpecs.push({
      key: `source:${src}`,
      kind: "external-source",
      label: `[${src}]`,
      subLabel: "External subsystem",
    });
  }

  if (lifelineSpecs.length === 0) {
    lifelineSpecs.push({
      key: CALLER_KEY,
      kind: "external-caller",
      label: "Runtime",
      subLabel: "Operations",
    });
  }

  const lifelineXByKey = new Map<string, number>();
  lifelineSpecs.forEach((spec, idx) => {
    lifelineXByKey.set(spec.key, PAD_X + idx * COL_SPACING);
  });

  // Resolve caller lifeline for an operation/event
  const resolveOriginLifelineKey = (ev: InspectionEvent): string => {
    if (
      ev.type === "listener-delivered" ||
      (ev.type === "slot-delivered" && ev.delivery === "connected" && ev.sourceModelId !== undefined)
    ) {
      const srcKey = `model:${ev.sourceModelId}`;
      if (lifelineXByKey.has(srcKey)) return srcKey;
    }
    if (ev.type === "input-enqueued" && ev.sourceModelId !== undefined) {
      const srcKey = `model:${ev.sourceModelId}`;
      if (lifelineXByKey.has(srcKey)) return srcKey;
    }
    if (ev.parentOperationId !== undefined) {
      const parentNode = nodeByOp.get(ev.parentOperationId);
      if (parentNode !== undefined) {
        const parentKey = lifelineKeyForNode(parentNode);
        if (parentKey !== undefined && lifelineXByKey.has(parentKey)) return parentKey;
      }
    }
    // Check direct causal upstream edges in graph
    for (const c of ev.causes) {
      if (c.kind === "model-output") {
        const srcKey = `model:${c.sourceModelId}`;
        if (lifelineXByKey.has(srcKey)) return srcKey;
      }
      if (c.kind === "external-store" && c.externalSource !== undefined) {
        const srcKey = `source:${c.externalSource.source}`;
        if (lifelineXByKey.has(srcKey)) return srcKey;
      }
      if (c.kind === "external") {
        const srcKey = `source:${c.descriptor.source}`;
        if (lifelineXByKey.has(srcKey)) return srcKey;
      }
      if (c.operationId !== undefined) {
        const upNode = nodeByOp.get(c.operationId);
        const upKey = upNode !== undefined ? lifelineKeyForNode(upNode) : undefined;
        if (upKey !== undefined && lifelineXByKey.has(upKey)) return upKey;
      }
    }
    return lifelineXByKey.has(CALLER_KEY) ? CALLER_KEY : lifelineSpecs[0]!.key;
  };

  const messages: SequenceMessageArrow[] = [];
  const notes: SequenceLifelineNote[] = [];
  const dividers: SequencePhaseDivider[] = [];
  const activations: SequenceActivationBar[] = [];

  interface OpenActivation {
    readonly key: string;
    readonly lifelineKey: string;
    readonly operationId: OperationId;
    category: SequenceActivationBar["category"];
    readonly startY: number;
    readonly depth: number;
    readonly callerKey: string;
    label: string;
  }

  const activeStacksByLifeline = new Map<string, OpenActivation[]>();
  const openActivationByOp = new Map<OperationId, OpenActivation>();

  const pushActivation = (
    lifelineKey: string,
    operationId: OperationId,
    category: SequenceActivationBar["category"],
    startY: number,
    callerKey: string,
    label: string,
  ): OpenActivation => {
    const stack = activeStacksByLifeline.get(lifelineKey) ?? [];
    const item: OpenActivation = {
      key: `act:${operationId}:${startY}`,
      lifelineKey,
      operationId,
      category,
      startY,
      depth: stack.length,
      callerKey,
      label,
    };
    stack.push(item);
    activeStacksByLifeline.set(lifelineKey, stack);
    openActivationByOp.set(operationId, item);
    return item;
  };

  const closeActivation = (operationId: OperationId, endY: number): OpenActivation | undefined => {
    const open = openActivationByOp.get(operationId);
    if (open === undefined) return undefined;
    openActivationByOp.delete(operationId);
    const stack = activeStacksByLifeline.get(open.lifelineKey);
    if (stack !== undefined) {
      const idx = stack.indexOf(open);
      if (idx >= 0) stack.splice(idx, 1);
    }
    const cx = lifelineXByKey.get(open.lifelineKey) ?? PAD_X;
    const barWidth = 12;
    const barX = cx - barWidth / 2 + open.depth * 6;
    activations.push({
      key: open.key,
      lifelineKey: open.lifelineKey,
      operationId: open.operationId,
      category: open.category,
      x: barX,
      y: open.startY,
      width: barWidth,
      height: Math.max(16, endY - open.startY),
      label: open.label,
    });
    return open;
  };

  let currentY = LIFELINE_START_Y + 14;
  const seenFlushKeys = new Set<number>();
  let hadPriorActivity = false;
  const seenExternalOpRow = new Set<OperationId>();

  for (const ev of allEvents) {
    const targetKey = lifelineKeyForEvent(ev, nodeByOp);
    if (targetKey === undefined || !lifelineXByKey.has(targetKey)) continue;
    const targetX = lifelineXByKey.get(targetKey)!;

    // Detect entry into a new microtask scheduler flush batch (each flush shares its flushOpId as parentOperationId)
    const isInitialEval =
      ev.type === "evaluation-started" &&
      ev.causes.length > 0 &&
      ev.causes.every((c) => c.kind === "initial");
    if (ev.type === "evaluation-started" && !isInitialEval && hadPriorActivity) {
      const flushKey = ev.parentOperationId ?? -ev.sequence;
      if (!seenFlushKeys.has(flushKey)) {
        seenFlushKeys.add(flushKey);
        dividers.push({
          key: `div:${flushKey}:${ev.sequence}`,
          y: currentY,
          label: "Microtask Scheduler Flush",
        });
        currentY += 28;
      }
    }
    hadPriorActivity = true;

    switch (ev.type) {
      case "signal-invoked": {
        const callerKey = resolveOriginLifelineKey(ev);
        const fromX = lifelineXByKey.get(callerKey) ?? targetX;
        const extBoundary = externalBoundaryByTargetOp.get(ev.operationId);
        const prefix = extBoundary !== undefined ? `[${extBoundary}] ` : "";
        messages.push({
          key: `msg:${ev.sequence}`,
          operationId: ev.operationId,
          fromX,
          toX: targetX,
          y: currentY,
          isSelf: callerKey === targetKey,
          style: "sync",
          label: `${prefix}.${ev.signal}(${ev.args.length})`,
        });
        pushActivation(
          targetKey,
          ev.operationId,
          "dispatch",
          currentY,
          callerKey,
          `Signal .${ev.signal}`,
        );
        currentY += ROW_STEP;
        break;
      }

      case "signal-returned": {
        const closed = closeActivation(ev.operationId, currentY);
        if (closed !== undefined && closed.callerKey !== closed.lifelineKey) {
          const toX = lifelineXByKey.get(closed.callerKey) ?? targetX;
          messages.push({
            key: `msg:${ev.sequence}`,
            operationId: ev.operationId,
            fromX: targetX,
            toX,
            y: currentY,
            isSelf: false,
            style: "return",
            label: `return .${ev.signal}`,
            durationLabel: `${ev.durationMs.toFixed(2)}ms`,
          });
          currentY += ROW_STEP - 6;
        } else {
          currentY += 12;
        }
        break;
      }

      case "signal-thrown": {
        const open = openActivationByOp.get(ev.operationId);
        if (open !== undefined) open.category = "error";
        const closed = closeActivation(ev.operationId, currentY);
        const toX =
          closed !== undefined && closed.callerKey !== closed.lifelineKey
            ? (lifelineXByKey.get(closed.callerKey) ?? targetX)
            : targetX;
        messages.push({
          key: `msg:${ev.sequence}`,
          operationId: ev.operationId,
          fromX: targetX,
          toX,
          y: currentY,
          isSelf: toX === targetX,
          style: "error",
          label: `✕ .${ev.signal} threw`,
          durationLabel: `${ev.durationMs.toFixed(2)}ms`,
        });
        currentY += ROW_STEP;
        break;
      }

      case "listener-delivered":
      case "slot-delivered": {
        const callerKey = resolveOriginLifelineKey(ev);
        const fromX = lifelineXByKey.get(callerKey) ?? targetX;
        const receiver = receiverLabel(ev);
        const via =
          ev.type === "listener-delivered" || (ev.delivery === "connected" && ev.signal !== undefined)
            ? `${ev.signal} → ${receiver}`
            : `${receiver}(${ev.args.length})`;
        messages.push({
          key: `msg:${ev.sequence}`,
          operationId: ev.operationId,
          fromX,
          toX: targetX,
          y: currentY,
          isSelf: callerKey === targetKey,
          style: "sync",
          label: via,
        });
        pushActivation(
          targetKey,
          ev.operationId,
          "dispatch",
          currentY,
          callerKey,
          receiver,
        );
        currentY += ROW_STEP;
        break;
      }

      case "listener-returned":
      case "slot-returned": {
        const closed = closeActivation(ev.operationId, currentY);
        if (closed !== undefined && closed.callerKey !== closed.lifelineKey) {
          const toX = lifelineXByKey.get(closed.callerKey) ?? targetX;
          messages.push({
            key: `msg:${ev.sequence}`,
            operationId: ev.operationId,
            fromX: targetX,
            toX,
            y: currentY,
            isSelf: false,
            style: "return",
            label: ev.type === "slot-returned" ? `done .${ev.slot}` : `done ${ev.callbackName}`,
            durationLabel: `${ev.durationMs.toFixed(2)}ms`,
          });
          currentY += ROW_STEP - 6;
        } else {
          currentY += 12;
        }
        break;
      }

      case "listener-thrown":
      case "slot-thrown": {
        const open = openActivationByOp.get(ev.operationId);
        if (open !== undefined) open.category = "error";
        const closed = closeActivation(ev.operationId, currentY);
        const toX =
          closed !== undefined && closed.callerKey !== closed.lifelineKey
            ? (lifelineXByKey.get(closed.callerKey) ?? targetX)
            : targetX;
        messages.push({
          key: `msg:${ev.sequence}`,
          operationId: ev.operationId,
          fromX: targetX,
          toX,
          y: currentY,
          isSelf: toX === targetX,
          style: "error",
          label: `✕ ${receiverLabel(ev)} threw`,
        });
        currentY += ROW_STEP;
        break;
      }

      case "state-enqueued": {
        const pathTag = ev.stateIdPath !== undefined ? ` (${ev.stateIdPath})` : "";
        notes.push({
          key: `note:${ev.sequence}`,
          operationId: ev.operationId,
          lifelineX: targetX,
          y: currentY,
          category: "state",
          label: `enqueue ${ev.hookKind}[${ev.hookIndex}]${pathTag}`,
        });
        currentY += 30;
        break;
      }

      case "input-enqueued": {
        const callerKey = resolveOriginLifelineKey(ev);
        const fromX = lifelineXByKey.get(callerKey) ?? targetX;
        messages.push({
          key: `msg:${ev.sequence}`,
          operationId: ev.operationId,
          fromX,
          toX: targetX,
          y: currentY,
          isSelf: callerKey === targetKey,
          style: "async",
          label: "setInput",
        });
        currentY += ROW_STEP - 4;
        break;
      }

      case "transaction-committed": {
        notes.push({
          key: `note:${ev.sequence}`,
          operationId: ev.operationId,
          lifelineX: targetX,
          y: currentY,
          category: "tx-commit",
          label: `Tx #${ev.transactionKey} commit (${ev.changes.length} Δ)`,
        });
        currentY += 30;
        break;
      }

      case "transaction-rolledback": {
        notes.push({
          key: `note:${ev.sequence}`,
          operationId: ev.operationId,
          lifelineX: targetX,
          y: currentY,
          category: "tx-rollback",
          label: `✕ Tx #${ev.transactionKey} rollback (${ev.reason})`,
        });
        currentY += 32;
        break;
      }

      case "evaluation-started": {
        // Draw async trigger arrow if driven by another Model's output or an external store
        // The position in ev.causes is part of each key: one evaluation can hold two causes
        // from the same source, and a cause carries no field that tells them apart.
        for (const [causeIndex, c] of ev.causes.entries()) {
          if (c.kind === "model-output") {
            const srcKey = `model:${c.sourceModelId}`;
            const fromX = lifelineXByKey.get(srcKey);
            if (fromX !== undefined && srcKey !== targetKey) {
              messages.push({
                key: `msg-cause:${ev.sequence}:obs:${c.sourceModelId}:${causeIndex}`,
                operationId: ev.operationId,
                fromX,
                toX: targetX,
                y: currentY,
                isSelf: false,
                style: "async",
                label: "useModel output Δ",
              });
              currentY += 30;
            }
          } else if (c.kind === "external-store" && c.externalSource !== undefined) {
            const srcKey = `source:${c.externalSource.source}`;
            const fromX = lifelineXByKey.get(srcKey);
            if (fromX !== undefined && srcKey !== targetKey) {
              messages.push({
                key: `msg-cause:${ev.sequence}:ext:${c.externalSource.source}:${causeIndex}`,
                operationId: ev.operationId,
                fromX,
                toX: targetX,
                y: currentY,
                isSelf: false,
                style: "async",
                label: c.externalSource.label ?? "external-store notify",
              });
              currentY += 30;
            }
          }
        }
        pushActivation(
          targetKey,
          ev.operationId,
          "evaluation",
          currentY,
          targetKey,
          `Evaluate (attempt ${ev.attempt})`,
        );
        currentY += 16;
        break;
      }

      case "evaluation-completed": {
        const open = openActivationByOp.get(ev.operationId);
        if (open !== undefined && ev.outcome === "error") {
          open.category = "error";
        }
        notes.push({
          key: `note:${ev.sequence}`,
          operationId: ev.operationId,
          lifelineX: targetX,
          y: currentY,
          category: ev.outcome === "error" ? "tx-rollback" : "tx-commit",
          label: `eval → ${ev.outcome} (${ev.durationMs.toFixed(2)}ms)`,
        });
        currentY += 24;
        closeActivation(ev.operationId, currentY);
        currentY += 10;
        break;
      }

      case "snapshot-published": {
        if (ev.subscriberCount > 0 && lifelineXByKey.has(CALLER_KEY)) {
          messages.push({
            key: `msg:${ev.sequence}`,
            operationId: ev.operationId,
            fromX: targetX,
            toX: lifelineXByKey.get(CALLER_KEY)!,
            y: currentY,
            isSelf: false,
            style: "async",
            label: `publish ${ev.path} (${ev.subscriberCount} subs)`,
          });
          currentY += ROW_STEP - 4;
        } else {
          notes.push({
            key: `note:${ev.sequence}`,
            operationId: ev.operationId,
            lifelineX: targetX,
            y: currentY,
            category: "snapshot",
            label: `publish ${ev.path}`,
          });
          currentY += 28;
        }
        break;
      }

      case "future-transition": {
        if (
          ev.transition === "started" ||
          ev.transition === "fulfilled" ||
          ev.transition === "rejected" ||
          ev.transition === "cancelled"
        ) {
          notes.push({
            key: `note:${ev.sequence}`,
            operationId: ev.operationId,
            lifelineX: targetX,
            y: currentY,
            category: ev.transition === "rejected" ? "tx-rollback" : "async",
            label: `useFuture[${ev.hookIndex}] #${ev.runKey} → ${ev.transition}`,
          });
          currentY += 30;
        }
        break;
      }

      case "resource-transition": {
        if (
          ev.transition === "opening" ||
          ev.transition === "opened" ||
          ev.transition === "open-failed" ||
          ev.transition === "closed" ||
          ev.transition === "aborted"
        ) {
          notes.push({
            key: `note:${ev.sequence}`,
            operationId: ev.operationId,
            lifelineX: targetX,
            y: currentY,
            category: ev.transition === "open-failed" ? "tx-rollback" : "async",
            label: `useResource[${ev.hookIndex}] → ${ev.transition}`,
          });
          currentY += 30;
        }
        break;
      }

      case "machine-event": {
        if (ev.eventKind === "command") {
          notes.push({
            key: `note:${ev.sequence}`,
            operationId: ev.operationId,
            lifelineX: targetX,
            y: currentY,
            category: "async",
            label: `useMachine[${ev.hookIndex}] cmd ${ev.command ?? ""}`.trim(),
          });
          currentY += 28;
        }
        break;
      }

      case "external-operation": {
        if (seenExternalOpRow.has(ev.operationId)) {
          break;
        }
        seenExternalOpRow.add(ev.operationId);
        const node = nodeByOp.get(ev.operationId);
        const terminalEv = node?.events.find(
          (e): e is Extract<InspectionEvent, { type: "external-operation" }> =>
            e.type === "external-operation" &&
            (e.status === "completed" || e.status === "failed" || e.status === "cancelled"),
        );
        const failed = ev.status === "failed" || terminalEv?.status === "failed";
        const durMs = terminalEv?.durationMs ?? ev.durationMs;
        const originKey = resolveOriginLifelineKey(ev);
        const fromX = lifelineXByKey.get(originKey) ?? targetX;
        const displayLabel = node !== undefined ? causalityNodeLabel(node).replace(/^\[[^\]]+\]\s*/, "") : ev.label;
        if (originKey !== targetKey) {
          messages.push({
            key: `msg:${ev.sequence}`,
            operationId: ev.operationId,
            fromX,
            toX: targetX,
            y: currentY,
            isSelf: false,
            style: failed ? "error" : "async",
            label: displayLabel,
            ...(durMs !== undefined ? { durationLabel: `${durMs.toFixed(1)}ms` } : {}),
          });
          pushActivation(targetKey, ev.operationId, failed ? "error" : "external", currentY, originKey, displayLabel);
          closeActivation(ev.operationId, currentY + 18);
          currentY += ROW_STEP;
        } else {
          notes.push({
            key: `note:${ev.sequence}`,
            operationId: ev.operationId,
            lifelineX: targetX,
            y: currentY,
            category: failed ? "tx-rollback" : "async",
            label: displayLabel,
          });
          currentY += 30;
        }
        break;
      }

      default:
        break;
    }
  }

  // Close any unclosed in-progress activations at the bottom of the diagram
  for (const opId of [...openActivationByOp.keys()]) {
    closeActivation(opId, currentY + 8);
  }

  const bottomY = Math.max(LIFELINE_START_Y + 90, currentY + 24);
  const totalWidth = Math.max(
    680,
    PAD_X * 2 + Math.max(0, lifelineSpecs.length - 1) * COL_SPACING + 40,
  );
  const totalHeight = bottomY + 32;

  const lifelines: SequenceLifeline[] = lifelineSpecs.map((spec) => ({
    key: spec.key,
    kind: spec.kind,
    label: spec.label,
    subLabel: spec.subLabel,
    ...(spec.modelId !== undefined ? { modelId: spec.modelId } : {}),
    centerX: lifelineXByKey.get(spec.key)!,
    headerWidth: 176,
    topY: HEADER_TOP_Y,
    bottomY,
  }));

  return {
    width: totalWidth,
    height: totalHeight,
    lifelines,
    activations,
    messages,
    notes,
    dividers,
  };
}

// ============================================================================
// 2. UML Timing Diagram Layout
// ============================================================================

export type TimingStateKind =
  | "idle"
  | "dispatch"
  | "queued"
  | "evaluating"
  | "effect"
  | "async-pending"
  | "async-done"
  | "error";

export interface TimingStateSegment {
  readonly key: string;
  readonly operationId?: OperationId;
  readonly state: TimingStateKind;
  readonly label: string;
  readonly detail: string;
  readonly x1: number;
  readonly x2: number;
  readonly level: 0 | 1 | 2;
}

export interface TimingTrack {
  readonly key: string;
  readonly kind: "model" | "external-source";
  readonly label: string;
  readonly subLabel: string;
  readonly modelId?: ModelId;
  readonly y: number;
  readonly height: number;
  readonly segments: readonly TimingStateSegment[];
  readonly waveformPath: string;
}

export interface TimingRulerTick {
  readonly key: string;
  readonly x: number;
  readonly timeOffsetMs: number;
  readonly label: string;
}

export interface TimingGapBreak {
  readonly key: string;
  readonly x: number;
  readonly skippedMs: number;
  readonly label: string;
}

export interface TimingCausalArrow {
  readonly key: string;
  readonly fromOperationId: OperationId;
  readonly toOperationId: OperationId;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly label: string;
  readonly isAsync: boolean;
}

export interface TimingDiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly headerWidth: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly rulerTopY: number;
  readonly rulerBottomY: number;
  readonly totalDurationMs: number;
  readonly ticks: readonly TimingRulerTick[];
  readonly gapBreaks: readonly TimingGapBreak[];
  readonly tracks: readonly TimingTrack[];
  readonly arrows: readonly TimingCausalArrow[];
}

interface RawTimingSpan {
  readonly trackKey: string;
  readonly operationId: OperationId;
  readonly state: Exclude<TimingStateKind, "idle">;
  readonly priority: number;
  readonly startSeq: number;
  readonly endSeq: number;
  readonly startTime: number;
  readonly endTime: number;
  readonly label: string;
  readonly detail: string;
}

function levelForTimingState(state: TimingStateKind): 0 | 1 | 2 {
  switch (state) {
    case "idle":
      return 0;
    case "queued":
    case "async-pending":
      return 1;
    case "dispatch":
    case "evaluating":
    case "effect":
    case "async-done":
    case "error":
      return 2;
  }
}

export function layoutCausalityTiming(
  graph: CausalityGraph,
  models: readonly RecordedModelSummary[] = [],
  options?: { readonly compressGaps?: boolean },
): TimingDiagramLayout {
  const compressGaps = options?.compressGaps ?? true;
  const HEADER_WIDTH = 196;
  const PLOT_LEFT = HEADER_WIDTH + 20;
  const RULER_TOP_Y = 34;

  if (graph.nodes.length === 0) {
    return {
      width: 720,
      height: 260,
      headerWidth: HEADER_WIDTH,
      plotLeft: PLOT_LEFT,
      plotRight: 680,
      rulerTopY: RULER_TOP_Y,
      rulerBottomY: 220,
      totalDurationMs: 0,
      ticks: [],
      gapBreaks: [],
      tracks: [],
      arrows: [],
    };
  }

  const modelNames = buildModelNameLookup(models, graph);
  const nodeByOp = new Map<OperationId, CausalityNode>();
  for (const node of graph.nodes) nodeByOp.set(node.operationId, node);

  const allEvents: InspectionEvent[] = [];
  const seenSeq = new Set<number>();
  for (const node of graph.nodes) {
    for (const ev of node.events) {
      if (!seenSeq.has(ev.sequence)) {
        seenSeq.add(ev.sequence);
        allEvents.push(ev);
      }
    }
  }
  allEvents.sort((a, b) => a.sequence - b.sequence);

  if (allEvents.length === 0) {
    return {
      width: 720,
      height: 260,
      headerWidth: HEADER_WIDTH,
      plotLeft: PLOT_LEFT,
      plotRight: 680,
      rulerTopY: RULER_TOP_Y,
      rulerBottomY: 220,
      totalDurationMs: 0,
      ticks: [],
      gapBreaks: [],
      tracks: [],
      arrows: [],
    };
  }

  // Track discovery in first-appearance order
  const trackSpecs: Array<{
    readonly key: string;
    readonly kind: TimingTrack["kind"];
    readonly label: string;
    readonly subLabel: string;
    readonly modelId?: ModelId;
  }> = [];
  const seenTracks = new Set<string>();

  for (const ev of allEvents) {
    if (ev.modelId !== undefined) {
      const key = `model:${ev.modelId}`;
      if (!seenTracks.has(key)) {
        seenTracks.add(key);
        const name = modelNames.get(ev.modelId) ?? "Model";
        const summary = models.find((m) => m.id === ev.modelId);
        trackSpecs.push({
          key,
          kind: "model",
          label: `${name} #${ev.modelId}`,
          subLabel: summary !== undefined ? summary.status : "Model lifeline",
          modelId: ev.modelId,
        });
      }
    } else if (ev.type === "external-operation") {
      const key = `source:${ev.source}`;
      if (!seenTracks.has(key)) {
        seenTracks.add(key);
        trackSpecs.push({
          key,
          kind: "external-source",
          label: `[${ev.source}]`,
          subLabel: "External subsystem",
        });
      }
    }
  }

  // Build ordered checkpoints (every event sequence + synthetic +1 end boundary)
  interface TimeCheckpoint {
    readonly seq: number;
    readonly timestamp: number;
  }
  const checkpoints: TimeCheckpoint[] = [];
  let runningMaxTime = allEvents[0]!.timestamp;
  for (const ev of allEvents) {
    const t = Math.max(runningMaxTime, ev.timestamp);
    runningMaxTime = t;
    checkpoints.push({ seq: ev.sequence, timestamp: t });
  }
  const lastEv = allEvents[allEvents.length - 1]!;
  const tailSeq = lastEv.sequence + 1;
  checkpoints.push({ seq: tailSeq, timestamp: runningMaxTime });

  const baseTime = checkpoints[0]!.timestamp;
  const totalDurationMs = Math.max(0, runningMaxTime - baseTime);

  // Map each checkpoint to an X coordinate with readable minimum pulse width & optional idle-gap compression
  const xBySeq = new Map<number, number>();
  const gapBreaks: TimingGapBreak[] = [];
  const MIN_STEP_PX = 92;
  const GAP_THRESHOLD_MS = 8;
  const COMPRESSED_GAP_PX = 112;
  const LINEAR_MAX_PLOT_WIDTH = 1400;

  let curX = PLOT_LEFT;
  xBySeq.set(checkpoints[0]!.seq, curX);

  for (let i = 1; i < checkpoints.length; i += 1) {
    const prev = checkpoints[i - 1]!;
    const curr = checkpoints[i]!;
    const dt = Math.max(0, curr.timestamp - prev.timestamp);

    let stepPx: number;
    if (i === checkpoints.length - 1) {
      stepPx = 38;
    } else if (compressGaps) {
      if (dt > GAP_THRESHOLD_MS) {
        stepPx = COMPRESSED_GAP_PX;
        gapBreaks.push({
          key: `gap:${prev.seq}-${curr.seq}`,
          x: curX + stepPx / 2,
          skippedMs: dt,
          label: `// +${dt.toFixed(1)}ms //`,
        });
      } else {
        stepPx = MIN_STEP_PX + Math.min(28, dt * 6);
      }
    } else {
      const propPx =
        totalDurationMs > 0 ? (dt / totalDurationMs) * LINEAR_MAX_PLOT_WIDTH : 0;
      stepPx = Math.max(24, propPx);
    }

    curX += stepPx;
    xBySeq.set(curr.seq, curX);
  }

  const plotRight = Math.max(PLOT_LEFT + 440, curX);
  xBySeq.set(tailSeq, plotRight);

  const seqAtOrAfter = (targetSeq: number): number => {
    if (xBySeq.has(targetSeq)) return targetSeq;
    for (const cp of checkpoints) {
      if (cp.seq >= targetSeq) return cp.seq;
    }
    return tailSeq;
  };

  const nextCheckpointSeq = (seq: number): number => {
    for (const cp of checkpoints) {
      if (cp.seq > seq) return cp.seq;
    }
    return tailSeq;
  };

  // Extract raw timing spans per track from graph nodes & events
  const rawSpans: RawTimingSpan[] = [];
  const pendingQueueStartByModel = new Map<
    ModelId,
    { readonly seq: number; readonly time: number; readonly opId: OperationId; readonly label: string }
  >();

  // Pre-index evaluation-started per model so state-enqueued knows where its Queued wait ends
  const evalStartsByModel = new Map<ModelId, Array<{ seq: number; time: number }>>();
  for (const ev of allEvents) {
    if (ev.type === "evaluation-started") {
      const list = evalStartsByModel.get(ev.modelId) ?? [];
      list.push({ seq: ev.sequence, time: ev.timestamp });
      evalStartsByModel.set(ev.modelId, list);
    }
  }

  for (const node of graph.nodes) {
    const evs = [...node.events].sort((a, b) => a.sequence - b.sequence);
    if (evs.length === 0) continue;
    const first = evs[0]!;
    const last = evs[evs.length - 1]!;

    if (first.type === "signal-invoked") {
      const endEv = evs.find((e) => e.type === "signal-returned" || e.type === "signal-thrown");
      const endSeq = endEv !== undefined ? endEv.sequence : nextCheckpointSeq(first.sequence);
      const threw = endEv?.type === "signal-thrown";
      const dur = endEv !== undefined && "durationMs" in endEv ? ` (${endEv.durationMs.toFixed(2)}ms)` : "";
      rawSpans.push({
        trackKey: `model:${first.modelId}`,
        operationId: node.operationId,
        state: threw ? "error" : "dispatch",
        priority: 30,
        startSeq: first.sequence,
        endSeq: endSeq === first.sequence ? nextCheckpointSeq(first.sequence) : endSeq,
        startTime: first.timestamp,
        endTime: endEv?.timestamp ?? first.timestamp,
        label: `.${first.signal}()`,
        detail: `Signal .${first.signal}${threw ? " [threw]" : ""}${dur}`,
      });
    } else if (first.type === "slot-delivered" || first.type === "listener-delivered") {
      const endEv = evs.find(
        (e) =>
          e.type === "slot-returned" || e.type === "slot-thrown" ||
          e.type === "listener-returned" || e.type === "listener-thrown",
      );
      const endSeq = endEv !== undefined ? endEv.sequence : nextCheckpointSeq(first.sequence);
      const threw = endEv?.type === "slot-thrown" || endEv?.type === "listener-thrown";
      const receiver = receiverLabel(first);
      const dur = endEv !== undefined && "durationMs" in endEv ? ` (${endEv.durationMs.toFixed(2)}ms)` : "";
      rawSpans.push({
        trackKey: `model:${first.modelId}`,
        operationId: node.operationId,
        state: threw ? "error" : "dispatch",
        priority: 30,
        startSeq: first.sequence,
        endSeq: endSeq === first.sequence ? nextCheckpointSeq(first.sequence) : endSeq,
        startTime: first.timestamp,
        endTime: endEv?.timestamp ?? first.timestamp,
        label: receiver,
        detail: `${receiver}${threw ? " [threw]" : ""}${dur}`,
      });
    } else if (first.type === "evaluation-started") {
      const endEv = evs.find((e) => e.type === "evaluation-completed");
      const endSeq = endEv !== undefined ? endEv.sequence : nextCheckpointSeq(first.sequence);
      const outcome = endEv?.type === "evaluation-completed" ? endEv.outcome : "commit";
      const dur =
        endEv?.type === "evaluation-completed" ? ` (${endEv.durationMs.toFixed(2)}ms)` : "";
      rawSpans.push({
        trackKey: `model:${first.modelId}`,
        operationId: node.operationId,
        state: outcome === "error" ? "error" : "evaluating",
        priority: 40,
        startSeq: first.sequence,
        endSeq: endSeq === first.sequence ? nextCheckpointSeq(first.sequence) : endSeq,
        startTime: first.timestamp,
        endTime: endEv?.timestamp ?? first.timestamp,
        label: `Eval → ${outcome}`,
        detail: `Evaluation #${first.attempt} → ${outcome}${dur}`,
      });
      pendingQueueStartByModel.delete(first.modelId);
    } else if (first.type === "state-enqueued" || first.type === "input-enqueued") {
      const mId = first.modelId;
      const evalList = evalStartsByModel.get(mId) ?? [];
      const nextEval = evalList.find((item) => item.seq > first.sequence);
      const endSeq = nextEval !== undefined ? nextEval.seq : nextCheckpointSeq(first.sequence);
      const queueLabel =
        first.type === "state-enqueued"
          ? `Queued (${first.hookKind}[${first.hookIndex}])`
          : "Queued (input)";
      rawSpans.push({
        trackKey: `model:${mId}`,
        operationId: node.operationId,
        state: "queued",
        priority: 10,
        startSeq: first.sequence,
        endSeq,
        startTime: first.timestamp,
        endTime: nextEval?.time ?? first.timestamp,
        label: "Queued",
        detail: queueLabel,
      });
    } else if (first.type === "transaction-rolledback") {
      rawSpans.push({
        trackKey: `model:${first.modelId}`,
        operationId: node.operationId,
        state: "error",
        priority: 35,
        startSeq: first.sequence,
        endSeq: nextCheckpointSeq(last.sequence),
        startTime: first.timestamp,
        endTime: last.timestamp,
        label: `Tx #${first.transactionKey} Rollback`,
        detail: `Transaction #${first.transactionKey} rolled back (${first.reason})`,
      });
    } else if (first.type === "effect-executed" || first.type === "snapshot-published") {
      if (first.modelId !== undefined) {
        const lbl =
          first.type === "effect-executed"
            ? `Effect[${first.hookIndex}]`
            : `Publish ${first.path}`;
        rawSpans.push({
          trackKey: `model:${first.modelId}`,
          operationId: node.operationId,
          state: "effect",
          priority: 22,
          startSeq: first.sequence,
          endSeq: nextCheckpointSeq(last.sequence),
          startTime: first.timestamp,
          endTime: last.timestamp,
          label: lbl,
          detail: lbl,
        });
      }
    } else if (first.type === "future-transition" || first.type === "resource-transition") {
      const terminal = last;
      const isErr =
        (terminal.type === "future-transition" && terminal.transition === "rejected") ||
        (terminal.type === "resource-transition" && terminal.transition === "open-failed");
      const isPending =
        evs.length === 1 &&
        ((first.type === "future-transition" &&
          (first.transition === "started" || first.transition === "pending")) ||
          (first.type === "resource-transition" && first.transition === "opening"));
      const lbl =
        terminal.type === "future-transition"
          ? `Future[${terminal.hookIndex}] ${terminal.transition}`
          : terminal.type === "resource-transition"
            ? `Resource[${terminal.hookIndex}] ${terminal.transition}`
            : causalityNodeLabel(node);
      rawSpans.push({
        trackKey: `model:${first.modelId}`,
        operationId: node.operationId,
        state: isErr ? "error" : isPending ? "async-pending" : "async-done",
        priority: isPending ? 15 : 25,
        startSeq: first.sequence,
        endSeq:
          last.sequence > first.sequence ? last.sequence : nextCheckpointSeq(first.sequence),
        startTime: first.timestamp,
        endTime: last.timestamp,
        label: lbl,
        detail: lbl,
      });
    } else if (first.type === "external-operation") {
      const isFailed = evs.some((e) => e.type === "external-operation" && e.status === "failed");
      const cleanLabel = causalityNodeLabel(node).replace(/^\[[^\]]+\]\s*/, "");
      rawSpans.push({
        trackKey: `source:${first.source}`,
        operationId: node.operationId,
        state: isFailed ? "error" : evs.length > 1 ? "async-done" : "async-pending",
        priority: 25,
        startSeq: first.sequence,
        endSeq:
          last.sequence > first.sequence ? last.sequence : nextCheckpointSeq(first.sequence),
        startTime: first.timestamp,
        endTime: last.timestamp,
        label: cleanLabel,
        detail: causalityNodeLabel(node),
      });
    }
  }

  // Build tracks with non-overlapping elementary interval sweep + continuous digital step-waveform
  const TRACK_HEIGHT = 84;
  const TRACK_GAP = 14;
  const TRACKS_START_Y = RULER_TOP_Y + 20;

  const opAnchorPos = new Map<
    OperationId,
    { readonly trackKey: string; readonly xStart: number; readonly xEnd: number; readonly yMid: number }
  >();

  const tracks: TimingTrack[] = trackSpecs.map((spec, trackIdx) => {
    const trackY = TRACKS_START_Y + trackIdx * (TRACK_HEIGHT + TRACK_GAP);
    const spans = rawSpans.filter((s) => s.trackKey === spec.key);

    const boundaries = new Set<number>([checkpoints[0]!.seq, tailSeq]);
    for (const s of spans) {
      boundaries.add(seqAtOrAfter(s.startSeq));
      boundaries.add(seqAtOrAfter(s.endSeq));
    }
    const sortedSeqs = [...boundaries].sort((a, b) => a - b);

    const segments: TimingStateSegment[] = [];
    for (let i = 0; i < sortedSeqs.length - 1; i += 1) {
      const s0 = sortedSeqs[i]!;
      const s1 = sortedSeqs[i + 1]!;
      const x1 = xBySeq.get(s0) ?? PLOT_LEFT;
      const x2 = xBySeq.get(s1) ?? plotRight;
      if (x2 <= x1) continue;

      let best: RawTimingSpan | undefined;
      for (const candidate of spans) {
        const cs0 = seqAtOrAfter(candidate.startSeq);
        const cs1 = seqAtOrAfter(candidate.endSeq);
        if (cs0 <= s0 && cs1 >= s1) {
          if (best === undefined || candidate.priority >= best.priority) {
            best = candidate;
          }
        }
      }

      const state: TimingStateKind = best?.state ?? "idle";
      const level = levelForTimingState(state);
      const prev = segments[segments.length - 1];
      if (
        prev !== undefined &&
        prev.state === state &&
        prev.operationId === best?.operationId &&
        prev.label === (best?.label ?? "Idle")
      ) {
        segments[segments.length - 1] = {
          ...prev,
          x2,
        };
      } else {
        segments.push({
          key: `${spec.key}:seg:${i}`,
          ...(best !== undefined ? { operationId: best.operationId } : {}),
          state,
          label: best?.label ?? "Idle",
          detail: best?.detail ?? "Idle",
          x1,
          x2,
          level,
        });
      }
    }

    // Record op anchors for cross-track causal transition arrows
    const yMid = trackY + TRACK_HEIGHT / 2;
    for (const seg of segments) {
      if (seg.operationId !== undefined) {
        const prevAnchor = opAnchorPos.get(seg.operationId);
        if (prevAnchor === undefined) {
          opAnchorPos.set(seg.operationId, {
            trackKey: spec.key,
            xStart: seg.x1,
            xEnd: seg.x2,
            yMid,
          });
        } else {
          opAnchorPos.set(seg.operationId, {
            trackKey: spec.key,
            xStart: Math.min(prevAnchor.xStart, seg.x1),
            xEnd: Math.max(prevAnchor.xEnd, seg.x2),
            yMid,
          });
        }
      }
    }

    // Build UML digital step-waveform SVG path
    const yForLevel = (lvl: 0 | 1 | 2): number => {
      if (lvl === 2) return trackY + 18;
      if (lvl === 1) return trackY + 42;
      return trackY + 66;
    };

    const pathParts: string[] = [];
    segments.forEach((seg, idx) => {
      const y = yForLevel(seg.level);
      if (idx === 0) {
        pathParts.push(`M ${seg.x1} ${y} L ${seg.x2} ${y}`);
      } else {
        pathParts.push(`L ${seg.x1} ${y} L ${seg.x2} ${y}`);
      }
    });

    return {
      key: spec.key,
      kind: spec.kind,
      label: spec.label,
      subLabel: spec.subLabel,
      ...(spec.modelId !== undefined ? { modelId: spec.modelId } : {}),
      y: trackY,
      height: TRACK_HEIGHT,
      segments,
      waveformPath: pathParts.join(" "),
    };
  });

  // Cross-track causal arrows from graph.edges
  const arrows: TimingCausalArrow[] = [];
  for (const edge of graph.edges) {
    const fromAnchor = opAnchorPos.get(edge.fromOperationId);
    const toAnchor = opAnchorPos.get(edge.toOperationId);
    if (fromAnchor === undefined || toAnchor === undefined) continue;
    if (fromAnchor.trackKey === toAnchor.trackKey) continue;

    const x1 = Math.min(fromAnchor.xEnd, toAnchor.xStart);
    const x2 = toAnchor.xStart;
    arrows.push({
      key: `t-arrow:${edge.fromOperationId}->${edge.toOperationId}:${edge.relation}:${edge.causeKind ?? ""}`,
      fromOperationId: edge.fromOperationId,
      toOperationId: edge.toOperationId,
      x1,
      y1: fromAnchor.yMid,
      x2: Math.max(x1, x2),
      y2: toAnchor.yMid,
      label: edge.causeKind ?? edge.relation,
      isAsync: edge.relation !== "parent",
    });
  }

  // Build readable non-crowded time ruler ticks
  const ticks: TimingRulerTick[] = [];
  let lastTickX = -999;
  checkpoints.forEach((cp, idx) => {
    const x = xBySeq.get(cp.seq) ?? PLOT_LEFT;
    const isLast = idx === checkpoints.length - 1;
    if (x - lastTickX >= 78 || idx === 0 || isLast) {
      const offset = Math.max(0, cp.timestamp - baseTime);
      ticks.push({
        key: `tick:${cp.seq}`,
        x,
        timeOffsetMs: offset,
        label: `+${offset.toFixed(2)}ms`,
      });
      lastTickX = x;
    }
  });

  const rulerBottomY =
    TRACKS_START_Y +
    tracks.length * TRACK_HEIGHT +
    Math.max(0, tracks.length - 1) * TRACK_GAP +
    14;
  const totalWidth = plotRight + 48;
  const totalHeight = Math.max(260, rulerBottomY + 34);

  return {
    width: totalWidth,
    height: totalHeight,
    headerWidth: HEADER_WIDTH,
    plotLeft: PLOT_LEFT,
    plotRight,
    rulerTopY: RULER_TOP_Y,
    rulerBottomY,
    totalDurationMs,
    ticks,
    gapBreaks,
    tracks,
    arrows,
  };
}
