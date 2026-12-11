import type { ModelId, ModelInspection, ModelRelation, RuleFactInspection } from "behavon/inspector";

export type SignalStructureNodeKind = "signal" | "source" | "slot" | "listener" | "rule-input" | "rule" | "decision";

export interface SignalStructureNode {
  readonly id: string;
  readonly kind: SignalStructureNodeKind;
  /** The Model the node belongs to. */
  readonly modelId: ModelId;
  /** Belongs to another Model than the drawn one: `title` is that Model's name tag. */
  readonly foreign: boolean;
  readonly title: string;
  readonly lines: readonly string[];
  readonly state?: "off" | "disposed";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SignalStructureEdge {
  readonly id: string;
  readonly kind: "connection" | "listener" | "rule-input" | "rule";
  readonly from: string;
  readonly to: string;
  readonly path: string;
  /** Input name of a line into a rules input. */
  readonly label?: string;
  readonly labelX: number;
  readonly labelY: number;
  /** The source Model is disposed. */
  readonly ended: boolean;
}

export interface SignalStructureLayout {
  readonly width: number;
  readonly height: number;
  readonly columns: readonly { readonly label: string; readonly x: number }[];
  readonly nodes: readonly SignalStructureNode[];
  readonly edges: readonly SignalStructureEdge[];
}

const NODE_WIDTH = 230;
const COLUMN_GAP = 110;
const MIN_COLUMN_GAP = 48;
/** Characters of an input name drawn on its line. */
export const INPUT_LABEL_CHARS = 12;
const ROW_GAP = 14;
const MARGIN = 20;
const TOP = 44;
const COLUMN_LABELS = ["Signals", "Receivers", "Rules", "Decisions"] as const;

const nodeHeight = (lines: number): number => 30 + lines * 16;

export function describeRuleFact(name: string, fact: RuleFactInspection): string {
  return fact.kind === "fold"
    ? `${name}: fold ← ${fact.inputs.join(", ")}`
    : `${name}: ${fact.kind} ${fact.itemCount} / ${fact.max} ← ${fact.input}`;
}

/** A receiver before it has a position. `source` is the key of the Signal it receives. */
interface Receiver {
  readonly node: Omit<SignalStructureNode, "x" | "y" | "width" | "height">;
  readonly edge: SignalStructureEdge["kind"];
  readonly label?: string;
}

/**
 * Fixed columns for one Model: Signals → receivers → rules → decisions. Receivers and sources in
 * other Models are name tags. The Model's own wiring comes from its Hooks, so it follows each
 * inspection; only receivers in other Models come from `relations`.
 */
export function layoutSignalStructure({
  model,
  relations,
  nameOf,
  isDisposed,
  availableWidth = Infinity,
}: {
  readonly model: Pick<ModelInspection, "id" | "hooks">;
  readonly relations: readonly ModelRelation[];
  readonly nameOf: (modelId: ModelId) => string;
  readonly isDisposed: (modelId: ModelId) => boolean;
  /** The column gaps shrink toward their minimum to fit this width; they never grow past the default. */
  readonly availableWidth?: number;
}): SignalStructureLayout {
  const self = model.id;
  const tag = (modelId: ModelId): string => `${nameOf(modelId)} #${modelId}`;

  const calls = new Map<string, number | undefined>();
  for (const hook of model.hooks) {
    if (hook.kind === "signal") calls.set(hook.name, (calls.get(hook.name) ?? 0) + hook.invocationCount);
  }
  const receivers = new Map<string, { readonly modelId: ModelId; readonly signal: string; readonly list: Receiver[] }>();
  const sourceKey = (modelId: ModelId, signal: string): string =>
    modelId === self ? `signal:${signal}` : `source:${modelId}:${signal}`;
  const receive = (modelId: ModelId, signal: string, receiver: Receiver): void => {
    const key = sourceKey(modelId, signal);
    if (modelId === self && !calls.has(signal)) calls.set(signal, undefined);
    const entry = receivers.get(key);
    if (entry === undefined) receivers.set(key, { modelId, signal, list: [receiver] });
    else entry.list.push(receiver);
  };

  for (const relation of relations) {
    if (relation.kind === "connection" && relation.sourceModelId === self) {
      const foreign = relation.destinationModelId !== self;
      receive(self, relation.signal, {
        node: {
          id: `slot:${relation.connectionId}`, kind: "slot", modelId: relation.destinationModelId, foreign,
          title: foreign ? tag(relation.destinationModelId) : relation.slot,
          lines: [`Slot ${relation.slot}`],
        },
        edge: "connection",
      });
    } else if (relation.kind === "listener" && relation.sourceModelId === self && relation.listenerModelId !== self) {
      receive(self, relation.signal, {
        node: {
          id: `listener:${relation.connectionId}`, kind: "listener", modelId: relation.listenerModelId, foreign: true,
          title: tag(relation.listenerModelId), lines: [`Listener ${relation.callbackName}`],
        },
        edge: "listener",
      });
    } else if (relation.kind === "rule-input" && relation.sourceModelId === self && relation.ownerModelId !== self) {
      receive(self, relation.signal, {
        node: {
          id: `input:${relation.ownerModelId}:${relation.hookIndex}:${relation.input}`, kind: "rule-input",
          modelId: relation.ownerModelId, foreign: true,
          title: tag(relation.ownerModelId), lines: [`Rule input ${relation.input}`],
        },
        edge: "rule-input",
        label: relation.input,
      });
    }
  }

  const invalidSources = new Set<string>();
  const offInputs: Receiver["node"][] = [];
  for (const hook of model.hooks) {
    if (hook.kind === "connect" && hook.listener && hook.sourceModelId !== undefined && hook.signal !== undefined) {
      const callbackName = hook.callbackName ?? "anonymous";
      if (hook.status === "invalid") invalidSources.add(sourceKey(hook.sourceModelId, hook.signal));
      receive(hook.sourceModelId, hook.signal, {
        node: {
          id: `listener:${hook.connectionId}`, kind: "listener", modelId: self, foreign: false,
          title: callbackName, lines: [`Listener · useListen[${hook.index}]`],
        },
        edge: "listener",
      });
    } else if (hook.kind === "rules") {
      for (const [input, binding] of Object.entries(hook.signals)) {
        const node = {
          id: `input:${hook.index}:${input}`, kind: "rule-input", modelId: self, foreign: false, title: input,
        } as const;
        if (binding === null) {
          offInputs.push({ ...node, lines: ["Rule input · off"], state: "off" });
          continue;
        }
        if (isDisposed(binding.sourceModelId)) invalidSources.add(sourceKey(binding.sourceModelId, binding.signal));
        receive(binding.sourceModelId, binding.signal, {
          node: { ...node, lines: [`Rule input · useRules[${hook.index}]`] },
          edge: "rule-input",
          label: input,
        });
      }
    }
  }

  // Lines into the receivers end in a straight part as long as the widest input name, which sits on it.
  let labelRun = 0;
  for (const { list } of receivers.values()) {
    for (const { label } of list) {
      if (label !== undefined) labelRun = Math.max(labelRun, Math.min(label.length, INPUT_LABEL_CHARS) * 6 + 14);
    }
  }
  const columnCount = model.hooks.some(
    (hook) => hook.kind === "rules" && Object.keys(hook.rules).length + Object.keys(hook.decisions).length > 0,
  ) ? 4 : 2;
  const minGaps = Array.from({ length: columnCount - 1 }, (_, i) => (i === 0 ? labelRun : 0) + MIN_COLUMN_GAP);
  const wideGaps = minGaps.map((gap) => Math.max(gap, COLUMN_GAP));
  const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
  const slack = sum(wideGaps) - sum(minGaps);
  const room = availableWidth - MARGIN * 2 - columnCount * NODE_WIDTH - sum(minGaps);
  const share = slack === 0 ? 0 : Math.max(0, Math.min(1, room / slack));
  const columnXs = [MARGIN];
  minGaps.forEach((gap, i) => columnXs.push(columnXs[i]! + NODE_WIDTH + gap + (wideGaps[i]! - gap) * share));

  const nodes: SignalStructureNode[] = [];
  const byId = new Map<string, SignalStructureNode>();
  const edges: SignalStructureEdge[] = [];
  const bottoms = COLUMN_LABELS.map(() => TOP);
  const place = (column: number, node: Receiver["node"], minY = TOP): SignalStructureNode => {
    const placed: SignalStructureNode = {
      ...node,
      x: columnXs[column]!,
      y: Math.max(bottoms[column]!, minY),
      width: NODE_WIDTH,
      height: nodeHeight(node.lines.length),
    };
    bottoms[column] = placed.y + placed.height + ROW_GAP;
    nodes.push(placed);
    byId.set(placed.id, placed);
    return placed;
  };
  const connect = (
    kind: SignalStructureEdge["kind"], from: SignalStructureNode, to: SignalStructureNode, label?: string, ended = false,
  ): void => {
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const y2 = to.y + to.height / 2;
    const x2 = kind === "rule" ? to.x : to.x - labelRun;
    const middle = (x1 + x2) / 2;
    edges.push({
      id: `${from.id}>${to.id}`, kind, from: from.id, to: to.id,
      path: `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}${x2 === to.x ? "" : ` L ${to.x} ${y2}`}`,
      ...(label !== undefined ? { label } : {}),
      labelX: to.x - 8,
      labelY: y2 - 5,
      ended,
    });
  };

  const placeSource = (key: string, node: Receiver["node"], list: readonly Receiver[]): void => {
    const top = Math.max(bottoms[0]!, bottoms[1]!);
    const source = place(0, node, top);
    for (const receiver of list) {
      connect(receiver.edge, source, place(1, receiver.node, top), receiver.label, invalidSources.has(key));
    }
  };
  for (const [signal, count] of calls) {
    const key = `signal:${signal}`;
    placeSource(key, {
      id: key, kind: "signal", modelId: self, foreign: false, title: signal,
      lines: [count === undefined ? "Signal" : `Signal · ${count} ${count === 1 ? "call" : "calls"}`],
    }, receivers.get(key)?.list ?? []);
  }
  for (const [key, { modelId, signal, list }] of receivers) {
    if (modelId === self) continue;
    const disposed = invalidSources.has(key) || isDisposed(modelId);
    if (disposed) invalidSources.add(key);
    placeSource(key, {
      id: key, kind: "source", modelId, foreign: true, title: tag(modelId),
      lines: [`Signal ${signal}`, ...(disposed ? ["source disposed"] : [])],
      ...(disposed ? { state: "disposed" as const } : {}),
    }, list);
  }
  for (const node of offInputs) place(1, node);

  for (const hook of model.hooks) {
    if (hook.kind !== "rules") continue;
    for (const [name, rule] of Object.entries(hook.rules)) {
      const facts = Object.entries(rule.facts);
      const used = new Set(facts.flatMap(([, fact]) => (fact.kind === "fold" ? fact.inputs : [fact.input])));
      const inputs = [...used].flatMap((input) => {
        const node = byId.get(`input:${hook.index}:${input}`);
        return node === undefined || node.state === "off" ? [] : [node];
      });
      const node = place(2, {
        id: `rule:${hook.index}:${name}`, kind: "rule", modelId: self, foreign: false, title: name,
        lines: facts.map(([factName, fact]) => describeRuleFact(factName, fact)),
      }, inputs.length > 0 ? Math.min(...inputs.map((input) => input.y)) : TOP);
      for (const input of inputs) connect("rule", input, node);
    }
    for (const [name, selected] of Object.entries(hook.decisions)) {
      const rules = selected.flatMap((rule) => byId.get(`rule:${hook.index}:${rule}`) ?? []);
      const node = place(3, {
        id: `decision:${hook.index}:${name}`, kind: "decision", modelId: self, foreign: false, title: name,
        lines: [`Decision · useRules[${hook.index}]`],
      }, rules.length > 0 ? Math.min(...rules.map((rule) => rule.y)) : TOP);
      for (const rule of rules) connect("rule", rule, node);
    }
  }

  return {
    width: columnXs.at(-1)! + NODE_WIDTH + MARGIN,
    height: Math.max(...bottoms) - ROW_GAP + MARGIN,
    columns: COLUMN_LABELS.slice(0, columnCount).map((label, column) => ({ label, x: columnXs[column]! })),
    nodes,
    edges,
  };
}
