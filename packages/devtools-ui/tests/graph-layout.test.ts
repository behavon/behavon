import { describe, expect, it } from "vitest";
import type {
  CausalityGraph,
  CausalityNode,
  ModelRelation,
  ModelSummary,
  RelationshipGraph,
} from "behavon/inspector";
import {
  layoutCausalityDag,
  layoutRelationshipGraph,
  scrollToReveal,
  visibleRelationshipEdges,
  visibleRelationshipNodes,
} from "../src/client/layout/graph-layout.js";
import { boxesOverlap, pathHitsBox, samplePath, type Box } from "./svg-path.js";

function makeNode(
  operationId: number,
  primaryType: CausalityNode["primaryType"],
  label: string,
  modelId?: number,
): CausalityNode {
  return {
    operationId,
    primaryType,
    label,
    timestamp: 1000 + operationId,
    ...(modelId !== undefined ? { modelId } : {}),
    causes: [],
    events: [],
    directCauseOperationIds: [],
    directEffectOperationIds: [],
  };
}

function makeModel(id: number, name: string): ModelSummary {
  return {
    id,
    name,
    status: "active",
    createdAt: 1000,
    evaluationCount: 2,
    commitCount: 2,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
  };
}

describe("layoutCausalityDag", () => {
  it("returns default empty layout for an empty graph", () => {
    const empty: CausalityGraph = {
      rootOperationId: 1,
      direction: "backward",
      nodes: [],
      edges: [],
      unobservedBoundaries: [],
    };
    expect(layoutCausalityDag(empty)).toEqual({
      width: 640,
      height: 260,
      nodes: [],
      edges: [],
    });
  });

  it("lays out a DAG left-to-right with topological ranks, categories, and cubic edge paths", () => {
    const graph: CausalityGraph = {
      rootOperationId: 3,
      direction: "backward",
      nodes: [
        makeNode(1, "signal-invoked", "Order#1.submit", 1),
        makeNode(2, "state-enqueued", "Inventory#2 state[0]", 2),
        makeNode(3, "evaluation-started", "Summary#3 eval", 3),
        makeNode(4, "snapshot-published", "Summary#3 snapshot", 3),
      ],
      edges: [
        { fromOperationId: 1, toOperationId: 2, relation: "parent" },
        { fromOperationId: 2, toOperationId: 3, relation: "cause", causeKind: "state-update" },
        { fromOperationId: 3, toOperationId: 4, relation: "parent" },
      ],
      unobservedBoundaries: [],
    };

    const layout = layoutCausalityDag(graph);
    expect(layout.nodes).toHaveLength(4);
    expect(layout.edges).toHaveLength(3);
    expect(layout.width).toBeGreaterThanOrEqual(640);
    expect(layout.height).toBeGreaterThanOrEqual(260);

    const byOp = new Map(layout.nodes.map((n) => [n.operationId, n]));
    const n1 = byOp.get(1)!;
    const n2 = byOp.get(2)!;
    const n3 = byOp.get(3)!;
    const n4 = byOp.get(4)!;

    // Strictly increasing X across topological layers
    expect(n1.x).toBeLessThan(n2.x);
    expect(n2.x).toBeLessThan(n3.x);
    expect(n3.x).toBeLessThan(n4.x);

    expect(n1.category).toBe("signal-slot");
    expect(n2.category).toBe("state-tx");
    expect(n3.category).toBe("evaluation");
    expect(n4.category).toBe("effect-snapshot");
    expect(n3.isRoot).toBe(true);
    expect(n1.isRoot).toBe(false);

    for (const edge of layout.edges) {
      expect(edge.path).toMatch(/^M \S+ \S+ C /);
      expect(Number.isFinite(edge.labelX)).toBe(true);
      expect(Number.isFinite(edge.labelY)).toBe(true);
    }
    expect(layout.edges.find((e) => e.fromKey === "op:2" && e.toKey === "op:3")?.label).toBe("state-update");
  });

  it("handles cyclic graphs without infinite loops and assigns finite coordinates", () => {
    const cyclic: CausalityGraph = {
      rootOperationId: 1,
      direction: "forward",
      nodes: [
        makeNode(1, "signal-invoked", "A.ping", 1),
        makeNode(2, "slot-delivered", "B.pong", 2),
      ],
      edges: [
        { fromOperationId: 1, toOperationId: 2, relation: "cause", causeKind: "signal-delivery" },
        { fromOperationId: 2, toOperationId: 1, relation: "cause", causeKind: "signal-delivery" },
      ],
      unobservedBoundaries: [],
    };

    const layout = layoutCausalityDag(cyclic);
    expect(layout.nodes).toHaveLength(2);
    expect(layout.edges).toHaveLength(2);
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });

  it("BUG-148: a back edge from an operation ID that received a later event keeps causes left of effects", () => {
    const graph: CausalityGraph = {
      rootOperationId: 4,
      direction: "backward",
      nodes: [
        makeNode(1, "signal-invoked", "A.go", 1),
        makeNode(2, "state-enqueued", "B state[0]", 2),
        makeNode(3, "evaluation-started", "C eval", 3),
        makeNode(4, "snapshot-published", "C snapshot", 3),
      ],
      edges: [
        { fromOperationId: 1, toOperationId: 2, relation: "parent" },
        { fromOperationId: 2, toOperationId: 3, relation: "cause", causeKind: "state-update" },
        { fromOperationId: 3, toOperationId: 2, relation: "cause", causeKind: "external" },
        { fromOperationId: 3, toOperationId: 4, relation: "parent" },
      ],
      unobservedBoundaries: [],
    };
    const layout = layoutCausalityDag(graph);
    const x = new Map(layout.nodes.map((n) => [n.operationId, n.x]));
    expect(x.get(1)!).toBeLessThan(x.get(2)!);
    expect(x.get(2)!).toBeLessThan(x.get(3)!);
    expect(x.get(3)!).toBeLessThan(x.get(4)!);
    expect(layout.edges).toHaveLength(4);
  });

  it("BUG-148: keeps the coordinates of a graph without a cycle", () => {
    const graph: CausalityGraph = {
      rootOperationId: 4,
      direction: "backward",
      nodes: [
        makeNode(1, "signal-invoked", "A.go", 1),
        makeNode(2, "state-enqueued", "B state[0]", 2),
        makeNode(3, "state-enqueued", "B state[1]", 2),
        makeNode(4, "evaluation-started", "C eval", 3),
      ],
      edges: [
        { fromOperationId: 1, toOperationId: 2, relation: "parent" },
        { fromOperationId: 1, toOperationId: 3, relation: "parent" },
        { fromOperationId: 2, toOperationId: 4, relation: "cause", causeKind: "state-update" },
        { fromOperationId: 3, toOperationId: 4, relation: "cause", causeKind: "state-update" },
      ],
      unobservedBoundaries: [{ targetOperationId: 1, reason: "external" }],
    };
    const layout = layoutCausalityDag(graph);
    expect(layout.nodes.map((n) => [n.key, n.x, n.y])).toEqual([
      ["boundary:0", 40, 96],
      ["op:1", 420, 96],
      ["op:2", 800, 49],
      ["op:3", 800, 143],
      ["op:4", 1180, 96],
    ]);
  });

  it("positions unobserved external and evicted boundaries to the left of their target operations", () => {
    const graph: CausalityGraph = {
      rootOperationId: 10,
      direction: "backward",
      nodes: [makeNode(10, "evaluation-started", "Cart#1 eval", 1)],
      edges: [],
      unobservedBoundaries: [
        {
          targetOperationId: 10,
          reason: "external",
          externalSource: { source: "dom", externalId: "btn-click", label: "Click Checkout" },
        },
        {
          targetOperationId: 10,
          reason: "evicted",
          referencedOperationId: 2,
        },
      ],
    };

    const layout = layoutCausalityDag(graph);
    const opNode = layout.nodes.find((n) => n.kind === "operation")!;
    const boundaryNodes = layout.nodes.filter((n) => n.kind === "boundary");
    expect(boundaryNodes).toHaveLength(2);
    expect(boundaryNodes.map((b) => b.label)).toEqual(["Click Checkout", "Unobserved (evicted)"]);
    for (const b of boundaryNodes) {
      expect(b.category).toBe("boundary");
      expect(b.x).toBeLessThan(opNode.x);
    }
    const boundaryEdges = layout.edges.filter((e) => e.relation === "boundary");
    expect(boundaryEdges).toHaveLength(2);
    expect(boundaryEdges.every((e) => e.toKey === "op:10")).toBe(true);
  });
});

describe("layoutRelationshipGraph", () => {
  const allKinds = new Set<ModelRelation["kind"]>([
    "observation",
    "port-reference",
    "connection",
    "snapshot-channel",
    "external-store",
  ]);

  it("keeps every intersecting row across wrapped columns at each zoom", () => {
    const { nodes } = layoutRelationshipGraph(
      { models: Array.from({ length: 999 }, (_, i) => makeModel(i + 1, "Item")), relations: [] },
      { selectedModelId: 999, neighborhoodOnly: false, enabledKinds: allKinds },
    );
    for (const zoom of [0.5, 1, 1.75]) {
      for (const target of [nodes[0]!, nodes[410]!, nodes.at(-1)!]) {
        const left = target.x * zoom + 10;
        const top = target.y * zoom + 10;
        const visible = visibleRelationshipNodes(nodes, { left, top, width: 500, height: 400 }, zoom);
        expect(visible).toContain(target);
        expect(visible.length).toBeLessThan(40);
        for (const node of nodes) {
          if ((node.x + node.width) * zoom >= left && node.x * zoom <= left + 500 &&
              (node.y + node.height) * zoom >= top && node.y * zoom <= top + 400) {
            expect(visible).toContain(node);
          }
        }
      }
    }
  });

  it("returns default empty layout when there are no models", () => {
    const empty: RelationshipGraph = { models: [], relations: [] };
    expect(
      layoutRelationshipGraph(empty, {
        selectedModelId: null,
        neighborhoodOnly: false,
        enabledKinds: allKinds,
      }),
    ).toEqual({
      width: 640,
      height: 280,
      nodes: [],
      groups: [],
      edges: [],
      externalBadges: [],
    });
  });

  it("lays out models, all relation kinds, 3rd-party connection owner edges, external badges, and neighborhood filter", () => {
    const graph: RelationshipGraph = {
      models: [
        makeModel(1, "Coordinator"),
        makeModel(2, "Order"),
        makeModel(3, "Inventory"),
        makeModel(4, "Summary"),
        makeModel(5, "Unrelated"),
      ],
      relations: [
        {
          kind: "connection",
          connectionId: 7,
          ownerModelId: 1,
          sourceModelId: 2,
          signal: "cancel",
          destinationModelId: 3,
          slot: "restore",
          order: 0,
          status: "active",
        },
        { kind: "observation", observerModelId: 4, targetModelId: 3, hookIndex: 0, relationStatus: "active" },
        { kind: "port-reference", consumerModelId: 1, targetModelId: 2, hookIndex: 0 },
        {
          kind: "snapshot-channel",
          ownerModelId: 4,
          hookIndex: 0,
          familyLabel: "summary",
          rootPath: "status",
          consumerModelIds: [],
          subscriberCount: 3,
        },
        { kind: "external-store", consumerModelId: 3, hookIndex: 1, subscribed: true },
      ],
    };

    const full = layoutRelationshipGraph(graph, {
      selectedModelId: 3,
      neighborhoodOnly: false,
      enabledKinds: allKinds,
    });
    expect(full.nodes).toHaveLength(5);
    expect(full.nodes.find((n) => n.id === 3)?.selected).toBe(true);
    // connection + connection-owner + observation + port-reference = 4 edges
    expect(full.edges.map((e) => e.kind)).toEqual(
      expect.arrayContaining(["connection", "connection-owner", "observation", "port-reference"]),
    );
    // snapshot external subscribers badge + external-store badge = 2 badges
    expect(full.externalBadges).toHaveLength(2);

    // Neighborhood filter around Model #3 excludes Model #5
    const neighborhood = layoutRelationshipGraph(graph, {
      selectedModelId: 3,
      neighborhoodOnly: true,
      enabledKinds: allKinds,
    });
    expect(neighborhood.nodes.map((n) => n.id)).not.toContain(5);
    expect(neighborhood.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([1, 2, 3, 4]));
  });

  it("handles cyclic model relationships cleanly with distinct edge paths", () => {
    const cyclic: RelationshipGraph = {
      models: [makeModel(1, "Alpha"), makeModel(2, "Beta")],
      relations: [
        { kind: "observation", observerModelId: 1, targetModelId: 2, hookIndex: 0, relationStatus: "active" },
        { kind: "observation", observerModelId: 2, targetModelId: 1, hookIndex: 0, relationStatus: "active" },
      ],
    };

    const layout = layoutRelationshipGraph(cyclic, {
      selectedModelId: null,
      neighborhoodOnly: false,
      enabledKinds: allKinds,
    });
    expect(layout.nodes).toHaveLength(2);
    expect(layout.edges).toHaveLength(2);
    expect(layout.edges[0]!.path).not.toBe(layout.edges[1]!.path);
    for (const n of layout.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
  });

  describe("BUG-147: method 1 — useModel groups boxed, wiring spread around the most-connected Model", () => {
    const opts = { selectedModelId: null, neighborhoodOnly: false, enabledKinds: allKinds };
    const conn = (id: number, from: number, to: number, owner = from): ModelRelation => ({
      kind: "connection",
      connectionId: id,
      ownerModelId: owner,
      sourceModelId: from,
      signal: "s" + id,
      destinationModelId: to,
      slot: "t" + id,
      order: 0,
      status: "active",
    });
    const obs = (target: number, observer: number): ModelRelation => ({
      kind: "observation",
      observerModelId: observer,
      targetModelId: target,
      hookIndex: 0,
      relationStatus: "active",
    });
    const port = (consumer: number, target: number): ModelRelation => ({
      kind: "port-reference",
      consumerModelId: consumer,
      targetModelId: target,
      hookIndex: 0,
    });
    const models = (n: number): ModelSummary[] =>
      Array.from({ length: n }, (_, i) => makeModel(i + 1, "M" + (i + 1)));
    type Layout = ReturnType<typeof layoutRelationshipGraph>;
    type Rect = { x: number; y: number; width: number; height: number };
    const overlaps = (a: Rect, b: Rect): boolean =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const byId = (layout: Layout) => new Map(layout.nodes.map((n) => [n.id, n]));
    const centerX = (n: Rect): number => n.x + n.width / 2;

    // Invariants every layout must keep.
    const checkInvariants = (layout: Layout): void => {
      const { nodes, groups } = layout;
      for (const n of nodes) {
        expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
        expect(n.x).toBeGreaterThanOrEqual(0);
        expect(n.y).toBeGreaterThanOrEqual(0);
        expect(n.x + n.width).toBeLessThanOrEqual(layout.width);
        expect(n.y + n.height).toBeLessThanOrEqual(layout.height);
      }
      // Emission order that visibleRelationshipNodes relies on.
      for (let i = 1; i < nodes.length; i += 1) {
        const a = nodes[i - 1]!;
        const b = nodes[i]!;
        expect(a.x < b.x || (a.x === b.x && a.y < b.y)).toBe(true);
      }
      // Sorted by x, so only nodes whose x ranges meet can overlap.
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length && nodes[j]!.x < nodes[i]!.x + nodes[i]!.width; j += 1) {
          expect(overlaps(nodes[i]!, nodes[j]!)).toBe(false);
        }
      }
      for (const g of groups) {
        expect(g.x + g.width).toBeLessThanOrEqual(layout.width);
        expect(g.y + g.height).toBeLessThanOrEqual(layout.height);
        const memberSet = new Set(g.memberIds);
        for (const n of nodes) {
          if (memberSet.has(n.id)) {
            expect(n.x).toBeGreaterThan(g.x);
            expect(n.y).toBeGreaterThan(g.y);
            expect(n.x + n.width).toBeLessThan(g.x + g.width);
            expect(n.y + n.height).toBeLessThan(g.y + g.height);
          } else {
            expect(overlaps(n, g)).toBe(false);
          }
        }
      }
      for (let i = 0; i < groups.length; i += 1)
        for (let j = i + 1; j < groups.length; j += 1) expect(overlaps(groups[i]!, groups[j]!)).toBe(false);
    };

    // Edges sampled along the cubic; counts edges that pass through a node that is not an endpoint.
    const edgesThroughNodes = (layout: Layout): number => {
      let count = 0;
      for (const e of layout.edges) {
        const points = samplePath(e.path, 16);
        const hit = layout.nodes.some((n) => {
          if (n.id === e.fromId || n.id === e.toId) return false;
          for (const [x, y] of points) {
            if (x > n.x + 2 && x < n.x + n.width - 2 && y > n.y + 2 && y < n.y + n.height - 2) return true;
          }
          return false;
        });
        if (hit) count += 1;
      }
      return count;
    };

    it("is deterministic: the same input gives the same coordinates", () => {
      const graph = { models: models(8), relations: [obs(1, 2), conn(1, 3, 1), conn(2, 1, 4), port(5, 3), conn(3, 6, 7)] };
      expect(layoutRelationshipGraph(graph, opts)).toEqual(layoutRelationshipGraph(graph, opts));
    });

    it("one Model: one node inside the canvas, no group box", () => {
      const layout = layoutRelationshipGraph({ models: models(1), relations: [] }, opts);
      expect(layout.nodes).toHaveLength(1);
      expect(layout.groups).toEqual([]);
      checkInvariants(layout);
    });

    it("only unrelated Models: a grid with several columns and rows", () => {
      const layout = layoutRelationshipGraph({ models: models(12), relations: [] }, opts);
      checkInvariants(layout);
      expect(layout.groups).toEqual([]);
      const xs = new Set(layout.nodes.map((n) => n.x));
      const ys = new Set(layout.nodes.map((n) => n.y));
      expect(xs.size).toBeGreaterThan(1);
      expect(ys.size).toBeGreaterThan(1);
      expect(xs.size * ys.size).toBeGreaterThanOrEqual(12);
    });

    it("one hub with many spokes: the hub is in the centre with spokes on both sides", () => {
      const relations = Array.from({ length: 10 }, (_, i) => conn(i + 1, 1, i + 2));
      const layout = layoutRelationshipGraph({ models: models(11), relations }, opts);
      checkInvariants(layout);
      const n = byId(layout);
      const hub = centerX(n.get(1)!);
      const spokes = [...n.values()].filter((x) => x.id !== 1);
      expect(spokes.filter((s) => centerX(s) < hub).length).toBe(5);
      expect(spokes.filter((s) => centerX(s) > hub).length).toBe(5);
      expect(edgesThroughNodes(layout)).toBe(0);
    });

    it("two hubs: both are placed, the more connected one in the centre, no edge through a node", () => {
      const relations: ModelRelation[] = [];
      let id = 1;
      for (let i = 0; i < 6; i += 1) relations.push(conn(id++, 1, 3 + i));
      for (let i = 0; i < 4; i += 1) relations.push(conn(id++, 2, 9 + i));
      relations.push(conn(id++, 1, 2));
      const layout = layoutRelationshipGraph({ models: models(12), relations }, opts);
      checkInvariants(layout);
      const n = byId(layout);
      const xs = layout.nodes.map(centerX);
      const hub1 = centerX(n.get(1)!);
      expect(xs.some((x) => x < hub1)).toBe(true);
      expect(xs.some((x) => x > hub1)).toBe(true);
      expect(edgesThroughNodes(layout)).toBe(0);
    });

    it("a useModel group of 3 is one box; Models wired both ways through different Signal/Slot stay outside it", () => {
      // Shape of plan/BUG-147/results/inputs/b-bidirectional.json: Summary(6) observes Ping(2) and Left(3);
      // Ping<->Pong(1) wired by Ping, Left<->Pong(4) wired by Coordinator(5).
      const relations: ModelRelation[] = [
        port(2, 1), conn(26, 2, 1, 2), conn(27, 1, 2, 2),
        port(5, 3), port(5, 4), conn(28, 3, 4, 5), conn(29, 4, 3, 5),
        obs(2, 6), obs(3, 6),
      ];
      const layout = layoutRelationshipGraph({ models: models(6), relations }, opts);
      checkInvariants(layout);
      expect(layout.groups).toHaveLength(1);
      expect([...layout.groups[0]!.memberIds].sort()).toEqual([2, 3, 6]);
      const n = byId(layout);
      // Inside the box the observed targets sit left of the observer.
      expect(n.get(2)!.x).toBeLessThan(n.get(6)!.x);
      expect(n.get(3)!.x).toBeLessThan(n.get(6)!.x);
      // The two directions of each wired pair get distinct paths.
      const paths = layout.edges.filter((e) => e.kind === "connection").map((e) => e.path);
      expect(new Set(paths).size).toBe(paths.length);
      expect(edgesThroughNodes(layout)).toBe(0);
    });

    it("a Model that uses the same target with usePort and useModel: one group, both edges drawn", () => {
      const relations = [port(1, 2), obs(2, 1), conn(1, 2, 3), conn(2, 3, 4)];
      const layout = layoutRelationshipGraph({ models: models(4), relations }, opts);
      checkInvariants(layout);
      expect(layout.groups.map((g) => [...g.memberIds].sort())).toEqual([[1, 2]]);
      expect(layout.edges.map((e) => e.kind).sort()).toEqual(["connection", "connection", "observation", "port-reference"]);
      const [p, o] = [layout.edges.find((e) => e.kind === "port-reference")!, layout.edges.find((e) => e.kind === "observation")!];
      expect(p.path).not.toBe(o.path);
      // usePort does not change the placement compared with useModel alone.
      expect(layoutRelationshipGraph({ models: models(4), relations: relations.slice(1) }, opts).nodes).toEqual(layout.nodes);
    });

    it("a group member wired to an outside Model: the outside Model sits on that member's side, outside the box", () => {
      // 1 observes 2 (2 left, 1 right inside the box); 3 is wired to 1, 4 to 2.
      const layout = layoutRelationshipGraph(
        { models: models(4), relations: [obs(2, 1), conn(1, 1, 3), conn(2, 4, 2), conn(3, 1, 4)] },
        opts,
      );
      checkInvariants(layout);
      expect(layout.groups).toHaveLength(1);
      const n = byId(layout);
      const box = layout.groups[0]!;
      expect(overlaps(n.get(3)!, box)).toBe(false);
      expect(overlaps(n.get(4)!, box)).toBe(false);
    });

    it("mutual observation (forbidden by the runtime) still gives finite, non-overlapping coordinates", () => {
      const layout = layoutRelationshipGraph({ models: models(3), relations: [obs(1, 2), obs(2, 1), obs(2, 3), obs(3, 1)] }, opts);
      checkInvariants(layout);
      expect(layout.groups).toHaveLength(1);
      expect(layout.edges).toHaveLength(4);
      expect(layout.edges[0]!.path).not.toBe(layout.edges[1]!.path);
    });

    it("neighbourhood and kind filters keep working when they leave only part of a group", () => {
      const relations = [obs(1, 2), obs(2, 3), conn(1, 3, 4), port(4, 5)];
      const graph = { models: models(5), relations };
      const near = layoutRelationshipGraph(graph, { selectedModelId: 1, neighborhoodOnly: true, enabledKinds: allKinds });
      checkInvariants(near);
      expect(near.nodes.map((n) => n.id).sort()).toEqual([1, 2]);
      expect(near.groups.map((g) => [...g.memberIds].sort())).toEqual([[1, 2]]);
      const noObs = layoutRelationshipGraph(graph, {
        selectedModelId: null,
        neighborhoodOnly: false,
        enabledKinds: new Set<ModelRelation["kind"]>(["connection", "port-reference"]),
      });
      checkInvariants(noObs);
      expect(noObs.groups).toEqual([]);
      expect(noObs.nodes).toHaveLength(5);
    });

    it("listener and rule-input relations count as neighbours, including a self-bound one", () => {
      const relations: ModelRelation[] = [
        { kind: "listener", connectionId: 1, sourceModelId: 1, signal: "s", listenerModelId: 2, hookIndex: 0, callbackName: "on", status: "active" },
        { kind: "rule-input", sourceModelId: 3, signal: "s", ownerModelId: 1, hookIndex: 1, input: "failure" },
        { kind: "rule-input", sourceModelId: 1, signal: "s", ownerModelId: 1, hookIndex: 1, input: "lock" },
      ];
      const near = layoutRelationshipGraph({ models: models(4), relations }, {
        selectedModelId: 1,
        neighborhoodOnly: true,
        enabledKinds: new Set<ModelRelation["kind"]>(["listener", "rule-input"]),
      });
      checkInvariants(near);
      expect(near.nodes.map((n) => n.id).sort()).toEqual([1, 2, 3]);
    });

    describe("listener and rule-input edges", () => {
      const newKinds = { ...opts, enabledKinds: new Set<ModelRelation["kind"]>([...allKinds, "listener", "rule-input"]) };
      const listen = (id: number, from: number, to: number): ModelRelation => ({
        kind: "listener", connectionId: id, sourceModelId: from, signal: "s" + id, listenerModelId: to,
        hookIndex: 0, callbackName: "on" + id, status: "active",
      });
      const rule = (from: number, to: number, input: string): ModelRelation => ({
        kind: "rule-input", sourceModelId: from, signal: "hit", ownerModelId: to, hookIndex: 3, input,
      });
      it("draws them from the source Model to the listening or owner Model as wiring, outside any group", () => {
        const layout = layoutRelationshipGraph({ models: models(3), relations: [listen(1, 1, 2), rule(1, 3, "failure")] }, newKinds);
        checkInvariants(layout);
        expect(layout.groups).toEqual([]);
        expect(layout.edges).toMatchObject([
          { key: "listener:1", kind: "listener", fromId: 1, toId: 2, connectionId: 1, label: "s1" },
          { key: "rule-input:3:3:failure", kind: "rule-input", fromId: 1, toId: 3, label: "hit → failure" },
        ]);
        // Wired Models sit on both sides of the hub, as with useConnect.
        const wired = layoutRelationshipGraph({ models: models(3), relations: [conn(1, 1, 2), conn(2, 1, 3)] }, newKinds);
        const columns = (l: Layout) => l.nodes.map((n) => [n.id, n.y]);
        expect(columns(layout)).toEqual(columns(wired));
        // The kind filter removes the edges.
        expect(layoutRelationshipGraph({ models: models(3), relations: [listen(1, 1, 2), rule(1, 3, "x")] }, opts).edges).toEqual([]);
      });

      it("two inputs of one useRules bound to the same Signal keep unique keys and separate paths and labels", () => {
        const layout = layoutRelationshipGraph({ models: models(2), relations: [rule(1, 2, "a"), rule(1, 2, "b")] }, newKinds);
        expect(layout.edges.map((e) => e.key)).toEqual(["rule-input:2:3:a", "rule-input:2:3:b"]);
        const [a, b] = layout.edges;
        expect(a!.path).not.toBe(b!.path);
        expect(Math.abs(a!.labelY - b!.labelY)).toBeGreaterThanOrEqual(12);
      });

      it("a self edge is a loop on top of the node and leaves the columns unchanged", () => {
        const base = [obs(1, 2), conn(9, 2, 3)];
        const selfEdges = [listen(1, 2, 2), rule(2, 2, "a"), rule(2, 2, "b"), conn(10, 3, 3)];
        const without = layoutRelationshipGraph({ models: models(3), relations: base }, newKinds);
        const layout = layoutRelationshipGraph({ models: models(3), relations: [...base, ...selfEdges] }, newKinds);
        checkInvariants(layout);
        expect(layout.nodes.map((n) => [n.id, n.x])).toEqual(without.nodes.map((n) => [n.id, n.x]));
        expect(layout.groups.map((g) => g.memberIds)).toEqual(without.groups.map((g) => g.memberIds));

        const loops = layout.edges.filter((e) => e.fromId === e.toId);
        expect(loops).toHaveLength(4);
        expect(new Set(loops.map((e) => e.path)).size).toBe(4);
        for (const e of loops) {
          const node = byId(layout).get(e.fromId)!;
          const points = samplePath(e.path);
          expect(points[0]![1]).toBe(node.y);
          expect(points.at(-1)![1]).toBe(node.y);
          for (const [x, y] of points) {
            expect(x > node.x && x < node.x + node.width).toBe(true);
            expect(y).toBeLessThanOrEqual(node.y);
            expect(y).toBeGreaterThan(0);
          }
          expect(e.labelY).toBeLessThan(node.y);
          expect(e.labelY).toBeGreaterThan(10);
        }
        const ruleLoops = loops.filter((e) => e.fromId === 2);
        expect(new Set(ruleLoops.map((e) => e.labelY)).size).toBe(3);
      });

      it("many self edges in a stacked group stay clear of the node above", () => {
        const inputs = Array.from({ length: 8 }, (_, i) => rule(2, 2, "in" + i));
        const layout = layoutRelationshipGraph({ models: models(3), relations: [obs(1, 3), obs(2, 3), ...inputs] }, newKinds);
        checkInvariants(layout);
        const above = byId(layout).get(1)!;
        const self = byId(layout).get(2)!;
        expect(self.x).toBe(above.x);
        expect(above.y).toBeLessThan(self.y);
        const loops = layout.edges.filter((edge) => edge.fromId === edge.toId);
        expect(loops).toHaveLength(8);
        for (const e of loops) {
          expect(e.labelY - 10).toBeGreaterThan(above.y + above.height);
          for (const [, y] of samplePath(e.path)) expect(y).toBeGreaterThan(above.y + above.height);
        }
      });

      // 10px monospace text: the layout estimates 6px a character; the line sits below the baseline.
      const labelBox = (e: Layout["edges"][number]): Box => {
        const half = (e.label.length * 6) / 2;
        return { left: e.labelX - half, right: e.labelX + half, top: e.labelY - 9, bottom: e.labelY + 3 };
      };
      const nodeBox = (n: Layout["nodes"][number]): Box => ({ left: n.x, right: n.x + n.width, top: n.y, bottom: n.y + n.height });
      const checkLabels = (layout: Layout): void => {
        for (const e of layout.edges) {
          const box = labelBox(e);
          for (const n of layout.nodes) expect(boxesOverlap(box, nodeBox(n))).toBe(false);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.top).toBeGreaterThanOrEqual(0);
          for (const other of layout.edges) {
            const samePair = [e.fromId, e.toId].sort().join() === [other.fromId, other.toId].sort().join();
            if (!samePair) continue;
            expect(pathHitsBox(other.path, box)).toBe(false);
            if (other !== e) expect(boxesOverlap(box, labelBox(other))).toBe(false);
          }
        }
      };

      it("FEAT-049 R1: a column gap holds the widest label of its edges plus padding", () => {
        const long: ModelRelation = {
          kind: "connection", connectionId: 1, ownerModelId: 3, sourceModelId: 1, signal: "aVeryLongSignalName",
          destinationModelId: 2, slot: "anotherLongSlotName", order: 0, status: "active",
        };
        const layout = layoutRelationshipGraph({ models: models(2), relations: [long] }, newKinds);
        const [a, b] = layout.nodes;
        expect(b!.x - (a!.x + a!.width)).toBeGreaterThanOrEqual(layout.edges[0]!.label.length * 6 + 48);
        checkLabels(layout);
        // Columns inside a useModel box follow the same rule.
        const boxed = layoutRelationshipGraph({ models: models(3), relations: [obs(1, 2), obs(3, 2), port(2, 1)] }, newKinds);
        const n = byId(boxed);
        expect(n.get(2)!.x - (n.get(1)!.x + n.get(1)!.width)).toBeGreaterThanOrEqual("useModel (observes)".length * 6 + 48);
        checkLabels(boxed);
      });

      it("FEAT-049 R1: the label of an edge that spans several columns is not covered by a node", () => {
        const relations = Array.from({ length: 40 }, (_, i) => conn(i + 1, 1, i + 2));
        checkLabels(layoutRelationshipGraph({ models: models(41), relations }, newKinds));
      });

      it.each([2, 4, 5, 12])("FEAT-049 R2: %i parallel edges of one pair never cross a label of that pair", (count) => {
        const relations = [port(2, 1), listen(1, 1, 2), rule(1, 2, "failure"), rule(1, 2, "lock"),
          ...Array.from({ length: 8 }, (_, i) => rule(1, 2, "input" + i))].slice(0, count);
        // A third Model puts the pair on different heights.
        for (const extra of [[], [conn(90, 1, 3), conn(91, 1, 4), conn(92, 1, 5)]]) {
          const layout = layoutRelationshipGraph({ models: models(5), relations: [...relations, ...extra] }, newKinds);
          checkInvariants(layout);
          checkLabels(layout);
        }
      });

      it("FEAT-049 R2: parallel edges between Models in one column keep their labels clear too", () => {
        const relations = [obs(1, 3), obs(2, 3), port(1, 2), conn(1, 1, 2), rule(2, 1, "a"), rule(1, 1, "self")];
        const layout = layoutRelationshipGraph({ models: models(3), relations }, newKinds);
        expect(byId(layout).get(1)!.x).toBe(byId(layout).get(2)!.x);
        checkLabels(layout);
      });

      it.each([2, 3, 8])("FEAT-049 R3: arrowheads of %i self loops stay apart and each label is beside its own loop", (count) => {
        const relations = [listen(1, 1, 1), ...Array.from({ length: count - 1 }, (_, i) => rule(1, 1, "in" + i))];
        const layout = layoutRelationshipGraph({ models: models(1), relations }, newKinds);
        checkLabels(layout);
        const ends = layout.edges.map((e) => samplePath(e.path).at(-1)!);
        // The active marker is 8 units at stroke width 3.
        for (const a of ends) for (const b of ends) if (a !== b) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThanOrEqual(24);
        for (const e of layout.edges) {
          const box = labelBox(e);
          const distance = (path: string): number => Math.min(...samplePath(path).map(([x, y]) => Math.hypot(
            Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom))));
          expect(distance(e.path)).toBeLessThanOrEqual(12);
        }
      });

      it("FEAT-049 R4: scrolls by the least amount that shows a box, scaled by zoom", () => {
        const box = { left: 800, top: 20, right: 1100, bottom: 140 };
        expect(scrollToReveal(box, { left: 0, top: 0, width: 942, height: 600 }, 1)).toEqual({ left: 158, top: 0 });
        expect(scrollToReveal(box, { left: 900, top: 100, width: 942, height: 600 }, 1)).toEqual({ left: 800, top: 20 });
        expect(scrollToReveal(box, { left: 200, top: 0, width: 942, height: 600 }, 1)).toEqual({ left: 200, top: 0 });
        expect(scrollToReveal(box, { left: 0, top: 0, width: 942, height: 600 }, 0.5)).toEqual({ left: 0, top: 0 });
        // A box larger than the canvas shows its start.
        expect(scrollToReveal(box, { left: 0, top: 0, width: 200, height: 600 }, 1)).toEqual({ left: 800, top: 0 });
      });
    });

    it("999 Models with hubs and groups lay out quickly and keep every invariant", () => {
      const relations: ModelRelation[] = [];
      let id = 1;
      for (let i = 2; i <= 400; i += 1) relations.push(conn(id++, 1, i));
      for (let i = 401; i <= 700; i += 2) relations.push(obs(i, i + 1));
      for (let i = 401; i <= 700; i += 10) relations.push(conn(id++, i, 1 + (i % 50)));
      const graph = { models: models(999), relations };
      layoutRelationshipGraph(graph, opts);
      const t0 = performance.now();
      const layout = layoutRelationshipGraph(graph, opts);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(50);
      expect(layout.nodes).toHaveLength(999);
      checkInvariants(layout);
    });

    it("visibleRelationshipNodes matches a brute-force intersection at several viewports and zooms", () => {
      const relations: ModelRelation[] = [];
      let id = 1;
      for (let i = 2; i <= 120; i += 1) relations.push(conn(id++, 1, i));
      for (let i = 121; i <= 300; i += 2) relations.push(obs(i, i + 1));
      for (let i = 121; i <= 300; i += 7) relations.push(conn(id++, i, 2 + (i % 30)));
      const { nodes, width, height } = layoutRelationshipGraph({ models: models(600), relations }, opts);
      const w = nodes[0]!.width;
      const h = nodes[0]!.height;
      for (const zoom of [0.5, 1, 1.75]) {
        for (let fx = 0; fx <= 1; fx += 0.2) {
          for (let fy = 0; fy <= 1; fy += 0.25) {
            const vp = { left: fx * width * zoom, top: fy * height * zoom, width: 900, height: 600 };
            const visible = new Set(visibleRelationshipNodes(nodes, vp, zoom));
            const l = vp.left / zoom, t = vp.top / zoom, r = (vp.left + vp.width) / zoom, b = (vp.top + vp.height) / zoom;
            for (const n of nodes) {
              const intersects = n.x + n.width >= l && n.x <= r && n.y + n.height >= t && n.y <= b;
              // Overscan: one node on each side (two on the left/top for the outline).
              const inOverscan = n.x >= l - 2 * w && n.x <= r + w && n.y >= t - 2 * h && n.y <= b + h;
              if (intersects) expect(visible.has(n)).toBe(true);
              if (visible.has(n)) expect(inOverscan).toBe(true);
            }
          }
        }
      }
    });
  });

  it("REVIEW-095: keeps long edges crossing the viewport when both endpoints are offscreen while culling distant edges", () => {
    const models: ModelSummary[] = [];
    const relations: ModelRelation[] = [];
    for (let i = 1; i <= 160; i += 1) {
      models.push(makeModel(i, `M${i}`));
    }
    // Edge 1 -> 2 spans horizontally across the middle viewport; 140+ other edges sit far below y=4000
    relations.push({
      kind: "connection",
      connectionId: 1,
      ownerModelId: 1,
      sourceModelId: 1,
      signal: "s",
      destinationModelId: 2,
      slot: "t",
      order: 1,
      status: "active",
    });
    for (let i = 3; i < 155; i += 1) {
      relations.push({
        kind: "observation",
        observerModelId: i,
        targetModelId: i + 1,
        hookIndex: 0,
        relationStatus: "active",
      });
    }
    const layout = layoutRelationshipGraph(
      { models, relations },
      {
        selectedModelId: null,
        neighborhoodOnly: false,
        enabledKinds: new Set(["connection", "observation"]),
      },
    );
    expect(layout.edges.length).toBeGreaterThan(128);
    const crossingEdge = layout.edges.find((e) => e.connectionId === 1)!;
    // Viewport positioned horizontally between crossingEdge.minX and crossingEdge.maxX, vertically covering crossingEdge's Y
    const midX = (crossingEdge.minX + crossingEdge.maxX) / 2;
    const midY = (crossingEdge.minY + crossingEdge.maxY) / 2;
    const culled = visibleRelationshipEdges(
      layout.edges,
      { left: midX - 20, top: midY - 20, width: 40, height: 40 },
      1,
    );
    expect(culled.some((e) => e.connectionId === 1)).toBe(true);
    expect(culled.length).toBeLessThan(layout.edges.length);
  });
});
