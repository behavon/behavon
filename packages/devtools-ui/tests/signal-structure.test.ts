import Behavon, { type Model, type ModelInstance, type Signal } from "behavon";
import { createInspectionCollector, runtimeInspector, type ModelInspection, type ModelRelation, type RulesHookInspection } from "behavon/inspector";
import { describe, expect, it } from "vitest";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import { layoutSignalStructure } from "../src/client/layout/signal-structure-layout.js";
import { createDevToolsUiServer } from "../src/server/index.js";
import { boxesOverlap, pathHitsBox } from "./svg-path.js";

const rulesHook: RulesHookInspection = {
  index: 2,
  kind: "rules",
  signals: {
    first: { sourceModelId: 1, signal: "hit" },
    second: { sourceModelId: 1, signal: "hit" },
    unused: null,
    gone: { sourceModelId: 9, signal: "end" },
  },
  rules: {
    recent: { facts: {
      hits: { kind: "take", input: "first", count: 2, max: 5, within: null, itemCount: 3, items: [{ at: 4, value: 1 }] },
      total: { kind: "fold", inputs: ["second"], state: 0 },
    } },
    idle: { facts: { none: { kind: "window", input: "unused", count: 1, max: 1, within: 10, itemCount: 0, items: [] } } },
  },
  decisions: { act: ["recent"] },
  clock: { custom: false, last: 7 },
};

const model = {
  id: 1,
  name: "Guard",
  hooks: [
    { index: 0, kind: "signal", name: "hit", callbackName: "hit", invocationCount: 3 },
    { index: 1, kind: "signal", name: "quiet", callbackName: "quiet", invocationCount: 0 },
    rulesHook,
    { index: 4, kind: "connect", listener: true, connectionId: 8, order: 1, sourceModelId: 2, signal: "changed", destinationModelId: 1, callbackName: "onChanged", status: "active" },
  ],
} as unknown as ModelInspection;

const relations: readonly ModelRelation[] = [
  { kind: "connection", connectionId: 5, order: 1, ownerModelId: 3, sourceModelId: 1, signal: "hit", destinationModelId: 2, slot: "apply", status: "active" },
  { kind: "listener", connectionId: 8, sourceModelId: 2, signal: "changed", listenerModelId: 1, hookIndex: 4, callbackName: "onChanged", status: "active" },
  { kind: "rule-input", sourceModelId: 1, signal: "hit", ownerModelId: 1, hookIndex: 2, input: "first" },
  { kind: "rule-input", sourceModelId: 1, signal: "hit", ownerModelId: 1, hookIndex: 2, input: "second" },
];

const layout = (availableWidth?: number) => layoutSignalStructure({
  ...(availableWidth !== undefined ? { availableWidth } : {}),
  model,
  relations,
  nameOf: (id) => (id === 2 ? "Other" : "Model"),
  isDisposed: (id) => id === 9,
});

describe("layoutSignalStructure", () => {
  it("draws two inputs on one Signal as two distinct labelled lines", () => {
    const edges = layout().edges.filter((edge) => edge.from === "signal:hit" && edge.kind === "rule-input");
    expect(edges.map((edge) => edge.label)).toEqual(["first", "second"]);
    expect(new Set(edges.map((edge) => edge.path)).size).toBe(2);
  });

  it("draws no line for an input bound to null", () => {
    const { nodes, edges } = layout();
    const off = nodes.find((node) => node.id === "input:2:unused")!;
    expect(off.state).toBe("off");
    expect(edges.filter((edge) => edge.from === off.id || edge.to === off.id)).toEqual([]);
  });

  it("continues inputs to rules and decisions, and marks a disposed source", () => {
    const { nodes, edges } = layout();
    const pairs = edges.map((edge) => `${edge.from}>${edge.to}`);
    expect(pairs).toContain("input:2:first>rule:2:recent");
    expect(pairs).toContain("input:2:second>rule:2:recent");
    expect(pairs).toContain("rule:2:recent>decision:2:act");
    expect(nodes.find((node) => node.id === "source:9:end")?.state).toBe("disposed");
    // The listener is this Model's own; its source is a name tag, listed once.
    expect(nodes.find((node) => node.id === "source:2:changed")).toMatchObject({ foreign: true, modelId: 2, title: "Other #2" });
    expect(nodes.filter((node) => node.kind === "listener")).toHaveLength(1);
  });

  it("keeps the nodes of a column apart", () => {
    const { nodes } = layout();
    for (const a of nodes) {
      for (const b of nodes) {
        if (a !== b && a.x === b.x) expect(a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
    }
  });

  it("FEAT-049 S1: narrows the column gaps to the available width and keeps right padding", () => {
    const natural = layout();
    const minimum = layout(1);
    expect(minimum.width).toBeLessThan(1254);
    for (const available of [minimum.width, 1254, natural.width, 3000]) {
      const { nodes, width } = layout(available);
      expect(width).toBeLessThanOrEqual(available);
      expect(Math.max(...nodes.map((node) => node.x + node.width)) + 20).toBeLessThanOrEqual(width);
    }
    expect(layout(3000)).toEqual(natural);
  });

  it("FEAT-049 S2: no line passes through an input label and labels do not collide", () => {
    for (const available of [undefined, 1254, 1]) {
      const { edges, nodes } = layout(available);
      const labelled = edges.filter((edge) => edge.label !== undefined).map((edge) => ({
        edge,
        // Right-aligned 10.5px monospace text, at most 12 characters, 6px a character.
        box: { left: edge.labelX - Math.min(12, edge.label!.length) * 6, right: edge.labelX, top: edge.labelY - 9, bottom: edge.labelY + 3 },
      }));
      expect(labelled.length).toBeGreaterThan(2);
      for (const { edge, box } of labelled) {
        for (const other of edges) expect(pathHitsBox(other.path, box)).toBe(false);
        for (const other of labelled) if (other.edge !== edge) expect(boxesOverlap(box, other.box)).toBe(false);
        for (const node of nodes) {
          expect(boxesOverlap(box, { left: node.x, right: node.x + node.width, top: node.y, bottom: node.y + node.height })).toBe(false);
        }
      }
    }
  });
});

interface SourcePort { readonly hit: Signal<readonly []> }
const sourcePort = Behavon.createPort<SourcePort>({ hit: Behavon.SignalType() });
const Source: Model<undefined, null, SourcePort> = () => {
  const hit = Behavon.useCallback(() => {}, []);
  Behavon.useSignal(sourcePort, "hit", hit);
  Behavon.useExport(sourcePort, "hit");
  return null;
};
const Listening: Model<ModelInstance<undefined, null, SourcePort>, null> = (source) => {
  const port = Behavon.usePort(source);
  const onHit = Behavon.useCallback(() => {}, []);
  Behavon.useListen(port.hit, onHit);
  return null;
};

it("reads relations again only when the wiring of the selected Model changed", async () => {
  const collector = createInspectionCollector();
  const server = createDevToolsUiServer({ port: 0 });
  const source = Behavon.createModel(Source, undefined);
  const listener = Behavon.createModel(Listening, source);
  try {
    const { httpUrl } = await server.start();
    const session = server.registerCollectorSession(collector, { label: "structure" });
    const methods: string[] = [];
    const adapter = createDevToolsClientAdapter({
      apiBaseUrl: httpUrl,
      token: server.token,
      fetchImpl: (url, init) => {
        if (typeof init?.body === "string") methods.push((JSON.parse(init.body) as { method: string }).method);
        return fetch(url, init);
      },
    });
    const options = {
      preferredSessionId: session.sessionId,
      includeDisposed: true,
      tab: "signal-structure" as const,
      selectedModelId: runtimeInspector.getModelId(source) as number,
    };
    const first = await adapter.fetchWorkspaceSnapshot(options);
    expect(first.modelDetail?.model?.hooks.some((hook) => hook.kind === "signal")).toBe(true);
    expect(first.relationshipGraph.relations.map((relation) => relation.kind)).toContain("listener");
    methods.length = 0;

    source.hit();
    const polled = await adapter.fetchWorkspaceSnapshot({ ...options, existingStructure: first });
    expect(methods).toContain("inspectModel");
    expect(methods).not.toContain("getRelationshipGraph");
    expect(polled.relationshipGraph).toBe(first.relationshipGraph);
    expect(polled.modelDetail?.model?.hooks.find((hook) => hook.kind === "signal")).toMatchObject({ invocationCount: 1 });

    await adapter.fetchWorkspaceSnapshot({
      ...options, selectedModelId: runtimeInspector.getModelId(listener) as number, existingStructure: first,
    });
    expect(methods).toContain("getRelationshipGraph");
  } finally {
    listener.dispose();
    source.dispose();
    collector.disconnect();
    await server.stop();
  }
});
