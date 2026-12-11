import { afterEach, expect, it, vi } from "vitest";
import Behavon, { type Model, type Signal, type Slot, type TypedModelRef } from "behavon";
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  runtimeInspector,
  type ExportedInspectionSession,
  type InspectionCollectorOptions,
  type InspectionEvent,
  type ModelInspection,
  type ModelRelation,
  type RulesHookInspection,
} from "behavon/inspector";

type Events = { hit: Signal<readonly [unknown]>; lock: Signal<readonly [unknown]> };
const port = Behavon.createPort<Events>({ hit: Behavon.SignalType(), lock: Behavon.SignalType() });
const Source: Model<undefined, undefined, Events> = () => {
  const noop = Behavon.useCallback(() => {}, []);
  Behavon.useSignal(port, "hit", noop);
  Behavon.useSignal(port, "lock", noop);
  Behavon.useExport(port, "hit");
  Behavon.useExport(port, "lock");
  return undefined;
};

const def = Behavon.createRules({
  signals: { failure: true, lock: true, unused: true },
  rules: {
    recent: {
      facts: { items: Behavon.Fact.take("failure", { count: 2, max: 2, within: 10 }) },
      verdict: ({ facts }) => facts.items.length as number,
    },
    quiet: {
      facts: { none: Behavon.Fact.window("unused", { count: 0 }) },
      verdict: () => true,
    },
    latest: {
      facts: { state: Behavon.Fact.fold({ initial: () => ({ last: "none" as unknown }), on: {
        failure: (_state: unknown, value: unknown) => ({ last: value }),
        lock: (state: unknown) => state,
      } }) },
      verdict: ({ facts }) => facts.state as unknown,
    },
  },
  decisions: {
    act: { rules: ["recent", "latest"], resolve: () => ({ consume: [], result: undefined }) },
  },
});

let clockCalls = 0;
let now = 0;
const clock = { now: () => { clockCalls++; return now; } };
function Guard(input: TypedModelRef<Events>) {
  const events = Behavon.usePort(input);
  const rules = Behavon.useRules(def, { signals: { failure: events.hit, lock: events.lock, unused: null } }, { clock });
  const onHit = Behavon.useCallback(function onHit() {}, []);
  Behavon.useListen(events.hit, onHit);
  return rules;
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  clockCalls = 0;
  now = 0;
});
function create() {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  const guard = Behavon.createModel(Guard, source);
  cleanups.push(() => guard.dispose());
  return {
    source, guard,
    sourceId: runtimeInspector.getModelId(source)!,
    guardId: runtimeInspector.getModelId(guard)!,
  };
}
function collect(options?: InspectionCollectorOptions) {
  const collector = createInspectionCollector(options);
  cleanups.push(() => collector.disconnect());
  return collector;
}
function rulesHook(model: ModelInspection | undefined): RulesHookInspection {
  const hook = model?.hooks.find(item => item.kind === "rules");
  if (hook?.kind !== "rules") throw new Error("No rules Hook");
  return hook;
}
function inspectModel(collector: ReturnType<typeof collect>, modelId: number): RulesHookInspection {
  const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as { model?: ModelInspection };
  return rulesHook(detail.model);
}
// A re-evaluation error reaches the process as an uncaught exception.
async function captureScheduledFailure(trigger: () => void): Promise<unknown> {
  let surfaced: unknown;
  const originalEmit = process.emit;
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
    surfaced = args[0];
    return true;
  }) as typeof process.emit;
  try {
    trigger();
    for (let i = 0; i < 3; i++) await Promise.resolve();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}
const wiring = (relations: readonly ModelRelation[]) =>
  relations.filter(relation => relation.kind === "listener" || relation.kind === "rule-input");

it('reports a useRules Hook as kind "rules" with its bindings', () => {
  const { sourceId, guardId } = create();
  const model = runtimeInspector.getModel(guardId)!;
  expect(model.hooks.map(hook => [hook.index, hook.kind])).toEqual([
    [0, "usePort"], [1, "rules"], [2, "effect"], [3, "callback"], [4, "connect"],
  ]);
  expect(model.hooks[4]).toMatchObject({ listener: true, callbackName: "onHit" });
  const hook = rulesHook(model);
  expect(hook).toEqual({
    index: 1,
    kind: "rules",
    signals: {
      failure: { sourceModelId: sourceId, signal: "hit" },
      lock: { sourceModelId: sourceId, signal: "lock" },
      unused: null,
    },
    rules: {
      recent: { facts: { items: {
        kind: "take", input: "failure", count: 2, max: 2, within: 10, itemCount: 0, items: [],
      } } },
      quiet: { facts: { none: {
        kind: "window", input: "unused", count: 0, max: 1, within: null, itemCount: 0, items: [],
      } } },
      latest: { facts: { state: { kind: "fold", inputs: ["failure", "lock"], state: { last: "none" } } } },
    },
    decisions: { act: ["recent", "latest"] },
    clock: { custom: true, last: null },
  });
});

it("reports the committed binding, not the one of a discarded attempt", async () => {
  const left = Behavon.createModel(Source, undefined);
  const right = Behavon.createModel(Source, undefined);
  let change!: (step: number) => void;
  function Switching() {
    const [step, setStep] = Behavon.useState(0);
    const a = Behavon.usePort(left);
    const b = Behavon.usePort(right);
    const events = step === 0 ? a : b;
    const rules = Behavon.useRules(def, { signals: { failure: events.hit, lock: events.lock, unused: null } });
    // The attempt that saw step 1 bound `right`; it is discarded and evaluated again with step 0.
    if (step === 1) setStep(0);
    Behavon.useEffect(() => { change = setStep; }, [setStep]);
    return rules;
  }
  const owner = Behavon.createModel(Switching, undefined);
  cleanups.push(() => left.dispose(), () => right.dispose(), () => owner.dispose());
  const id = runtimeInspector.getModelId(owner)!;
  const bound = () => rulesHook(runtimeInspector.getModel(id)).signals.failure?.sourceModelId;
  expect(bound()).toBe(runtimeInspector.getModelId(left));
  change(1);
  await Promise.resolve();
  expect(bound()).toBe(runtimeInspector.getModelId(left));
  change(2);
  expect(bound()).toBe(runtimeInspector.getModelId(left));
  await Promise.resolve();
  expect(bound()).toBe(runtimeInspector.getModelId(right));
});

it("reports fact memory without any collector attached", () => {
  const { source, guardId } = create();
  for (const value of ["a", "b", "c"]) {
    now += 1;
    source.hit(value);
  }
  now = 1000;
  const hook = rulesHook(runtimeInspector.getModel(guardId));
  // Expired items that no load or consumption has pruned stay visible.
  expect(hook.rules.recent.facts.items).toMatchObject({
    itemCount: 2, items: [{ at: 2, value: "b" }, { at: 3, value: "c" }],
  });
  expect(hook.rules.latest.facts.state).toMatchObject({ kind: "fold", state: { last: "c" } });
  expect(hook.clock).toEqual({ custom: true, last: 3 });
});

it("caps the item list at 100 and carries the total count", () => {
  const source = Behavon.createModel(Source, undefined);
  const big = Behavon.createRules({
    signals: { event: true },
    rules: { all: { facts: { q: Behavon.Fact.take("event", { count: 1, max: 500 }) }, verdict: () => true } },
  });
  const Owner = (input: TypedModelRef<Events>) => {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(big, { signals: { event: events.hit } });
    return rules;
  };
  const owner = Behavon.createModel(Owner, source);
  cleanups.push(() => source.dispose(), () => owner.dispose());
  for (let i = 0; i < 150; i++) source.hit(i);
  const hook = rulesHook(runtimeInspector.getModel(runtimeInspector.getModelId(owner)!));
  const fact = hook.rules.all.facts.q;
  if (fact.kind === "fold") throw new Error("unexpected fold");
  expect(fact.itemCount).toBe(150);
  expect(fact.items).toHaveLength(100);
  expect(fact.items[0].value).toBe(0);
  expect(hook.clock.custom).toBe(false);
});

it("does not call the user clock while inspecting", () => {
  const { source, guardId } = create();
  source.hit(1);
  const before = clockCalls;
  expect(before).toBeGreaterThan(0);
  const collector = collect();
  runtimeInspector.getModel(guardId);
  inspectModel(collector, guardId);
  runtimeInspector.getRelations();
  collector.exportSession();
  expect(clockCalls).toBe(before);
});

it("lists listener and rule-input relations and keeps connection relations unchanged", () => {
  const { sourceId, guardId } = create();
  const collector = collect();
  const connectionId = (runtimeInspector.getModel(guardId)!.hooks[4] as { connectionId: number }).connectionId;
  const expected = [
    { kind: "rule-input", sourceModelId: sourceId, signal: "hit", ownerModelId: guardId, hookIndex: 1, input: "failure" },
    { kind: "rule-input", sourceModelId: sourceId, signal: "lock", ownerModelId: guardId, hookIndex: 1, input: "lock" },
    {
      kind: "listener", connectionId, sourceModelId: sourceId, signal: "hit",
      listenerModelId: guardId, hookIndex: 4, callbackName: "onHit", status: "active",
    },
  ];
  for (const id of [sourceId, guardId]) {
    const graph = collector.getRelationshipGraph(id);
    expect(wiring(graph.relations)).toEqual(expected);
    expect(graph.relations.filter(relation => relation.kind === "connection")).toEqual([]);
    expect(graph.models.map(model => model.id)).toEqual([sourceId, guardId]);
  }
});

it("omits a rule-input relation for a null binding", () => {
  create();
  const inputs = runtimeInspector.getRelations().flatMap(r => r.kind === "rule-input" ? [r.input] : []);
  expect(inputs).toEqual(["failure", "lock"]);
});

it("drops listener and rule-input relations whose source Model was disposed", () => {
  const { source, sourceId, guardId } = create();
  cleanups.splice(0, 1);
  source.dispose();
  expect(wiring(runtimeInspector.getRelations(guardId))).toEqual([]);
  expect(rulesHook(runtimeInspector.getModel(guardId)).signals.failure)
    .toEqual({ sourceModelId: sourceId, signal: "hit" });
});

it("reports a self-bound rule input and listener", () => {
  const Inbox: Model<undefined, unknown, Events> = () => {
    const noop = Behavon.useCallback(function react() {}, []);
    const hit = Behavon.useSignal(port, "hit", noop);
    const lock = Behavon.useSignal(port, "lock", noop);
    const rules = Behavon.useRules(def, { signals: { failure: hit, lock: null, unused: lock } });
    Behavon.useListen(hit, noop);
    Behavon.useExport(port, "hit");
    Behavon.useExport(port, "lock");
    return rules;
  };
  const inbox = Behavon.createModel(Inbox, undefined);
  cleanups.push(() => inbox.dispose());
  const id = runtimeInspector.getModelId(inbox)!;
  const graph = collect().getRelationshipGraph(id);
  expect(wiring(graph.relations)).toEqual([
    expect.objectContaining({ kind: "rule-input", sourceModelId: id, ownerModelId: id, signal: "hit", input: "failure" }),
    expect.objectContaining({ kind: "rule-input", sourceModelId: id, ownerModelId: id, signal: "lock", input: "unused" }),
    expect.objectContaining({ kind: "listener", sourceModelId: id, listenerModelId: id, signal: "hit", callbackName: "react" }),
  ]);
  expect(graph.models.map(model => model.id)).toEqual([id]);
});

it("applies captureValues false and a mask function to rule Hook values", () => {
  const { source, guardId } = create();
  const cyclic: Record<string, unknown> = { password: "s3cret" };
  cyclic.self = cyclic;
  source.hit(cyclic);

  const omitted = { __behavonInspect__: "Omitted" };
  const hidden = inspectModel(collect({ captureValues: false }), guardId);
  expect(hidden.rules.recent.facts.items).toMatchObject({ itemCount: 1, items: [{ at: 0, value: omitted }] });
  expect(hidden.rules.latest.facts.state).toMatchObject({ state: omitted });
  expect(hidden.signals.failure?.signal).toBe("hit");

  const masked = inspectModel(collect({
    captureValues: { mask: (key, value) => key === "password" ? "***" : value },
  }), guardId);
  expect(masked.rules.recent.facts.items).toMatchObject({ items: [{ value: { password: "***" } }] });
  expect(masked.rules.latest.facts.state).toMatchObject({ state: { last: { password: "***" } } });
  expect(JSON.stringify([hidden, masked])).not.toContain("s3cret");

  const byFunction = inspectModel(collect({ captureValues: () => "replaced" }), guardId);
  expect(byFunction.rules.recent.facts.items).toMatchObject({ items: [{ value: "replaced" }] });
  expect(byFunction.rules.latest.facts.state).toMatchObject({ state: "replaced" });

  const collector = collect();
  const hostile = new Proxy({}, { ownKeys() { throw new Error("trap"); }, get() { throw new Error("trap"); } });
  for (const value of [cyclic, 10n, hostile]) {
    source.hit(value);
    expect(() => JSON.stringify(inspectModel(collector, guardId))).not.toThrow();
  }
});

it("round-trips rule Hook and relation data through an exported session", () => {
  const { source, sourceId, guardId } = create();
  const collector = collect();
  source.hit(7);
  const session = JSON.parse(JSON.stringify(collector.exportSession())) as ExportedInspectionSession;
  const offline = createOfflineInspectionCollector(session);
  expect(rulesHook(offline.getModel(guardId))).toEqual(inspectModel(collector, guardId));
  const live = wiring(collector.getRelationshipGraph().relations);
  expect(live).toHaveLength(3);
  for (const id of [undefined, sourceId, guardId]) {
    expect(wiring(offline.getRelationshipGraph(id).relations)).toEqual(live);
  }
  expect(wiring(offline.getRelationshipGraph(987654).relations)).toEqual([]);
});

it('throws "Changed rules Hook" when a slot switches between useRules and useMemo', async () => {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  for (const rulesFirst of [true, false]) {
    let change!: (step: number) => void;
    function Swapping(input: TypedModelRef<Events>) {
      const [step, setStep] = Behavon.useState(0);
      const events = Behavon.usePort(input);
      Behavon.useEffect(() => { change = setStep; }, [setStep]);
      let result: unknown;
      if ((step === 0) === rulesFirst) {
        // eslint-disable-next-line react-hooks/rules-of-hooks -- the slot switch is what this test checks
        result = Behavon.useRules(def, { signals: { failure: events.hit, lock: null, unused: null } });
      } else {
        // eslint-disable-next-line react-hooks/rules-of-hooks -- the slot switch is what this test checks
        result = Behavon.useMemo(() => 1, []);
      }
      return result;
    }
    Behavon.createModel(Swapping, source);
    expect(await captureScheduledFailure(() => change(1))).toEqual(new Error("Changed rules Hook"));
  }
});

type EventOf<T extends InspectionEvent["type"]> = Extract<InspectionEvent, { type: T }>;
function eventsOf<T extends InspectionEvent["type"]>(collector: ReturnType<typeof collect>, type: T): EventOf<T>[] {
  return collector.getEvents().filter((event): event is EventOf<T> => event.type === type);
}

type SinkPort = { take: Slot<readonly [unknown]> };
const sinkPort = Behavon.createPort<SinkPort>({ take: Behavon.SlotType() });
const Sink: Model<undefined, undefined, SinkPort> = () => {
  const take = Behavon.useCallback(() => {}, []);
  Behavon.useSlot(sinkPort, "take", take);
  return undefined;
};

/** The committed return value of a Model. */
function outputOf<Output>(model: { dispose(): void }): Output {
  let output!: Output;
  const reader = Behavon.createModel(() => {
    const [value] = Behavon.useModel(model as never) as unknown as readonly [Output];
    Behavon.useEffect(() => { output = value; }, [value]);
  }, undefined);
  reader.dispose();
  return output;
}

// One rule for each reason a rule can fail to match, and a decision over the take rule.
const judgeDef = Behavon.createRules({
  signals: { hit: true, lock: true, off: true },
  rules: {
    pair: { facts: { q: Behavon.Fact.take("hit", { count: 2, max: 3 }) }, verdict: ({ facts }) => facts.q.length as number },
    calm: { facts: { none: Behavon.Fact.window("hit", { count: 0 }) }, verdict: () => "calm" },
    unbound: { facts: { q: Behavon.Fact.take("off", { count: 1 }) }, verdict: () => true },
    gated: { facts: {}, when: (_view, arg) => { whenCalls++; return arg === "open"; }, verdict: () => "gated" },
  },
  decisions: {
    fire: { rules: ["pair", "gated"], resolve: (matches) => matches.pair === undefined
      ? { consume: [], result: "wait" }
      : { consume: ["pair"], result: "fired" } },
    either: { rules: ["calm", "gated"], resolve: (matches) => ({ consume: [], result: [matches.calm, matches.gated] }) },
  },
});
let whenCalls = 0;
function Judge(input: TypedModelRef<Events>) {
  const events = Behavon.usePort(input);
  const rules = Behavon.useRules(judgeDef, { signals: { hit: events.hit, lock: events.lock, off: null } });
  return rules;
}
function createJudge() {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  const judge = Behavon.createModel(Judge, source);
  cleanups.push(() => judge.dispose());
  const id = runtimeInspector.getModelId(judge)!;
  const count = () => {
    const fact = rulesHook(runtimeInspector.getModel(id)).rules.pair.facts.q;
    return fact.kind === "fold" ? -1 : fact.itemCount;
  };
  return { source, rules: outputOf<ReturnType<typeof Judge>>(judge), id, count };
}

it("emits rule-facts-loaded after signal-invoked and before slot-delivered, under the Signal operation", () => {
  const { source, sourceId, guardId } = create();
  const second = Behavon.createModel(Guard, source);
  cleanups.push(() => second.dispose());
  const sink = Behavon.createModel(Sink, undefined);
  cleanups.push(() => sink.dispose());
  const wire = Behavon.createModel(() => {
    const from = Behavon.usePort(source);
    const to = Behavon.usePort(sink);
    Behavon.useConnect(from.hit, to.take);
  }, undefined);
  cleanups.push(() => wire.dispose());
  const secondId = runtimeInspector.getModelId(second)!;
  const collector = collect();
  source.hit("a");
  source.hit("b");
  source.hit("c");

  const all = collector.getEvents();
  const calls = eventsOf(collector, "signal-invoked");
  const last = calls[2];
  const types = all.filter((event) => event.sequence >= last.sequence).map((event) => event.type);
  expect(types).toEqual([
    "signal-invoked", "rule-facts-loaded", "rule-facts-loaded",
    "listener-delivered", "listener-returned", "listener-delivered", "listener-returned",
    "slot-delivered", "slot-returned", "signal-returned",
  ]);
  const loads = eventsOf(collector, "rule-facts-loaded");
  expect(loads.map((event) => [event.modelId, event.operationId])).toEqual(
    calls.flatMap((call) => [[guardId, call.operationId], [secondId, call.operationId]]),
  );
  expect(loads[4]).toMatchObject({
    sourceModelId: sourceId,
    signal: "hit",
    inputs: ["failure"],
    facts: [
      { hookIndex: 1, rule: "recent", fact: "items", kind: "take", itemCount: 2, evictedCount: 1 },
      { hookIndex: 1, rule: "latest", fact: "state", kind: "fold" },
    ],
  });
  expect(loads[0].facts[0]).toMatchObject({ itemCount: 1, evictedCount: 0 });
  expect(loads[4]).not.toHaveProperty("args");
});

it("reports one load event when several inputs and Hooks of one Model take the same Signal", () => {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  const owner = Behavon.createModel((input: TypedModelRef<Events>) => {
    const events = Behavon.usePort(input);
    const first = Behavon.useRules(def, { signals: { failure: events.hit, lock: events.hit, unused: null } });
    const second = Behavon.useRules(judgeDef, { signals: { hit: events.hit, lock: null, off: null } });
    return [first, second];
  }, source);
  cleanups.push(() => owner.dispose());
  const collector = collect();
  source.hit(1);
  const loads = eventsOf(collector, "rule-facts-loaded");
  expect(loads).toHaveLength(1);
  expect(loads[0].inputs).toEqual(["failure", "lock", "hit"]);
  // The fold that takes both inputs is listed once.
  expect(loads[0].facts.map((fact) => [fact.hookIndex, fact.rule, fact.fact])).toEqual([
    [1, "recent", "items"], [1, "latest", "state"], [3, "pair", "q"], [3, "calm", "none"],
  ]);
});

it("emits no load event when a fold transition throws", () => {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  const throwing = Behavon.createRules({
    signals: { hit: true },
    rules: { r: {
      facts: {
        q: Behavon.Fact.take("hit", { count: 1 }),
        sum: Behavon.Fact.fold({ initial: () => 5, on: { hit: (): number => { throw new Error("transition"); } } }),
      },
      verdict: () => true,
    } },
  });
  const owner = Behavon.createModel((input: TypedModelRef<Events>) => {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(throwing, { signals: { hit: events.hit } });
    return rules;
  }, source);
  cleanups.push(() => owner.dispose());
  const collector = collect();
  expect(() => source.hit(1)).toThrow("transition");
  expect(eventsOf(collector, "rule-facts-loaded")).toHaveLength(0);
  expect(eventsOf(collector, "signal-thrown")).toHaveLength(1);
  expect(rulesHook(runtimeInspector.getModel(runtimeInspector.getModelId(owner)!)).rules.r.facts).toMatchObject({
    q: { itemCount: 0 }, sum: { state: 5 },
  });
});

it("records ask without consumption and decide with consumed counts", () => {
  const { source, rules, id, count } = createJudge();
  const collector = collect();
  source.hit(1);
  source.hit(2);
  source.hit(3);
  expect(rules.ask("pair", "why")).toEqual({ matched: true, value: 2 });
  expect(count()).toBe(3);
  expect(rules.decide("fire", "now")).toBe("fired");
  expect(count()).toBe(1);
  expect(rules.decide("fire")).toBe("wait");

  expect(eventsOf(collector, "rule-asked")).toMatchObject([
    { modelId: id, hookIndex: 1, rule: "pair", arg: "why", matched: true, value: 2 },
  ]);
  const decided = eventsOf(collector, "rule-decided");
  expect(decided).toMatchObject([
    {
      modelId: id, hookIndex: 1, decision: "fire", arg: "now", result: "fired",
      evaluated: [{ rule: "pair", matched: true }], consumed: [{ rule: "pair", itemCount: 2 }],
    },
    { result: "wait", evaluated: [{ rule: "pair", matched: false, reason: "not-enough-items" }], consumed: [] },
  ]);
  // Without a caller operation each question gets its own.
  expect(new Set([...eventsOf(collector, "rule-asked"), ...decided].map((event) => event.operationId)).size).toBe(3);
});

it("records a question under the operation that asks it", () => {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  const owner = Behavon.createModel((input: TypedModelRef<Events>) => {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(judgeDef, { signals: { hit: events.hit, lock: null, off: null } });
    const question = Behavon.useCallback(() => { rules.ask("pair"); }, [rules]);
    Behavon.useListen(events.hit, question);
  }, source);
  cleanups.push(() => owner.dispose());
  const collector = collect();
  source.hit(1);
  expect(eventsOf(collector, "rule-asked")[0].operationId).toBe(eventsOf(collector, "listener-delivered")[0].operationId);
});

it("records why a rule did not match", () => {
  const { source, rules } = createJudge();
  const collector = collect();
  source.hit(1);
  for (const rule of ["unbound", "pair", "calm", "gated"] as const) expect(rules.ask(rule)).toEqual({ matched: false });
  const asked = eventsOf(collector, "rule-asked");
  expect(asked.map((event) => event.matched ? undefined : event.reason)).toEqual([
    "input-null", "not-enough-items", "window-condition", "when-false",
  ]);
  expect(asked[0]).not.toHaveProperty("value");
});

it("evaluates only the rules a decision reads", () => {
  const { rules } = createJudge();
  const run = () => {
    whenCalls = 0;
    rules.decide("fire");
    rules.decide("either");
    return whenCalls;
  };
  expect(run()).toBe(1);
  const collector = collect();
  expect(run()).toBe(1);
  expect(eventsOf(collector, "rule-decided").map((event) => event.evaluated)).toEqual([
    [{ rule: "pair", matched: false, reason: "not-enough-items" }],
    [{ rule: "calm", matched: true }, { rule: "gated", matched: false, reason: "when-false" }],
  ]);
});

it("emits rule-bindings-changed only on commit and only on change", async () => {
  const left = Behavon.createModel(Source, undefined);
  const right = Behavon.createModel(Source, undefined);
  const clocks = [{ now: () => 1 }, { now: () => 2 }, { now: () => 3 }];
  let change!: (next: { step: number; clock: number }) => void;
  function Switching() {
    const [{ step, clock: index }, set] = Behavon.useState({ step: 0, clock: 0 });
    const a = Behavon.usePort(left);
    const b = Behavon.usePort(right);
    const rules = Behavon.useRules(def, {
      signals: { failure: step === 2 ? b.hit : step === 1 ? b.lock : a.hit, lock: a.lock, unused: null },
    }, { clock: clocks[index] });
    if (step === 1) set({ step: 0, clock: 0 });
    Behavon.useEffect(() => { change = set; }, [set]);
    return rules;
  }
  const collector = collect();
  const owner = Behavon.createModel(Switching, undefined);
  cleanups.push(() => left.dispose(), () => right.dispose(), () => owner.dispose());
  const id = runtimeInspector.getModelId(owner)!;
  const leftId = runtimeInspector.getModelId(left)!;
  const rightId = runtimeInspector.getModelId(right)!;
  const changes = () => eventsOf(collector, "rule-bindings-changed");
  const apply = async (step: number, clockIndex: number) => {
    change({ step, clock: clockIndex });
    await Promise.resolve();
  };
  const lastCommit = () => eventsOf(collector, "model-committed").filter((event) => event.modelId === id).at(-1)!;
  expect(changes()).toEqual([]);
  await apply(1, 0); // discarded attempt
  await apply(0, 0); // same bindings
  expect(eventsOf(collector, "model-committed").filter((event) => event.modelId === id).length).toBeGreaterThan(1);
  await apply(0, 1); // another clock with nothing stored
  expect(changes()).toEqual([]);

  await apply(2, 1);
  expect(changes()).toHaveLength(1);
  expect(changes()[0]).toMatchObject({
    modelId: id,
    hookIndex: 3,
    operationId: lastCommit().operationId,
    clockChanged: false,
    bindings: {
      failure: { previous: { sourceModelId: leftId, signal: "hit" }, next: { sourceModelId: rightId, signal: "hit" } },
      lock: { previous: { sourceModelId: leftId, signal: "lock" }, next: { sourceModelId: leftId, signal: "lock" } },
      unused: { previous: null, next: null },
    },
    resetFacts: [{ rule: "recent", fact: "items" }, { rule: "latest", fact: "state" }],
  });
  expect(changes()[0].sequence).toBeGreaterThan(lastCommit().sequence);

  right.hit("x");
  await apply(2, 2); // only the clock changes, and the stored item is dropped
  expect(changes()).toHaveLength(2);
  expect(changes()[1]).toMatchObject({
    operationId: lastCommit().operationId,
    clockChanged: true,
    resetFacts: [{ rule: "recent", fact: "items" }],
  });
});

it("emits listener delivery events and shows them in getSignalHistory", async () => {
  const source = Behavon.createModel(Source, undefined);
  const sink = Behavon.createModel(Sink, undefined);
  let resolve!: () => void;
  const listenerModel = Behavon.createModel(() => {
    const events = Behavon.usePort(source);
    const to = Behavon.usePort(sink);
    const hitListener = Behavon.useCallback(function onHit() {
      events.lock("nested");
      return new Promise<void>((done) => { resolve = done; });
    }, [events]);
    const lockListener = Behavon.useCallback(function onLock(value: unknown) {
      if (value === "boom") throw new Error("listener failed");
    }, []);
    Behavon.useListen(events.hit, hitListener);
    Behavon.useListen(events.lock, lockListener);
    Behavon.useConnect(events.hit, to.take);
  }, undefined);
  cleanups.push(() => source.dispose(), () => sink.dispose(), () => listenerModel.dispose());
  const sourceId = runtimeInspector.getModelId(source)!;
  const id = runtimeInspector.getModelId(listenerModel)!;
  const collector = collect();
  collector.startLongTermStats({ lightweightCapture: false });
  source.hit(7);
  // An unsettled Promise does not keep the delivery open.
  const returned = eventsOf(collector, "listener-returned").at(-1)!;
  expect(returned).toMatchObject({ modelId: id, callbackName: "onHit" });
  expect(returned.durationMs).toBeGreaterThanOrEqual(0);
  resolve();
  const call = eventsOf(collector, "signal-invoked")[0];
  const delivered = eventsOf(collector, "listener-delivered")[0];
  expect(delivered).toMatchObject({
    modelId: id, callbackName: "onHit", sourceModelId: sourceId, signal: "hit", args: [7],
    parentOperationId: call.operationId,
    causes: [{ kind: "signal-delivery", operationId: call.operationId, signal: "hit" }],
  });
  expect(delivered.operationId).not.toBe(call.operationId);

  const [history] = collector.getSignalHistory();
  expect(history.deliveries).toMatchObject([
    { kind: "listener", callbackName: "onHit", modelId: id, status: "completed", args: [7], nestedSignals: [
      { signal: "lock", deliveries: [{ kind: "listener", callbackName: "onLock", status: "completed" }] },
    ] },
    { kind: "slot", slot: "take", status: "completed" },
  ]);

  expect(() => source.lock("boom")).toThrow("listener failed");
  expect(eventsOf(collector, "listener-thrown")).toHaveLength(1);
  expect(eventsOf(collector, "listener-thrown")[0]).toMatchObject({ modelId: id, callbackName: "onLock" });
  expect(collector.getSignalHistory().at(-1)!.deliveries).toMatchObject([{ kind: "listener", status: "thrown" }]);
  expect(collector.getFailureContext({ limit: 5 }).contexts.map((context) => context.failure.kind)).toContain("listener-thrown");
  const profile = collector.getPerformanceProfile();
  expect(profile.signals.find((entry) => entry.signal === "hit")?.averageFanOut).toBe(2);
  expect(profile.slots.map((entry) => [entry.slot, entry.deliveries])).toEqual([["take", 1]]);
  const longTerm = collector.getLongTermStats();
  expect(longTerm.signals.find((entry) => entry.signal === "hit")?.deliveries).toBe(2);
  expect(longTerm.slots.map((entry) => [entry.slot, entry.deliveries])).toEqual([["take", 1]]);
});

it("applies captureValues false and a mask function to rule and listener events", () => {
  const source = Behavon.createModel(Source, undefined);
  cleanups.push(() => source.dispose());
  const echo = Behavon.createRules({
    signals: { hit: true },
    rules: { echo: { facts: {}, verdict: (_view, arg) => arg as unknown } },
    decisions: { act: { rules: ["echo"], resolve: (matches, arg) => ({ consume: [], result: [matches.echo, arg] as unknown }) } },
  });
  let fail = false;
  const Echo = (input: TypedModelRef<Events>) => {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(echo, { signals: { hit: events.hit } });
    const react = Behavon.useCallback((value: unknown) => {
      if (fail) throw value;
      return value;
    }, []);
    Behavon.useListen(events.hit, react);
    return rules;
  };
  const owner = Behavon.createModel(Echo, source);
  cleanups.push(() => owner.dispose());
  const rules = outputOf<ReturnType<typeof Echo>>(owner);
  const cyclic: Record<string, unknown> = { password: "s3cret" };
  cyclic.self = cyclic;
  const hostile = new Proxy({}, {
    ownKeys() { throw new Error("trap"); },
    // The runtime itself reads `then` to refuse asynchronous results.
    get(_target, key) { if (key === "then") return undefined; throw new Error("trap"); },
  });
  const run = (value: unknown) => {
    fail = false;
    source.hit(cyclic);
    rules.ask("echo", value);
    rules.decide("act", value);
    fail = true;
    try { source.hit(value); } catch { /* the listener throws the value */ }
  };
  const read = (collector: ReturnType<typeof collect>) =>
    collector.getEvents().filter((event) => event.type.startsWith("rule-") || event.type.startsWith("listener-"));

  const omitted = { __behavonInspect__: "Omitted" };
  const hidden = collect({ captureValues: false });
  run(cyclic);
  expect(eventsOf(hidden, "rule-asked")[0]).toMatchObject({ arg: omitted, value: omitted });
  expect(eventsOf(hidden, "rule-decided")[0]).toMatchObject({ arg: omitted, result: omitted });
  expect(eventsOf(hidden, "listener-delivered")[0].args).toEqual([omitted]);
  expect(eventsOf(hidden, "listener-thrown")[0].error).toEqual(omitted);
  hidden.disconnect();

  const masked = collect({ captureValues: { mask: (key, value) => key === "password" ? "***" : value } });
  run(cyclic);
  expect(eventsOf(masked, "rule-asked")[0]).toMatchObject({ arg: { password: "***" }, value: { password: "***" } });
  expect(JSON.stringify([read(hidden), read(masked)])).not.toContain("s3cret");
  masked.disconnect();

  const plain = collect();
  for (const value of [cyclic, 10n, hostile]) run(value);
  expect(read(plain).length).toBeGreaterThan(9);
  expect(() => JSON.stringify(plain.getEvents())).not.toThrow();
});

it("keeps rule behavior when a collector filter throws or calls back", () => {
  const { source, rules, count } = createJudge();
  let reentered = 0;
  const failures: unknown[] = [];
  collect({ filter: (event) => {
    if (event.type.startsWith("rule-") && reentered < 3) {
      reentered++;
      // The events come after the guarded section, so a call back into the rules is allowed.
      try { rules.ask("calm"); } catch (error) { failures.push(error); }
    }
    throw new Error("filter");
  } });
  source.hit(1);
  source.hit(2);
  expect(rules.ask("pair")).toEqual({ matched: true, value: 2 });
  expect(rules.decide("fire")).toBe("fired");
  expect(count()).toBe(0);
  expect(reentered).toBe(3);
  expect(failures).toEqual([]);
});

it("does not build event objects without subscribers", () => {
  const { source } = create();
  const { rules } = createJudge();
  const freeze = vi.spyOn(Object, "freeze");
  try {
    source.lock("x");
    rules.ask("gated");
    rules.decide("either");
    // `lock` fills a fold and no queue, so the runtime itself freezes nothing here.
    expect(freeze).not.toHaveBeenCalled();
  } finally {
    freeze.mockRestore();
  }
});

it("round-trips rule events through an exported session and labels their operations", () => {
  const { source, rules } = createJudge();
  const collector = collect();
  source.hit(1);
  rules.ask("pair", { a: 1 });
  rules.decide("fire");
  const session = JSON.parse(JSON.stringify(collector.exportSession())) as ExportedInspectionSession;
  const offline = createOfflineInspectionCollector(session);
  const types = ["rule-facts-loaded", "rule-asked", "rule-decided"] as const;
  for (const type of types) {
    expect(eventsOf(offline, type)).toHaveLength(1);
    expect(eventsOf(offline, type)).toEqual(JSON.parse(JSON.stringify(eventsOf(collector, type))));
  }
  for (const reader of [collector, offline]) {
    for (const event of reader.getEvents()) expect(reader.getCausalityNode(event.operationId)?.label).toEqual(expect.any(String));
    expect(reader.getCausalityNode(eventsOf(reader, "rule-asked")[0].operationId)?.label).toContain("pair");
    expect(reader.getCausalityNode(eventsOf(reader, "rule-decided")[0].operationId)?.label).toContain("fire");
  }
});

it("reads a session without rule data", () => {
  const { source, guardId } = create();
  const collector = collect();
  source.hit(1);
  const session = JSON.parse(JSON.stringify(collector.exportSession())) as Record<string, any>;
  const added = /^(rule|listener)-/;
  session.events = session.events.filter((event: { type: string }) => !added.test(event.type));
  for (const detail of Object.values(session.modelInspections ?? {}) as { hooks: { index: number; kind: string }[] }[]) {
    detail.hooks = detail.hooks.map((hook) => hook.kind === "rules" ? { index: hook.index, kind: "memo" } : hook);
  }
  const offline = createOfflineInspectionCollector(session as unknown as ExportedInspectionSession);
  expect(offline.getSignalHistory()).toMatchObject([{ signal: "hit", deliveries: [] }]);
  expect(offline.getModel(guardId)?.hooks[1].kind).toBe("memo");
  expect(() => {
    offline.getRelationshipGraph(guardId);
    offline.getPerformanceProfile();
    offline.getFailureContext();
    for (const event of offline.getEvents()) offline.getCausalityNode(event.operationId);
  }).not.toThrow();
});
