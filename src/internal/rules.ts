import type { Signal, SnapshotId } from "../index.js";
import type {
  RuleBindingsChangedEvent,
  RuleEvaluationInspection,
  RuleFactInspection,
  RuleFactLoadInspection,
  RuleFactReference,
  RuleMismatchReason,
  RuleSignalBindingInspection,
} from "../inspector.js";
import {
  allocateOperationId,
  attachContextCauses,
  currentOperationId,
  emitInspectionEvent,
  hasInspectionSubscribers,
  mapRecord,
  registerRulesReader,
} from "./runtime-inspection.js";

type QueueFact = {
  kind: "take" | "window";
  signal: string;
  count: number;
  max: number;
  within: number;
};
type Fold = {
  kind: "fold";
  initial: (params: Record<string, any>) => any;
  on: Record<string, (state: any, ...args: any[]) => any>;
};
type Descriptor = QueueFact | Fold;
type Options = { count: number; within?: number; max?: number };
function queue(kind: QueueFact["kind"], signal: string, options: Options): QueueFact {
  const { count, max = Math.max(count, 1), within = Infinity } = options;
  if (options.within !== undefined && !Number.isFinite(within)) throw new RangeError("Invalid Fact duration");
  if (!Number.isSafeInteger(count) || count < (kind === "take" ? 1 : 0)
    || !Number.isSafeInteger(max) || max < Math.max(count, 1) || !(within > 0)) {
    throw new RangeError("Invalid Fact bounds");
  }
  return Object.freeze({ kind, signal, count, max, within });
}
type AsyncKeys<T> = {
  [K in keyof T]-?: T[K] extends (...args: any[]) => infer R
    ? 0 extends (1 & R) ? never : R extends PromiseLike<unknown> ? K : never
    : never;
}[keyof T];
type SyncOnly<K> = [K] extends [never] ? [] : [invalidAsyncCallback: never];

export const Fact = Object.freeze({
  take: (signal: string, options: Options) => queue("take", signal, options),
  window: (signal: string, options: Options) => queue("window", signal, options),
  fold: <T extends Omit<Fold, "kind">>(spec: T, ..._sync: SyncOnly<AsyncKeys<T> | AsyncKeys<T["on"]>>): Fold =>
    Object.freeze({ ...spec, kind: "fold" as const, on: Object.freeze({ ...spec.on }) }),
});
type View = {
  facts: Record<string, any>;
  snapshots: Record<string, any>;
  params: Record<string, any>;
  now: number;
};
export interface RuleSpec {
  name?: string;
  signals: Record<string, unknown>;
  snapshots?: Record<string, unknown>;
  params?: Record<string, unknown>;
  rules: Record<string, {
    facts: Record<string, Descriptor>;
    when?: (view: View, arg: any) => boolean;
    verdict: (view: View, arg: any) => any;
  }>;
  decisions?: Record<string, {
    rules: readonly string[];
    resolve: (matches: Record<string, any>, arg: any) => { consume: readonly string[]; result: any };
  }>;
}
type InvalidDecision<S extends RuleSpec> = string extends keyof S["rules"] ? never : {
  [K in keyof NonNullable<S["decisions"]>]: Exclude<NonNullable<S["decisions"]>[K]["rules"][number], keyof S["rules"]>
}[keyof NonNullable<S["decisions"]>];
export type RuleChecks<S extends RuleSpec> = SyncOnly<InvalidDecision<S> | {
  [K in keyof S["rules"]]: AsyncKeys<S["rules"][K]>
}[keyof S["rules"]]>;

export interface Bindings {
  signals: Record<string, Signal<any> | null>;
  snapshots?: Record<string, SnapshotId<unknown>>;
  params?: Record<string, any>;
}
export type Match<T> = { matched: false } | { matched: true; value: T };
export type Controller<S extends RuleSpec> = {
  ask<K extends keyof S["rules"] & string>(rule: K, arg?: unknown): Match<ReturnType<S["rules"][K]["verdict"]>>;
  decide<K extends keyof NonNullable<S["decisions"]> & string>(decision: K, arg?: unknown):
    ReturnType<NonNullable<S["decisions"]>[K]["resolve"]>["result"];
};

const inputs = (fact: Descriptor) => fact.kind === "fold" ? Object.keys(fact.on) : [fact.signal];
export function validateRules(spec: RuleSpec): void {
  for (const rule of Object.values(spec.rules)) {
    for (const fact of Object.values(rule.facts)) {
      for (const name of inputs(fact)) {
        if (!Object.hasOwn(spec.signals, name)) throw new Error("Undeclared Signal " + name);
      }
    }
  }
  for (const decision of Object.values(spec.decisions ?? {})) {
    for (const name of decision.rules) {
      if (!Object.hasOwn(spec.rules, name)) throw new Error("Unknown rule " + name);
    }
  }
}

type Token = { at: number; payload: unknown; args: readonly unknown[] };
type Memory = { descriptor: Descriptor; tokens: Token[]; state: unknown };
type Store = Map<string, Map<string, Memory>>;
type Pending = { memory: Memory; value: unknown };
type Stage = (args: unknown[], pending: Pending[], dispatch: number) => void;
let dispatchId = 0;
const subscribers = new WeakMap<object, Map<string, Set<Stage>>>();
let busy = false;
export function requireOutsideRules(): void {
  if (busy) throw new Error("Commands and reentry are forbidden during rule evaluation");
}
function guarded<T>(fn: () => T): T {
  requireOutsideRules();
  busy = true;
  try { return fn(); } finally { busy = false; }
}
function sync<T>(value: T): T {
  if (value != null && typeof (value as { then?: unknown }).then === "function") {
    void Promise.resolve(value).catch(() => {});
    throw new TypeError("Rules must be synchronous");
  }
  return value;
}
function prune(memory: Memory, now: number): void {
  const fact = memory.descriptor;
  if (fact.kind === "fold") return;
  let expired = 0;
  while (expired < memory.tokens.length && now - memory.tokens[expired].at >= fact.within) expired++;
  if (expired) memory.tokens.splice(0, expired);
}
/** Inspector only: the Model and Hook position that own a rules instance. */
type RulesOwner = { readonly modelId: number; readonly hookIndex: number };
type FactLoad = { memory: Memory; input: string; itemCount: number; evictedCount: number };
// Inspector only: names for what stageSignal handles anonymously.
const memoryNames = new WeakMap<Memory, RuleFactReference & { owner: RulesOwner }>();
const stageInputs = new WeakMap<Stage, string>();

/** `loads` receives one entry per filled Fact. Only the Inspector passes it. */
export function stageSignal(source: object, signal: string, args: unknown[], loads?: FactLoad[]): void {
  const stages = subscribers.get(source)?.get(signal);
  if (!stages?.size) return;
  guarded(() => {
    const pending: Pending[] = [];
    const dispatch = ++dispatchId;
    for (const stage of stages) {
      stage(args, pending, dispatch);
      if (__BEHAVON_INSPECTOR__ && loads) {
        const input = stageInputs.get(stage)!;
        while (loads.length < pending.length) {
          loads.push({ memory: pending[loads.length].memory, input, itemCount: 0, evictedCount: 0 });
        }
      }
    }
    for (let i = 0; i < pending.length; i++) {
      const { memory, value } = pending[i];
      const fact = memory.descriptor;
      if (fact.kind === "fold") memory.state = value;
      else {
        const token = value as Token;
        prune(memory, token.at);
        if (memory.tokens.length >= fact.max) {
          memory.tokens.shift();
          if (__BEHAVON_INSPECTOR__ && loads) loads[i].evictedCount = 1;
        }
        memory.tokens.push(token);
        if (__BEHAVON_INSPECTOR__ && loads) loads[i].itemCount = memory.tokens.length;
      }
    }
  });
}

/** stageSignal for an observed Signal call. The events go out after the guarded section. */
export function stageObservedSignal(
  source: { readonly id: number },
  signal: string,
  args: unknown[],
  operationId: number,
  parentOperationId: number | undefined,
): void {
  if (!__BEHAVON_INSPECTOR__) return;
  const loads: FactLoad[] = [];
  stageSignal(source, signal, args, loads);
  const byModel = new Map<number, { inputs: Set<string>; facts: Map<Memory, RuleFactLoadInspection> }>();
  for (const { memory, input, itemCount, evictedCount } of loads) {
    const { owner, rule, fact } = memoryNames.get(memory)!;
    let group = byModel.get(owner.modelId);
    if (!group) byModel.set(owner.modelId, group = { inputs: new Set(), facts: new Map() });
    group.inputs.add(input);
    const { kind } = memory.descriptor;
    const names = { hookIndex: owner.hookIndex, rule, fact };
    // A fold with two inputs on this Signal comes twice and stays one entry.
    group.facts.set(memory, Object.freeze(kind === "fold" ? { ...names, kind } : { ...names, kind, itemCount, evictedCount }));
  }
  for (const [modelId, { inputs: names, facts }] of byModel) {
    emitInspectionEvent({
      type: "rule-facts-loaded",
      modelId,
      sourceModelId: source.id,
      signal,
      inputs: Object.freeze([...names]),
      facts: Object.freeze([...facts.values()]),
      operationId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: [],
    });
  }
}

type Source = { model: { readonly id: number }; name: string };
type EvaluationTrace = {
  readonly evaluated: RuleEvaluationInspection[];
  readonly consumed: { readonly rule: string; readonly itemCount: number }[];
};
function traceMiss(trace: EvaluationTrace, rule: string, reason: RuleMismatchReason): void {
  trace.evaluated.push(Object.freeze({ rule, matched: false, reason }));
}
export type RuleBindingsChange = Pick<RuleBindingsChangedEvent, "hookIndex" | "bindings" | "clockChanged" | "resetFacts">;
export function ruleInstance(
  spec: RuleSpec,
  read: (id: SnapshotId<unknown>) => unknown,
  check: () => void,
  // Present only in builds with the Inspector.
  owner?: RulesOwner,
) {
  let store: Store = new Map();
  let bindings: Bindings | undefined;
  let clock: { now(): number } = performance;
  let last = -Infinity;
  let lastDispatch = 0;
  // Inspector only: where each non-null input is bound since the last commit.
  let boundSources: ReadonlyMap<string, Source> | undefined;
  const time = () => {
    const now = clock.now();
    if (!Number.isFinite(now) || now < last) throw new RangeError("Invalid rule clock");
    return last = now;
  };
  // Token times belong to the clock that stamped them, so a different clock starts with empty queues.
  function adoptClock(next: { now(): number }) {
    if (next === clock) return;
    clock = next;
    last = -Infinity;
    lastDispatch = 0;
    for (const memories of store.values()) for (const memory of memories.values()) memory.tokens.length = 0;
  }
  const detach: Array<() => void> = [];
  function clear() {
    for (const remove of detach) remove();
    detach.length = 0;
    bindings = undefined;
    if (__BEHAVON_INSPECTOR__) boundSources = undefined;
    store.clear();
  }
  const bindingOf = (source: Source | undefined): RuleSignalBindingInspection | null =>
    source ? Object.freeze({ sourceModelId: source.model.id, signal: source.name }) : null;
  // Inspector only. Called before the commit replaces anything. The first commit changes nothing.
  function describeChange(
    sources: ReadonlyMap<string, Source> | undefined,
    candidate: Store,
    nextClock: { now(): number },
  ): RuleBindingsChange | undefined {
    if (!owner || !bindings) return undefined;
    const clockChanged = nextClock !== clock;
    if (sources === boundSources && !clockChanged) return undefined;
    const resetFacts: RuleFactReference[] = [];
    for (const [rule, memories] of store) for (const [fact, memory] of memories) {
      if (candidate.get(rule)?.get(fact) !== memory || (clockChanged && memory.tokens.length > 0)) {
        resetFacts.push(Object.freeze({ rule, fact }));
      }
    }
    if (sources === boundSources && resetFacts.length === 0) return undefined;
    return {
      hookIndex: owner.hookIndex,
      bindings: mapRecord(spec.signals, (_, input) => Object.freeze({
        previous: bindingOf(boundSources?.get(input)),
        next: bindingOf(sources?.get(input)),
      })),
      clockChanged,
      resetFacts: Object.freeze(resetFacts),
    };
  }
  // The result commits the bindings. With `observe` it returns what the commit changed.
  function prepare(next: Bindings, resolve: (signal: Signal<any>) => Source, nextClock = performance as { now(): number }) {
    for (const key of Object.keys(spec.snapshots ?? {})) {
      if (!next.snapshots || !Object.hasOwn(next.snapshots, key)) throw new Error("Missing Snapshot " + key);
    }
    for (const key of Object.keys(spec.params ?? {})) {
      if (!next.params || !Object.hasOwn(next.params, key)) throw new Error("Missing parameter " + key);
    }
    const names = Object.keys(spec.signals);
    if (bindings && names.every(key => next.signals[key] === bindings!.signals[key])) {
      return (observe?: boolean) => {
        const change = __BEHAVON_INSPECTOR__ && observe ? describeChange(boundSources, store, nextClock) : undefined;
        bindings = next;
        adoptClock(nextClock);
        return change;
      };
    }
    const sources = new Map<string, Source & { memories: Memory[] }>();
    for (const key of names) {
      const signal = next.signals[key];
      if (signal === undefined) throw new Error("Missing Signal " + key);
      if (signal !== null) sources.set(key, { ...resolve(signal), memories: [] });
    }
    // Reuse the existing memories for unaffected inputs, including their token queues.
    const candidate: Store = new Map();
    for (const [name, rule] of Object.entries(spec.rules)) {
      const memories = new Map<string, Memory>();
      candidate.set(name, memories);
      for (const [key, descriptor] of Object.entries(rule.facts)) {
        const existing = store.get(name)?.get(key);
        if (existing && inputs(descriptor).every(input => bindings?.signals[input] === next.signals[input])) {
          memories.set(key, existing);
        } else {
          const state = descriptor.kind === "fold" && inputs(descriptor).every(input => sources.has(input))
            ? guarded(() => sync(descriptor.initial(next.params ?? {}))) : undefined;
          const memory: Memory = { descriptor, tokens: [], state };
          memories.set(key, memory);
          if (__BEHAVON_INSPECTOR__ && owner) memoryNames.set(memory, { owner, rule: name, fact: key });
        }
        const keys = inputs(descriptor);
        if (keys.every(input => sources.has(input))) {
          for (const input of keys) sources.get(input)!.memories.push(memories.get(key)!);
        }
      }
    }
    return (observe?: boolean) => {
      const change = __BEHAVON_INSPECTOR__ && observe ? describeChange(sources, candidate, nextClock) : undefined;
      clear();
      bindings = next;
      if (__BEHAVON_INSPECTOR__) boundSources = sources;
      store = candidate;
      adoptClock(nextClock);
      // A fold value computed in dispatch `by`, before that dispatch commits.
      const staged = new Map<Memory, { value: unknown; by: number }>();
      for (const [input, source] of sources) {
        // Each registered input receives only the memories using that Signal.
        let map = subscribers.get(source.model);
        if (!map) subscribers.set(source.model, map = new Map());
        let set = map.get(source.name);
        if (!set) map.set(source.name, set = new Set());
        // One Signal bound to two inputs of a fold reaches that fold twice in a dispatch.
        const chained = [...sources].some(([other, peer]) => other !== input
          && peer.model === source.model && peer.name === source.name
          && peer.memories.some(memory => source.memories.includes(memory)));
        const cells = !chained ? [] : source.memories.map(memory => {
          let cell = staged.get(memory);
          if (!cell) staged.set(memory, cell = { value: undefined, by: 0 });
          return cell;
        });
        const stage: Stage = chained ? (args, pending, dispatch) => {
          const at = lastDispatch === dispatch ? last : time();
          lastDispatch = dispatch;
          for (let i = 0; i < cells.length; i++) {
            const memory = source.memories[i];
            const fact = memory.descriptor;
            if (fact.kind === "fold") {
              // The later transition continues from the earlier one, in the order of spec.signals.
              const cell = cells[i];
              const value = sync(fact.on[input](cell.by === dispatch ? cell.value : memory.state, ...args));
              cell.value = value;
              cell.by = dispatch;
              pending.push({ memory, value });
            } else {
              pending.push({ memory, value: Object.freeze({ at, payload: args[0], args: Object.freeze(args) }) });
            }
          }
        } : (args, pending, dispatch) => {
          const at = lastDispatch === dispatch ? last : time();
          lastDispatch = dispatch;
          for (const memory of source.memories) {
            const fact = memory.descriptor;
            if (fact.kind === "fold") {
              pending.push({ memory, value: sync(fact.on[input](memory.state, ...args)) });
            } else {
              pending.push({ memory, value: Object.freeze({ at, payload: args[0], args: Object.freeze(args) }) });
            }
          }
        };
        if (__BEHAVON_INSPECTOR__) stageInputs.set(stage, input);
        set.add(stage);
        detach.push(() => set.delete(stage));
      }
      return change;
    };
  }
  function evaluate(name: string, arg: unknown, decide: boolean, trace?: EvaluationTrace) {
    check();
    const active = bindings;
    if (!active) throw new Error("Rules have no committed owner");
    return guarded(() => {
      const now = time();
      const matched = new Map<string, { value: unknown; consume: Memory[] } | null>();
      const lookup = (key: string) => {
        if (matched.has(key)) return matched.get(key);
        const memories = store.get(key);
        if (!memories) throw new Error("Unknown rule " + key);
        matched.set(key, null);
        const facts = Object.create(null);
        const consume: Memory[] = [];
        for (const [id, memory] of memories) {
          const fact = memory.descriptor;
          if (inputs(fact).some(input => active.signals[input] === null)) {
            if (__BEHAVON_INSPECTOR__ && trace) traceMiss(trace, key, "input-null");
            return null;
          }
          if (fact.kind === "fold") facts[id] = memory.state;
          else {
            const selected: Token[] = [];
            for (const token of memory.tokens) {
              if (now - token.at < fact.within) selected.push(token);
              if (selected.length >= Math.max(1, fact.count)) break;
            }
            if (fact.count === 0 ? selected.length > 0 : selected.length < fact.count) {
              if (__BEHAVON_INSPECTOR__ && trace) {
                traceMiss(trace, key, fact.kind === "take" ? "not-enough-items" : "window-condition");
              }
              return null;
            }
            facts[id] = selected;
            if (fact.kind === "take") consume.push(memory);
          }
        }
        const snapshots = Object.create(null);
        for (const [id, token] of Object.entries(active.snapshots ?? {})) snapshots[id] = read(token);
        const view = { facts, snapshots, params: active.params ?? {}, now };
        const rule = spec.rules[key];
        if (rule.when && !sync(rule.when(view, arg))) {
          if (__BEHAVON_INSPECTOR__ && trace) traceMiss(trace, key, "when-false");
          return null;
        }
        const hit = { value: sync(rule.verdict(view, arg)), consume };
        matched.set(key, hit);
        if (__BEHAVON_INSPECTOR__ && trace) trace.evaluated.push(Object.freeze({ rule: key, matched: true }));
        return hit;
      };
      if (!decide) {
        const hit = lookup(name);
        return hit ? { matched: true, value: hit.value } : { matched: false };
      }
      if (!spec.decisions || !Object.hasOwn(spec.decisions, name)) throw new Error("Unknown decision " + name);
      const decision = spec.decisions[name];
      const matches = Object.create(null);
      let open = true;
      for (const key of decision.rules) Object.defineProperty(matches, key, {
        enumerable: true,
        get() {
          if (!open) throw new Error("Expired decision");
          return lookup(key)?.value;
        },
      });
      try {
        const outcome = sync(decision.resolve(matches, arg));
        const result = sync(outcome.result);
        const chosen = new Set<string>();
        for (const key of outcome.consume) {
          if (!Object.hasOwn(matches, key) || chosen.has(key) || !lookup(key)) throw new Error("Invalid rule consumption");
          chosen.add(key);
        }
        for (const key of chosen) {
          let itemCount = 0;
          for (const memory of matched.get(key)!.consume) {
            prune(memory, now);
            const fact = memory.descriptor;
            if (fact.kind === "take") itemCount += memory.tokens.splice(0, fact.count).length;
          }
          if (__BEHAVON_INSPECTOR__ && trace) trace.consumed.push(Object.freeze({ rule: key, itemCount }));
        }
        return result;
      } finally { open = false; }
    });
  }
  // Inspector only. The event goes out after the guarded section, under the caller's operation if there is one.
  function evaluateObserved(name: string, arg: unknown, decide: boolean, { modelId, hookIndex }: RulesOwner) {
    const trace: EvaluationTrace = { evaluated: [], consumed: [] };
    const result = evaluate(name, arg, decide, trace);
    const caller = currentOperationId();
    const base = {
      modelId,
      hookIndex,
      arg,
      operationId: caller ?? allocateOperationId(),
      causes: caller === undefined ? attachContextCauses() : [],
    };
    if (decide) {
      emitInspectionEvent({
        ...base,
        type: "rule-decided",
        decision: name,
        result,
        evaluated: Object.freeze(trace.evaluated),
        consumed: Object.freeze(trace.consumed),
      });
    } else {
      const [outcome] = trace.evaluated;
      emitInspectionEvent(outcome.matched
        ? { ...base, type: "rule-asked", rule: name, matched: true, value: (result as { value: unknown }).value }
        : { ...base, type: "rule-asked", rule: name, matched: false, reason: outcome.reason });
    }
    return result;
  }
  const run = (name: string, arg: unknown, decide: boolean) =>
    __BEHAVON_INSPECTOR__ && owner && hasInspectionSubscribers()
      ? evaluateObserved(name, arg, decide, owner)
      : evaluate(name, arg, decide);
  const instance = {
    spec, prepare, clear,
    controller: Object.freeze({
      ask: (name: string, arg?: unknown) => run(name, arg, false),
      decide: (name: string, arg?: unknown) => run(name, arg, true),
    }),
  };
  if (__BEHAVON_INSPECTOR__) {
    const readFact = (fact: Descriptor, memory: Memory | undefined): RuleFactInspection => {
      if (fact.kind === "fold") {
        return Object.freeze({ kind: "fold", inputs: Object.freeze(inputs(fact)), state: memory?.state });
      }
      const tokens = memory?.tokens ?? [];
      return Object.freeze({
        kind: fact.kind,
        input: fact.signal,
        count: fact.count,
        max: fact.max,
        within: fact.within === Infinity ? null : fact.within,
        itemCount: tokens.length,
        items: Object.freeze(tokens.slice(0, 100).map(token => Object.freeze({ at: token.at, value: token.payload }))),
      });
    };
    const signals = () => mapRecord(spec.signals, (_, input) => bindingOf(boundSources?.get(input)));
    registerRulesReader(instance, {
      signals,
      detail: () => ({
        signals: signals(),
        rules: mapRecord(spec.rules, (rule, name) => Object.freeze({
          facts: mapRecord(rule.facts, (fact, key) => readFact(fact, store.get(name)?.get(key))),
        })),
        decisions: mapRecord(spec.decisions ?? {}, decision => Object.freeze([...decision.rules])),
        clock: Object.freeze({ custom: clock !== performance, last: last === -Infinity ? null : last }),
      }),
    });
  }
  return instance;
}
