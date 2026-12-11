import type {
  CausalityEdge,
  CausalityGraph,
  CausalityNode,
  ModelId,
  ModelRelation,
  ModelSummary,
  OperationId,
  RelationshipGraph,
  UnobservedCausalBoundary,
} from "behavon/inspector";
import { ruleInputActivityKey } from "../models/recent-activity.js";

export interface PositionedCausalityNode {
  readonly key: string;
  readonly kind: "operation" | "boundary";
  readonly operationId?: OperationId;
  readonly node?: CausalityNode;
  readonly boundary?: UnobservedCausalBoundary;
  readonly label: string;
  readonly subLabel: string;
  readonly category:
    | "signal-slot"
    | "state-tx"
    | "evaluation"
    | "effect-snapshot"
    | "async-machine"
    | "external"
    | "boundary";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly isRoot: boolean;
}

export interface PositionedCausalityEdge {
  readonly key: string;
  readonly fromKey: string;
  readonly toKey: string;
  readonly relation: CausalityEdge["relation"] | "boundary";
  readonly label: string;
  readonly path: string;
  readonly labelX: number;
  readonly labelY: number;
}

export interface CausalityDagLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PositionedCausalityNode[];
  readonly edges: readonly PositionedCausalityEdge[];
}

/** An older Behavon sends no label for an event type it does not know. */
export function causalityNodeLabel(node: CausalityNode): string {
  return (node.label as string | undefined) ?? node.primaryType;
}

function categorizePrimaryType(
  type: CausalityNode["primaryType"],
): PositionedCausalityNode["category"] {
  switch (type) {
    case "signal-invoked":
    case "signal-returned":
    case "signal-thrown":
    case "slot-delivered":
    case "slot-returned":
    case "slot-thrown":
    case "listener-delivered":
    case "listener-returned":
    case "listener-thrown":
    case "rule-facts-loaded":
    case "rule-asked":
    case "rule-decided":
    case "rule-bindings-changed":
    case "connection-changed":
      return "signal-slot";
    case "state-enqueued":
    case "input-enqueued":
    case "transaction-started":
    case "transaction-staged":
    case "transaction-committed":
    case "transaction-rolledback":
      return "state-tx";
    case "model-created":
    case "model-disposed":
    case "disposed-access":
    case "model-scheduled":
    case "flush-started":
    case "flush-completed":
    case "evaluation-started":
    case "evaluation-completed":
    case "model-committed":
      return "evaluation";
    case "effect-executed":
    case "snapshot-published":
      return "effect-snapshot";
    case "future-transition":
    case "resource-transition":
    case "machine-event":
      return "async-machine";
    case "external-operation":
      return "external";
    default:
      // A type sent by another Behavon version.
      void (type satisfies never);
      return "external";
  }
}

function cubicPath(x1: number, y1: number, x2: number, y2: number, curvatureOffset = 0): {
  readonly path: string;
  readonly midX: number;
  readonly midY: number;
} {
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.48);
  const cy1 = y1 + curvatureOffset;
  const cy2 = y2 + curvatureOffset;
  const path = `M ${x1} ${y1} C ${x1 + dx} ${cy1}, ${x2 - dx} ${cy2}, ${x2} ${y2}`;
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2 + curvatureOffset * 0.6;
  return { path, midX, midY };
}

export function layoutCausalityDag(graph: CausalityGraph): CausalityDagLayout {
  if (graph.nodes.length === 0) {
    return { width: 640, height: 260, nodes: [], edges: [] };
  }

  const NODE_WIDTH = 276;
  const NODE_HEIGHT = 68;
  const COL_GAP = 104;
  const ROW_GAP = 26;
  const PAD_X = 40;
  const PAD_Y = 40;

  const nodeMap = new Map<OperationId, CausalityNode>();
  for (const node of graph.nodes) nodeMap.set(node.operationId, node);

  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  const allKeys: string[] = [];

  for (const node of graph.nodes) {
    const key = `op:${node.operationId}`;
    allKeys.push(key);
    incoming.set(key, new Set());
    outgoing.set(key, new Set());
  }

  const boundaryEntries: Array<{ readonly key: string; readonly boundary: UnobservedCausalBoundary }> = [];
  graph.unobservedBoundaries.forEach((boundary, idx) => {
    const bKey = `boundary:${idx}`;
    const targetKey = `op:${boundary.targetOperationId}`;
    if (!incoming.has(targetKey)) return;
    boundaryEntries.push({ key: bKey, boundary });
    allKeys.push(bKey);
    incoming.set(bKey, new Set());
    outgoing.set(bKey, new Set([targetKey]));
    incoming.get(targetKey)!.add(bKey);
  });

  for (const edge of graph.edges) {
    const fromKey = `op:${edge.fromOperationId}`;
    const toKey = `op:${edge.toOperationId}`;
    if (!incoming.has(fromKey) || !incoming.has(toKey) || fromKey === toKey) continue;
    outgoing.get(fromKey)!.add(toKey);
    incoming.get(toKey)!.add(fromKey);
  }

  // Longest-path topological layering (Kahn's algorithm). `skipped` holds edges left out of ranking.
  const skipped = new Set<string>();
  const edgeId = (from: string, to: string): string => `${from}\u0000${to}`;
  const rankNodes = (): { readonly rank: Map<string, number>; readonly visited: Set<string> } => {
    const inDegree = new Map<string, number>();
    const rank = new Map<string, number>();
    for (const key of allKeys) {
      let degree = 0;
      for (const from of incoming.get(key)!) if (!skipped.has(edgeId(from, key))) degree += 1;
      inDegree.set(key, degree);
      rank.set(key, 0);
    }
    const queue: string[] = allKeys.filter((k) => (inDegree.get(k) ?? 0) === 0);
    const visited = new Set<string>();
    let queueCursor = 0;
    while (queueCursor < queue.length) {
      const current = queue[queueCursor++]!;
      visited.add(current);
      const curRank = rank.get(current) ?? 0;
      for (const next of outgoing.get(current) ?? []) {
        if (skipped.has(edgeId(current, next))) continue;
        const candidateRank = curRank + 1;
        if (candidateRank > (rank.get(next) ?? 0)) {
          rank.set(next, candidateRank);
        }
        const nextDeg = (inDegree.get(next) ?? 1) - 1;
        inDegree.set(next, nextDeg);
        if (nextDeg <= 0 && !visited.has(next)) {
          queue.push(next);
        }
      }
    }
    return { rank, visited };
  };

  let { rank, visited } = rankNodes();
  if (visited.size < allKeys.length) {
    // A cycle (an operation ID that received a later event again): among the operations Kahn could not
    // place, an edge that goes back in time (by timestamp, then operation ID) is left out of ranking,
    // so causes stay left of their effects. Graphs without a cycle are laid out as before.
    const order = (key: string): readonly [number, number] => {
      const node = nodeMap.get(Number(key.slice(3)))!;
      return [node.timestamp, node.operationId];
    };
    for (const from of allKeys) {
      if (visited.has(from) || !from.startsWith("op:")) continue;
      const [fromTime, fromId] = order(from);
      for (const to of outgoing.get(from)!) {
        if (visited.has(to) || !to.startsWith("op:")) continue;
        const [toTime, toId] = order(to);
        if (toTime < fromTime || (toTime === fromTime && toId < fromId)) skipped.add(edgeId(from, to));
      }
    }
    ({ rank, visited } = rankNodes());
  }

  const columns = new Map<number, string[]>();
  let maxRank = 0;
  for (const key of allKeys) {
    const r = rank.get(key) ?? 0;
    if (r > maxRank) maxRank = r;
    const list = columns.get(r) ?? [];
    list.push(key);
    columns.set(r, list);
  }

  // Barycenter ordering pass within each rank to reduce crossings
  const rowOrder = new Map<string, number>();
  for (let r = 0; r <= maxRank; r += 1) {
    const col = columns.get(r) ?? [];
    if (r > 0) {
      col.sort((left, right) => {
        const leftParents = [...(incoming.get(left) ?? [])];
        const rightParents = [...(incoming.get(right) ?? [])];
        const leftAvg = leftParents.length === 0
          ? 0
          : leftParents.reduce((acc, p) => acc + (rowOrder.get(p) ?? 0), 0) / leftParents.length;
        const rightAvg = rightParents.length === 0
          ? 0
          : rightParents.reduce((acc, p) => acc + (rowOrder.get(p) ?? 0), 0) / rightParents.length;
        return leftAvg - rightAvg;
      });
    }
    col.forEach((key, idx) => rowOrder.set(key, idx));
  }

  let maxRows = 1;
  for (const col of columns.values()) {
    if (col.length > maxRows) maxRows = col.length;
  }

  const totalHeight = Math.max(260, PAD_Y * 2 + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP);
  const totalWidth = Math.max(640, PAD_X * 2 + (maxRank + 1) * NODE_WIDTH + Math.max(0, maxRank) * COL_GAP);

  const positionedByKey = new Map<string, PositionedCausalityNode>();
  const boundaryMap = new Map(boundaryEntries.map((b) => [b.key, b.boundary]));

  for (let r = 0; r <= maxRank; r += 1) {
    const col = columns.get(r) ?? [];
    const colContentHeight = col.length * NODE_HEIGHT + Math.max(0, col.length - 1) * ROW_GAP;
    const startY = Math.max(PAD_Y, (totalHeight - colContentHeight) / 2);
    const x = PAD_X + r * (NODE_WIDTH + COL_GAP);

    col.forEach((key, idx) => {
      const y = startY + idx * (NODE_HEIGHT + ROW_GAP);
      if (key.startsWith("op:")) {
        const opId = Number(key.slice(3));
        const node = nodeMap.get(opId)!;
        const causesCount = node.causes.length;
        const subParts = [`op #${node.operationId}`];
        if (node.modelId !== undefined) subParts.push(`Model#${node.modelId}`);
        if (causesCount > 1) subParts.push(`${causesCount} joined causes`);
        else subParts.push(node.primaryType);
        const positioned: PositionedCausalityNode = {
          key,
          kind: "operation",
          operationId: node.operationId,
          node,
          label: causalityNodeLabel(node),
          subLabel: subParts.join(" · "),
          category: categorizePrimaryType(node.primaryType),
          x,
          y,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
          isRoot: node.operationId === graph.rootOperationId,
        };
        positionedByKey.set(key, positioned);
      } else {
        const boundary = boundaryMap.get(key)!;
        const ext = boundary.externalSource;
        const title = boundary.reason === "external"
          ? (ext?.label ?? `${ext?.source ?? "external"}:${ext?.externalId ?? "trigger"}`)
          : `Unobserved (${boundary.reason})`;
        const sub = boundary.reason === "external"
          ? `External boundary (${ext?.source ?? "external"})`
          : `op #${boundary.referencedOperationId ?? "?"} (${boundary.reason})`;
        const positioned: PositionedCausalityNode = {
          key,
          kind: "boundary",
          boundary,
          label: title,
          subLabel: sub,
          category: "boundary",
          x,
          y,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
          isRoot: false,
        };
        positionedByKey.set(key, positioned);
      }
    });
  }

  const positionedEdges: PositionedCausalityEdge[] = [];

  for (const edge of graph.edges) {
    const fromNode = positionedByKey.get(`op:${edge.fromOperationId}`);
    const toNode = positionedByKey.get(`op:${edge.toOperationId}`);
    if (fromNode === undefined || toNode === undefined) continue;
    const x1 = fromNode.x + fromNode.width;
    const y1 = fromNode.y + fromNode.height / 2;
    const x2 = toNode.x;
    const y2 = toNode.y + toNode.height / 2;
    const { path, midX, midY } = cubicPath(x1, y1, x2, y2);
    const label = edge.causeKind !== undefined && edge.relation !== "parent"
      ? edge.causeKind
      : edge.relation;
    positionedEdges.push({
      key: `${fromNode.key}->${toNode.key}:${edge.relation}:${edge.causeKind ?? ""}`,
      fromKey: fromNode.key,
      toKey: toNode.key,
      relation: edge.relation,
      label,
      path,
      labelX: midX,
      labelY: midY - 6,
    });
  }

  boundaryEntries.forEach(({ key, boundary }) => {
    const fromNode = positionedByKey.get(key);
    const toNode = positionedByKey.get(`op:${boundary.targetOperationId}`);
    if (fromNode === undefined || toNode === undefined) return;
    const x1 = fromNode.x + fromNode.width;
    const y1 = fromNode.y + fromNode.height / 2;
    const x2 = toNode.x;
    const y2 = toNode.y + toNode.height / 2;
    const { path, midX, midY } = cubicPath(x1, y1, x2, y2);
    positionedEdges.push({
      key: `${key}->op:${boundary.targetOperationId}`,
      fromKey: key,
      toKey: `op:${boundary.targetOperationId}`,
      relation: "boundary",
      label: boundary.reason,
      path,
      labelX: midX,
      labelY: midY - 6,
    });
  });

  return {
    width: totalWidth,
    height: totalHeight,
    nodes: [...positionedByKey.values()],
    edges: positionedEdges,
  };
}

export interface PositionedRelationshipNode {
  readonly id: ModelId;
  readonly model: ModelSummary;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly selected: boolean;
}

export interface PositionedRelationshipEdge {
  readonly key: string;
  readonly kind: ModelRelation["kind"] | "connection-owner";
  readonly fromId: ModelId;
  readonly toId?: ModelId;
  readonly connectionId?: number;
  /** Set on `rule-input` edges; matches `RecentActivityOverlay.activeRuleInputKeys`. */
  readonly ruleInputKey?: string;
  readonly label: string;
  readonly path: string;
  readonly labelX: number;
  readonly labelY: number;
  readonly dashed: boolean;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** Box around Models linked by `useModel` (observation); drawn as a dashed rectangle. */
export interface RelationshipGroupBox {
  readonly key: string;
  readonly memberIds: readonly ModelId[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface RelationshipGraphLayout {
  readonly width: number;
  readonly height: number;
  /** Sorted by x, then y. `visibleRelationshipNodes` relies on this order. */
  readonly nodes: readonly PositionedRelationshipNode[];
  readonly groups: readonly RelationshipGroupBox[];
  readonly edges: readonly PositionedRelationshipEdge[];
  readonly externalBadges: readonly {
    readonly key: string;
    readonly modelId: ModelId;
    readonly label: string;
    readonly x: number;
    readonly y: number;
  }[];
}

// Layout emits nodes sorted by x, then y (all nodes share one size). Each run of equal x is
// searched for its rows, so this is correct for any placement in that order, not only a grid.
export function visibleRelationshipNodes(
  nodes: readonly PositionedRelationshipNode[],
  viewport: { left: number; top: number; width: number; height: number },
  zoom: number,
): readonly PositionedRelationshipNode[] {
  const first = nodes[0];
  if (!first || nodes.length <= 64) return nodes;
  const lowerBound = (start: number, before: (node: PositionedRelationshipNode) => boolean) => {
    let end = nodes.length;
    while (start < end) {
      const mid = start + Math.floor((end - start) / 2);
      if (before(nodes[mid]!)) start = mid + 1;
      else end = mid;
    }
    return start;
  };
  // Keep one node of overscan on each side, including the selection outline.
  const left = viewport.left / zoom - first.width * 2;
  const top = viewport.top / zoom - first.height * 2;
  const right = (viewport.left + viewport.width) / zoom + first.width;
  const bottom = (viewport.top + viewport.height) / zoom + first.height;
  const visible: PositionedRelationshipNode[] = [];
  let column = lowerBound(0, (node) => node.x < left);
  while (column < nodes.length && nodes[column]!.x <= right) {
    const x = nodes[column]!.x;
    let row = lowerBound(column, (node) => node.x === x && node.y < top);
    while (row < nodes.length && nodes[row]!.x === x && nodes[row]!.y <= bottom) {
      visible.push(nodes[row++]!);
    }
    column = lowerBound(row, (node) => node.x === x);
  }
  return visible;
}

export function visibleRelationshipEdges(
  edges: readonly PositionedRelationshipEdge[],
  viewport: { left: number; top: number; width: number; height: number },
  zoom: number,
): readonly PositionedRelationshipEdge[] {
  if (edges.length <= 128 || viewport.width <= 0 || viewport.height <= 0) return edges;
  const overscan = 160;
  const left = viewport.left / zoom - overscan;
  const top = viewport.top / zoom - overscan;
  const right = (viewport.left + viewport.width) / zoom + overscan;
  const bottom = (viewport.top + viewport.height) / zoom + overscan;
  return edges.filter(
    (edge) =>
      edge.maxX >= left &&
      edge.minX <= right &&
      edge.maxY >= top &&
      edge.minY <= bottom,
  );
}

export function visibleRelationshipBadges<
  Badge extends { readonly x: number; readonly y: number },
>(
  badges: readonly Badge[],
  viewport: { left: number; top: number; width: number; height: number },
  zoom: number,
): readonly Badge[] {
  if (badges.length <= 64 || viewport.width <= 0 || viewport.height <= 0) return badges;
  const overscan = 240;
  const left = viewport.left / zoom - overscan;
  const top = viewport.top / zoom - overscan;
  const right = (viewport.left + viewport.width) / zoom + overscan;
  const bottom = (viewport.top + viewport.height) / zoom + overscan;
  return badges.filter((b) => b.x >= left && b.x <= right && b.y >= top && b.y <= bottom);
}

/** Scroll offset nearest to the current one that shows `box` (graph units); a larger box shows its start. */
export function scrollToReveal(
  box: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  viewport: { left: number; top: number; width: number; height: number },
  zoom: number,
): { readonly left: number; readonly top: number } {
  const axis = (start: number, end: number, scroll: number, size: number): number =>
    Math.max(0, Math.min(start * zoom, Math.max(scroll, end * zoom - size)));
  return {
    left: axis(box.left, box.right, viewport.left, viewport.width),
    top: axis(box.top, box.bottom, viewport.top, viewport.height),
  };
}

/** Estimated width of a 10px monospace edge label. */
const edgeLabelWidth = (label: string): number => label.length * 6;

function relationLabel(rel: ModelRelation): string {
  switch (rel.kind) {
    case "observation":
      return "useModel (observes)";
    case "port-reference":
      return "usePort";
    case "connection":
      return `${rel.signal} → ${rel.slot} (owner #${rel.ownerModelId})`;
    case "snapshot-channel":
      return `snapshot ${rel.rootPath}`;
    case "listener":
      return rel.signal;
    case "rule-input":
      return `${rel.signal} → ${rel.input}`;
    case "external-store":
      return `ExternalStore[${rel.hookIndex}] (${rel.subscribed ? "active" : "inactive"})`;
  }
}

const connectionOwnerLabel = (connectionId: number): string => `useConnect #${connectionId}`;

/** Space between two columns. Its labels sit in `x0 + ramp .. x1 - ramp`, where every line is flat. */
interface ColumnGap {
  readonly x0: number;
  readonly x1: number;
  readonly ramp: number;
}

export function layoutRelationshipGraph(
  graph: RelationshipGraph,
  options: {
    readonly selectedModelId: ModelId | null;
    readonly neighborhoodOnly: boolean;
    readonly enabledKinds: ReadonlySet<ModelRelation["kind"]>;
  },
): RelationshipGraphLayout {
  const filteredRelations = graph.relations.filter((rel) => options.enabledKinds.has(rel.kind));

  const involvesModel = (rel: ModelRelation, id: ModelId): boolean => {
    switch (rel.kind) {
      case "observation":
        return rel.observerModelId === id || rel.targetModelId === id;
      case "port-reference":
        return rel.consumerModelId === id || rel.targetModelId === id;
      case "connection":
        return (
          rel.ownerModelId === id ||
          rel.sourceModelId === id ||
          rel.destinationModelId === id
        );
      case "snapshot-channel":
        return rel.ownerModelId === id || rel.consumerModelIds.includes(id);
      case "external-store":
        return rel.consumerModelId === id;
      case "listener":
        return rel.sourceModelId === id || rel.listenerModelId === id;
      case "rule-input":
        return rel.sourceModelId === id || rel.ownerModelId === id;
    }
  };

  let visibleRelations = filteredRelations;
  let visibleModels = [...graph.models];

  if (options.neighborhoodOnly && options.selectedModelId !== null) {
    const center = options.selectedModelId;
    visibleRelations = filteredRelations.filter((rel) => involvesModel(rel, center));
    const neighborIds = new Set<ModelId>([center]);
    for (const rel of visibleRelations) {
      switch (rel.kind) {
        case "observation":
          neighborIds.add(rel.observerModelId);
          neighborIds.add(rel.targetModelId);
          break;
        case "port-reference":
          neighborIds.add(rel.consumerModelId);
          neighborIds.add(rel.targetModelId);
          break;
        case "connection":
          neighborIds.add(rel.ownerModelId);
          neighborIds.add(rel.sourceModelId);
          neighborIds.add(rel.destinationModelId);
          break;
        case "snapshot-channel":
          neighborIds.add(rel.ownerModelId);
          for (const cid of rel.consumerModelIds) neighborIds.add(cid);
          break;
        case "external-store":
          neighborIds.add(rel.consumerModelId);
          break;
        case "listener":
          neighborIds.add(rel.sourceModelId);
          neighborIds.add(rel.listenerModelId);
          break;
        case "rule-input":
          neighborIds.add(rel.sourceModelId);
          neighborIds.add(rel.ownerModelId);
          break;
      }
    }
    visibleModels = visibleModels.filter((m) => neighborIds.has(m.id));
  }

  if (visibleModels.length === 0) {
    return { width: 640, height: 280, nodes: [], groups: [], edges: [], externalBadges: [] };
  }

  const NODE_WIDTH = 256;
  const NODE_HEIGHT = 86;
  const PAD = 48;
  const GROUP_COL_GAP = 64;
  const GROUP_ROW_GAP = 28;
  const GROUP_PAD = 18;
  const GROUP_HEAD = 22;
  const COL_GAP = 120;
  const ROW_GAP = 40;
  const COMPONENT_GAP = 96;
  const MAX_ROWS = 8;
  const LOOP_LABEL_HEIGHT = 12;
  const LOOP_HEIGHT = 30;
  // Height added by each further loop: its label stays clearly above the loop before it.
  const LOOP_STEP = 20;
  // Space for a line to bend, and for its arrowhead, on each side of the flat part with the label.
  const MIN_RAMP = 36;
  // Distance of parallel lines: a label's height, the gap to its own line and the line widths.
  const LANE_HEIGHT = 22;

  // Model relations are of two kinds (BUG-147). `useModel` (observation) is a strong dependency:
  // Models linked by it form one group, drawn in one box. `usePort`, `useConnect`, `useListen`,
  // `useRules` inputs and snapshot channels are wiring: undirected, placed to look good, with no global left-to-right rule.
  const groupCount0 = visibleModels.length;
  const indexOf = new Map<ModelId, number>();
  visibleModels.forEach((m, i) => indexOf.set(m.id, i));
  interface Link { readonly from: number; readonly to: number; readonly strong: boolean; readonly labelWidth: number }
  const links: Link[] = [];
  const pairs = new Map<string, { total: number; drawn: number; labelWidth: number }>();
  const pairKey = (a: ModelId, b: ModelId): string => (a < b ? `${a}:${b}` : `${b}:${a}`);
  // Relations of a Model with itself take no part in the placement; they only reserve label rows.
  const selfCounts = new Array<number>(groupCount0).fill(0);
  const addLink = (fromId: ModelId, toId: ModelId, strong: boolean, label: string): void => {
    const from = indexOf.get(fromId);
    const to = indexOf.get(toId);
    if (from === undefined || to === undefined) return;
    if (from === to) {
      selfCounts[from]! += 1;
      return;
    }
    const labelWidth = edgeLabelWidth(label);
    links.push({ from, to, strong, labelWidth });
    const pair = pairs.get(pairKey(fromId, toId)) ?? { total: 0, drawn: 0, labelWidth: 0 };
    pair.total += 1;
    pair.labelWidth = Math.max(pair.labelWidth, labelWidth);
    pairs.set(pairKey(fromId, toId), pair);
  };
  for (const rel of visibleRelations) {
    const label = relationLabel(rel);
    switch (rel.kind) {
      case "observation":
        addLink(rel.observerModelId, rel.targetModelId, true, label);
        break;
      case "port-reference":
        addLink(rel.consumerModelId, rel.targetModelId, false, label);
        break;
      case "connection":
        addLink(rel.sourceModelId, rel.destinationModelId, false, label);
        if (rel.ownerModelId !== rel.sourceModelId && rel.ownerModelId !== rel.destinationModelId) {
          addLink(rel.ownerModelId, rel.sourceModelId, false, connectionOwnerLabel(rel.connectionId));
        }
        break;
      case "snapshot-channel":
        for (const cid of rel.consumerModelIds) addLink(rel.ownerModelId, cid, false, label);
        break;
      case "listener":
        addLink(rel.sourceModelId, rel.listenerModelId, false, label);
        break;
      case "rule-input":
        addLink(rel.sourceModelId, rel.ownerModelId, false, label);
        break;
      case "external-store":
        break;
    }
  }

  // Groups: union-find over visible observation links (a filter that hides part of a group
  // leaves only the visible members linked).
  const parent = Array.from({ length: groupCount0 }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    while (parent[x] !== r) {
      const next = parent[x]!;
      parent[x] = r;
      x = next;
    }
    return r;
  };
  for (const l of links) if (l.strong) parent[find(l.from)] = find(l.to);
  const groupOf = new Array<number>(groupCount0);
  const rootToGroup = new Map<number, number>();
  for (let i = 0; i < groupCount0; i += 1) {
    const r = find(i);
    let g = rootToGroup.get(r);
    if (g === undefined) {
      g = rootToGroup.size;
      rootToGroup.set(r, g);
    }
    groupOf[i] = g;
  }
  const groupCount = rootToGroup.size;
  const members: number[][] = Array.from({ length: groupCount }, () => []);
  for (let i = 0; i < groupCount0; i += 1) members[groupOf[i]!]!.push(i);
  const innerByGroup: Link[][] = Array.from({ length: groupCount }, () => []);
  for (const l of links) if (groupOf[l.from] === groupOf[l.to]) innerByGroup[groupOf[l.from]!]!.push(l);

  // Inside a group: the observed target sits left of its observer. The runtime forbids
  // observation cycles; if one arrives anyway, the pass count bounds the layering.
  const localX = new Array<number>(groupCount0).fill(0);
  const localY = new Array<number>(groupCount0).fill(0);
  const groupW = new Array<number>(groupCount).fill(0);
  const groupH = new Array<number>(groupCount).fill(0);
  const layerOf = new Array<number>(groupCount0).fill(0);
  // Gap k of a group lies between its layers k and k + 1; x is relative to the group.
  const layerGaps: ColumnGap[][] = Array.from({ length: groupCount }, () => []);
  for (let g = 0; g < groupCount; g += 1) {
    const list = members[g]!;
    const strong = innerByGroup[g]!.filter((l) => l.strong);
    for (let pass = 0; pass < list.length; pass += 1) {
      let changed = false;
      for (const l of strong) {
        const want = layerOf[l.to]! + 1;
        if (want > layerOf[l.from]!) {
          layerOf[l.from] = want;
          changed = true;
        }
      }
      if (!changed) break;
    }
    const rowsInLayer = new Map<number, number>();
    let maxRowsInGroup = 0;
    for (const i of list) {
      const c = layerOf[i]!;
      const r = rowsInLayer.get(c) ?? 0;
      rowsInLayer.set(c, r + 1);
      if (r + 1 > maxRowsInGroup) maxRowsInGroup = r + 1;
      localX[i] = c;
      localY[i] = r;
    }
    // Empty layers can appear only from a forbidden cycle; compact them so the box stays tight.
    const used = [...rowsInLayer.keys()].sort((a, b) => a - b);
    const compact = new Map(used.map((c, k) => [c, k]));
    const boxed = list.length > 1;
    const pad = boxed ? GROUP_PAD : 0;
    const head = boxed ? GROUP_HEAD : 0;
    // Room above every node of the group for the loops and labels of self edges.
    let loopHead = 0;
    for (const i of list) {
      if (selfCounts[i]! > 0) loopHead = Math.max(loopHead, LOOP_HEIGHT + selfCounts[i]! * LOOP_STEP);
      layerOf[i] = compact.get(layerOf[i]!)!;
    }
    const layerX = [pad];
    const layerLabels = new Array<number>(used.length - 1).fill(0);
    for (const l of innerByGroup[g]!) {
      const outer = Math.max(layerOf[l.from]!, layerOf[l.to]!);
      if (layerOf[l.from] !== layerOf[l.to]) layerLabels[outer - 1] = Math.max(layerLabels[outer - 1]!, l.labelWidth);
    }
    for (const labelWidth of layerLabels) {
      const x0 = layerX.at(-1)! + NODE_WIDTH;
      const x1 = x0 + Math.max(GROUP_COL_GAP, labelWidth + 2 * MIN_RAMP);
      layerGaps[g]!.push({ x0, x1, ramp: Math.min(MIN_RAMP, (x1 - x0) / 2) });
      layerX.push(x1);
    }
    for (const i of list) {
      localX[i] = layerX[layerOf[i]!]!;
      localY[i] = pad + head + loopHead + localY[i]! * (NODE_HEIGHT + GROUP_ROW_GAP + loopHead);
    }
    groupW[g] = layerX.at(-1)! + NODE_WIDTH + pad;
    groupH[g] = pad * 2 + head + maxRowsInGroup * (NODE_HEIGHT + loopHead) + (maxRowsInGroup - 1) * GROUP_ROW_GAP;
  }

  // Undirected weighted wiring graph between groups; for each neighbour also the mean local x of
  // the members it touches, so a neighbour of a boxed hub goes to that member's side.
  const adj: Array<Map<number, number>> = Array.from({ length: groupCount }, () => new Map());
  const touchX: Array<Map<number, [number, number]>> = Array.from({ length: groupCount }, () => new Map());
  const touch = (g: number, other: number, member: number): void => {
    const t = touchX[g]!.get(other) ?? [0, 0];
    t[0] += localX[member]! + NODE_WIDTH / 2;
    t[1] += 1;
    touchX[g]!.set(other, t);
  };
  for (const l of links) {
    const a = groupOf[l.from]!;
    const b = groupOf[l.to]!;
    if (a === b) continue;
    adj[a]!.set(b, (adj[a]!.get(b) ?? 0) + 1);
    adj[b]!.set(a, (adj[b]!.get(a) ?? 0) + 1);
    touch(a, b, l.from);
    touch(b, a, l.to);
  }
  const degree = new Array<number>(groupCount).fill(0);
  for (let g = 0; g < groupCount; g += 1) {
    let d = members[g]!.length;
    for (const w of adj[g]!.values()) d += w;
    degree[g] = d;
  }

  // Each connected component: the most-connected group in the centre, BFS rings spread to both
  // sides, rings taller than MAX_ROWS split into extra columns outward, rows by barycenter sweeps.
  const seen = new Array<boolean>(groupCount).fill(false);
  const components: number[][][] = [];
  const centreCols: number[] = [];
  const order = Array.from({ length: groupCount }, (_, g) => g).sort(
    (a, b) => degree[b]! - degree[a]! || a - b,
  );
  for (const start of order) {
    if (seen[start]) continue;
    const dist = new Map<number, number>([[start, 0]]);
    const side = new Map<number, number>([[start, 0]]);
    const queue = [start];
    seen[start] = true;
    for (let qi = 0; qi < queue.length; qi += 1) {
      const cur = queue[qi]!;
      const fresh: number[] = [];
      for (const n of adj[cur]!.keys()) if (!seen[n]) fresh.push(n);
      fresh.forEach((n, k) => {
        seen[n] = true;
        dist.set(n, dist.get(cur)! + 1);
        let s = k < Math.ceil(fresh.length / 2) ? 1 : -1;
        if (cur !== start) s = side.get(cur)!;
        else if (members[cur]!.length > 1) {
          const t = touchX[cur]!.get(n);
          if (t !== undefined && t[1] > 0) s = t[0] / t[1] < groupW[cur]! / 2 ? -1 : 1;
        }
        side.set(n, s);
        queue.push(n);
      });
    }
    const bySigned = new Map<number, number[]>();
    for (const g of queue) {
      const s = g === start ? 0 : dist.get(g)! * side.get(g)!;
      const list = bySigned.get(s);
      if (list === undefined) bySigned.set(s, [g]);
      else list.push(g);
    }
    const leftCols: number[][] = [];
    const rightCols: number[][] = [];
    for (const s of [...bySigned.keys()].sort((a, b) => a - b)) {
      const ring = bySigned.get(s)!;
      const chunks: number[][] = [];
      for (let i = 0; i < ring.length; i += MAX_ROWS) chunks.push(ring.slice(i, i + MAX_ROWS));
      if (s < 0) leftCols.push(...chunks.reverse());
      else rightCols.push(...chunks);
    }
    const cols = [...leftCols, ...rightCols];
    const pos = new Map<number, number>();
    for (let sweep = 0; sweep < 4; sweep += 1) {
      for (const c of cols) c.forEach((g, r) => pos.set(g, r - (c.length - 1) / 2));
      for (const c of cols) {
        const val = new Map<number, number>();
        for (const g of c) {
          let sum = 0;
          let n = 0;
          for (const [o, w] of adj[g]!) {
            const p = pos.get(o);
            if (p !== undefined) {
              sum += p * w;
              n += w;
            }
          }
          val.set(g, n === 0 ? pos.get(g)! : sum / n);
        }
        c.sort((a, b) => val.get(a)! - val.get(b)! || a - b);
        c.forEach((g, r) => pos.set(g, r - (c.length - 1) / 2));
      }
    }
    components.push(cols);
    centreCols.push(leftCols.length);
  }

  // Lay out each component in its own block, then shelf-pack the blocks; Models with no
  // relation are one-group components and end up in a grid below the connected ones.
  const colOf = new Array<number>(groupCount).fill(0);
  const componentOf = new Array<number>(groupCount).fill(0);
  components.forEach((cols, component) => cols.forEach((c, ci) => {
    for (const g of c) {
      colOf[g] = ci;
      componentOf[g] = component;
    }
  }));
  // The label of an edge sits in the gap beside its end that is farther from the centre column.
  const gapBetween = (a: number, b: number, centre: number): number => {
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    return high - centre >= centre - low ? high - 1 : low;
  };
  const gapLabels = components.map((cols) => new Array<number>(cols.length - 1).fill(0));
  const maxLanes = components.map(() => 0);
  for (const l of links) {
    const a = groupOf[l.from]!;
    const b = groupOf[l.to]!;
    const component = componentOf[a]!;
    const lanes = pairs.get(pairKey(visibleModels[l.from]!.id, visibleModels[l.to]!.id))!.total;
    maxLanes[component] = Math.max(maxLanes[component]!, lanes);
    if (colOf[a] === colOf[b]) continue;
    const gap = gapBetween(colOf[a]!, colOf[b]!, centreCols[component]!);
    gapLabels[component]![gap] = Math.max(gapLabels[component]![gap]!, l.labelWidth);
  }
  const blocks = components.map((cols, component) => {
    const colH = cols.map((c) => {
      let h = (c.length - 1) * ROW_GAP;
      for (const g of c) h += groupH[g]!;
      return h;
    });
    let blockH = maxLanes[component]! * LANE_HEIGHT + 16;
    for (const h of colH) if (h > blockH) blockH = h;
    const placed: Array<{ readonly g: number; readonly x: number; readonly y: number }> = [];
    // A tall column spreads its lines far apart, so they get more room to bend.
    const ramp = Math.min(80, Math.max(MIN_RAMP, blockH / 16));
    const gaps: ColumnGap[] = [];
    let x = 0;
    cols.forEach((c, ci) => {
      let colW = 0;
      for (const g of c) if (groupW[g]! > colW) colW = groupW[g]!;
      let y = (blockH - colH[ci]!) / 2;
      for (const g of c) {
        placed.push({ g, x: x + (colW - groupW[g]!) / 2, y });
        y += groupH[g]! + ROW_GAP;
      }
      x += colW;
      if (ci === cols.length - 1) return;
      const x1 = x + Math.max(COL_GAP, gapLabels[component]![ci]! + 2 * ramp);
      gaps.push({ x0: x, x1, ramp });
      x = x1;
    });
    return { w: x, h: blockH, placed, gaps };
  });
  let area = 0;
  let widest = 0;
  for (const b of blocks) {
    area += (b.w + COMPONENT_GAP) * (b.h + COMPONENT_GAP);
    if (b.w > widest) widest = b.w;
  }
  const shelfW = Math.max(widest, Math.sqrt(area * 1.6));

  const nodeById = new Map<ModelId, PositionedRelationshipNode>();
  const groups: RelationshipGroupBox[] = [];
  const groupX = new Array<number>(groupCount).fill(0);
  const blockX: number[] = [];
  let shelfX = 0;
  let shelfY = 0;
  let shelfH = 0;
  let contentW = 0;
  for (const b of blocks) {
    if (shelfX > 0 && shelfX + b.w > shelfW) {
      shelfX = 0;
      shelfY += shelfH + COMPONENT_GAP;
      shelfH = 0;
    }
    blockX.push(PAD + shelfX);
    for (const { g, x, y } of b.placed) {
      const gx = PAD + shelfX + x;
      groupX[g] = gx;
      const gy = PAD + shelfY + y;
      const list = members[g]!;
      if (list.length > 1) {
        groups.push({
          key: `group:${visibleModels[list[0]!]!.id}`,
          memberIds: list.map((i) => visibleModels[i]!.id),
          x: gx,
          y: gy,
          width: groupW[g]!,
          height: groupH[g]!,
        });
      }
      for (const i of list) {
        const m = visibleModels[i]!;
        nodeById.set(m.id, {
          id: m.id,
          model: m,
          x: gx + localX[i]!,
          y: gy + localY[i]!,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
          selected: m.id === options.selectedModelId,
        });
      }
    }
    shelfX += b.w + COMPONENT_GAP;
    if (b.h > shelfH) shelfH = b.h;
    if (shelfX - COMPONENT_GAP > contentW) contentW = shelfX - COMPONENT_GAP;
  }
  const width = Math.max(680, contentW + PAD * 2);
  const height = Math.max(300, shelfY + shelfH + PAD * 2);

  // A self edge is a loop on top of the node. Loops go from left to right and get higher; the
  // label of each is left of its top, above the lower loops, so no loop runs through a label.
  const selfDrawn = new Map<ModelId, number>();
  const selfLoop = (node: PositionedRelationshipNode, label: string) => {
    const k = selfDrawn.get(node.id) ?? 0;
    selfDrawn.set(node.id, k + 1);
    const count = selfCounts[indexOf.get(node.id)!]!;
    const pitch = Math.min(50, (node.width - 32) / count);
    const x2 = node.x + node.width - 16 - pitch * (count - 1 - k);
    const x1 = x2 - pitch * 0.52;
    const top = node.y - LOOP_HEIGHT - LOOP_STEP * k;
    const controlY = node.y - ((node.y - top) * 4) / 3;
    const labelWidth = edgeLabelWidth(label);
    const labelX = x1 - 4 - labelWidth / 2;
    return {
      path: `M ${x1} ${node.y} C ${x1} ${controlY}, ${x2} ${controlY}, ${x2} ${node.y}`,
      labelX,
      labelY: top + 3,
      minX: labelX - labelWidth / 2,
      maxX: x2 + 12,
      minY: top - LOOP_LABEL_HEIGHT,
      maxY: node.y,
    };
  };

  /** The gap that holds the label of an edge, or undefined for Models in one column. */
  const labelGap = (a: number, b: number): ColumnGap | undefined => {
    const ga = groupOf[a]!;
    const gb = groupOf[b]!;
    if (ga === gb) {
      if (layerOf[a] === layerOf[b]) return undefined;
      const gap = layerGaps[ga]![Math.max(layerOf[a]!, layerOf[b]!) - 1]!;
      return { x0: gap.x0 + groupX[ga]!, x1: gap.x1 + groupX[ga]!, ramp: gap.ramp };
    }
    if (colOf[ga] === colOf[gb]) return undefined;
    const component = componentOf[ga]!;
    const gap = blocks[component]!.gaps[gapBetween(colOf[ga]!, colOf[gb]!, centreCols[component]!)]!;
    return { x0: gap.x0 + blockX[component]!, x1: gap.x1 + blockX[component]!, ramp: gap.ramp };
  };

  const makeModelEdge = (
    key: string,
    kind: PositionedRelationshipEdge["kind"],
    fromId: ModelId,
    toId: ModelId,
    label: string,
    dashed: boolean,
    connectionId?: number,
  ): PositionedRelationshipEdge | undefined => {
    const a = nodeById.get(fromId);
    const b = nodeById.get(toId);
    if (a === undefined || b === undefined) return undefined;
    if (a === b) {
      return {
        key,
        kind,
        fromId,
        toId,
        ...(connectionId !== undefined ? { connectionId } : {}),
        label,
        dashed,
        ...selfLoop(a, label),
      };
    }
    // Every edge of a pair has its own lane: a flat part that all lanes share, with the label
    // beside its own line. Lanes keep their order from end to end, so they never cross.
    const pair = pairs.get(pairKey(fromId, toId))!;
    const lane = pair.drawn - (pair.total - 1) / 2;
    pair.drawn += 1;
    const labelWidth = edgeLabelWidth(label);
    const gap = labelGap(indexOf.get(fromId)!, indexOf.get(toId)!);
    let points: Array<readonly [number, number]>;
    let labelX: number;
    let labelY: number;
    if (gap !== undefined) {
      const [left, right] = a.x < b.x ? [a, b] : [b, a];
      const anchor = lane * Math.min(LANE_HEIGHT, (NODE_HEIGHT - 20) / Math.max(1, pair.total - 1));
      const leftY = left.y + left.height / 2;
      const rightY = right.y + right.height / 2;
      const y = (leftY + rightY) / 2 + lane * LANE_HEIGHT;
      points = [
        [left.x + left.width, leftY + anchor], [gap.x0 + gap.ramp, y], [gap.x1 - gap.ramp, y], [right.x, rightY + anchor],
      ];
      if (left !== a) points.reverse();
      labelX = (gap.x0 + gap.x1) / 2;
      labelY = y - 6;
    } else {
      // One column: vertical lanes a label apart, with the labels right of them under the upper node.
      const [upper, lower] = a.y < b.y ? [a, b] : [b, a];
      const step = pair.labelWidth + 24;
      const anchor = lane * Math.min(step, (NODE_WIDTH - 40) / Math.max(1, pair.total - 1));
      const x = upper.x + upper.width / 2 + lane * step;
      const top = upper.y + upper.height;
      points = [
        [upper.x + upper.width / 2 + anchor, top], [x, top + 8], [x, top + 20], [lower.x + lower.width / 2 + anchor, lower.y],
      ];
      if (upper !== a) points.reverse();
      labelX = x + 12 + labelWidth / 2;
      labelY = top + 17;
    }
    const [p0, p1, p2, p3] = points as [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]];
    const bend = (from: readonly [number, number], to: readonly [number, number]): string => {
      const mx = (from[0] + to[0]) / 2;
      const my = (from[1] + to[1]) / 2;
      return gap !== undefined
        ? `C ${mx} ${from[1]}, ${mx} ${to[1]}, ${to[0]} ${to[1]}`
        : `C ${from[0]} ${my}, ${to[0]} ${my}, ${to[0]} ${to[1]}`;
    };
    const path = `M ${p0[0]} ${p0[1]} ${bend(p0, p1)} L ${p2[0]} ${p2[1]} ${bend(p2, p3)}`;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return {
      key,
      kind,
      fromId,
      toId,
      ...(connectionId !== undefined ? { connectionId } : {}),
      label,
      path,
      labelX,
      labelY,
      dashed,
      minX: Math.min(...xs, labelX - labelWidth / 2),
      maxX: Math.max(...xs, labelX + labelWidth / 2),
      minY: Math.min(...ys, labelY - LOOP_LABEL_HEIGHT),
      maxY: Math.max(...ys, labelY + 4),
    };
  };

  const edges: PositionedRelationshipEdge[] = [];
  const externalBadges: Array<{
    readonly key: string;
    readonly modelId: ModelId;
    readonly label: string;
    readonly x: number;
    readonly y: number;
  }> = [];

  visibleRelations.forEach((rel, idx) => {
    const label = relationLabel(rel);
    switch (rel.kind) {
      case "observation": {
        // Observer reads Target's output via useModel (non-ownership observation)
        const edge = makeModelEdge(
          `obs:${idx}`,
          "observation",
          rel.observerModelId,
          rel.targetModelId,
          label,
          false,
        );
        if (edge !== undefined) edges.push(edge);
        break;
      }
      case "port-reference": {
        const edge = makeModelEdge(
          `port:${idx}`,
          "port-reference",
          rel.consumerModelId,
          rel.targetModelId,
          label,
          true,
        );
        if (edge !== undefined) edges.push(edge);
        break;
      }
      case "connection": {
        // 1. Signal -> Slot active delivery wire
        const wire = makeModelEdge(
          `conn:${rel.connectionId}`,
          "connection",
          rel.sourceModelId,
          rel.destinationModelId,
          label,
          false,
          rel.connectionId,
        );
        if (wire !== undefined) edges.push(wire);
        // 2. 3rd-party connection owner wire when a separate coordinator Model owns useConnect
        if (rel.ownerModelId !== rel.sourceModelId && rel.ownerModelId !== rel.destinationModelId) {
          const ownerLink = makeModelEdge(
            `conn-owner:${rel.connectionId}`,
            "connection-owner",
            rel.ownerModelId,
            rel.sourceModelId,
            connectionOwnerLabel(rel.connectionId),
            true,
          );
          if (ownerLink !== undefined) edges.push(ownerLink);
        }
        break;
      }
      case "snapshot-channel": {
        if (rel.consumerModelIds.length > 0) {
          rel.consumerModelIds.forEach((consumerId, cIdx) => {
            const snapEdge = makeModelEdge(
              `snap:${idx}:${cIdx}`,
              "snapshot-channel",
              rel.ownerModelId,
              consumerId,
              label,
              false,
            );
            if (snapEdge !== undefined) edges.push(snapEdge);
          });
        } else if (rel.subscriberCount > 0) {
          const node = nodeById.get(rel.ownerModelId);
          if (node !== undefined) {
            externalBadges.push({
              key: `snap-ext:${idx}`,
              modelId: rel.ownerModelId,
              label: `Snapshot ${rel.rootPath} (${rel.subscriberCount} subs)`,
              x: node.x + 8,
              y: node.y + node.height + 14,
            });
          }
        }
        break;
      }
      case "external-store": {
        const node = nodeById.get(rel.consumerModelId);
        if (node !== undefined) {
          externalBadges.push({
            key: `ext-store:${idx}`,
            modelId: rel.consumerModelId,
            label,
            x: node.x + 8,
            y: node.y - 8,
          });
        }
        break;
      }
      case "listener": {
        const edge = makeModelEdge(
          `listener:${rel.connectionId}`,
          "listener",
          rel.sourceModelId,
          rel.listenerModelId,
          label,
          true,
          rel.connectionId,
        );
        if (edge !== undefined) edges.push(edge);
        break;
      }
      case "rule-input": {
        const edge = makeModelEdge(
          `rule-input:${rel.ownerModelId}:${rel.hookIndex}:${rel.input}`,
          "rule-input",
          rel.sourceModelId,
          rel.ownerModelId,
          label,
          true,
        );
        if (edge !== undefined) {
          edges.push({
            ...edge,
            ruleInputKey: ruleInputActivityKey(rel.sourceModelId, rel.signal, rel.ownerModelId, rel.hookIndex, rel.input),
          });
        }
        break;
      }
    }
  });

  const nodes = [...nodeById.values()].sort((l, r) => l.x - r.x || l.y - r.y);
  return {
    width,
    height,
    nodes,
    groups,
    edges,
    externalBadges,
  };
}
