import type {
  MachineController,
  MachineDefinition,
  MachineMeta,
  MachineModules,
  MachineOptions,
  MachineStrategy,
  RewriteResult,
  RuleTerm,
  StepResult,
  Term,
} from "../../index.js";
import { executeMeta } from "./reflection.js";
import { parseRule, type ParsedRule } from "./rules.js";
import { assertTerm } from "./terms.js";
import { createTraceRecorder } from "./trace.js";
import { applyCandidate, candidates, selectCandidate, type Candidate } from "./transition.js";

export interface MachineRuntime {
  readonly controller: MachineController;
  /** The meta state last published to observers. */
  getPublished(): MachineMeta;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function assertStrategy(strategy: unknown, where: string): void {
  if (strategy !== undefined && typeof strategy !== "function") {
    throw new Error(`Behavon machine ${where} strategy must be a function`);
  }
}

const parsedRuleLists = new WeakMap<readonly RuleTerm[], readonly ParsedRule[]>();

/** The parsed rules of a rule list. Rule lists are frozen and replaced on every change, so one parse per list. */
function parsedRules(rules: readonly RuleTerm[]): readonly ParsedRule[] {
  let result = parsedRuleLists.get(rules);
  if (result === undefined) {
    result = Object.freeze(rules.map(parseRule));
    parsedRuleLists.set(rules, result);
  }
  return result;
}

function assertUniqueLabels(rules: readonly RuleTerm[]): void {
  const labels = new Set<string>();
  for (const rule of rules) {
    const label = parseRule(rule).label;
    if (labels.has(label)) throw new Error(`Behavon machine rule label '${label}' is declared more than once`);
    labels.add(label);
  }
}

export function assertMachineDefinition(definition: MachineDefinition<any>): void {
  if (typeof definition !== "object" || definition === null || !("initial" in definition)) {
    throw new Error("Behavon.createMachine requires a definition with an initial term");
  }
  if (!Array.isArray(definition.rules)) throw new Error("Behavon.createMachine requires a rules array");
  if (typeof definition.initial !== "function") assertTerm(definition.initial, "initial term");
  assertUniqueLabels(definition.rules);
  assertStrategy(definition.strategy, "definition");
}

function readModules(modules: MachineModules | undefined): MachineModules {
  const result: Record<string, MachineModules[string]> = {};
  for (const [name, ref] of Object.entries(modules ?? {})) {
    if (!Array.isArray(ref) || ref.length !== 2 || typeof ref[0] !== "function" || typeof ref[1] !== "object" || ref[1] === null) {
      throw new Error(`Behavon useMachine module '${name}' must be a [get, controller] machine reference`);
    }
    Object.defineProperty(result, name, {
      value: ref,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return Object.freeze(result);
}

export function createMachineRuntime<Input>(
  definition: MachineDefinition<Input>,
  input: Input,
  options: MachineOptions | undefined,
): MachineRuntime {
  assertMachineDefinition(definition);
  const notify = options?.notify ?? "on-commit";
  if (notify !== "every-step" && notify !== "on-commit" && notify !== "manual") {
    throw new Error("Behavon useMachine notify must be 'every-step', 'on-commit', or 'manual'");
  }
  const modules = readModules(options?.modules);
  const initial = typeof definition.initial === "function" ? definition.initial(input) : definition.initial;
  assertTerm(initial, "initial term");

  let disposed = false;
  // True while one step of this machine is being selected and applied.
  let running = false;
  let depth = 0;
  const listeners = new Set<() => void>();

  const requireLive = (operation: string): void => {
    if (disposed) throw new Error(`Behavon machine is disposed during ${operation}`);
  };
  const requireIdle = (operation: string): void => {
    if (running) {
      throw new Error(
        `Behavon machine cannot run ${operation} while one of its own steps is executing; only rule changes are allowed`,
      );
    }
  };
  const trace = createTraceRecorder(options?.trace, requireLive);

  let live: MachineMeta = Object.freeze({ term: initial, rules: Object.freeze(definition.rules.slice()), modules });
  let published = live;

  const setLive = (term: Term, rules: readonly RuleTerm[]): void => {
    live = Object.freeze({ term, rules, modules });
  };

  const publishNow = (): void => {
    if (published === live) return;
    published = live;
    trace.record({ kind: "publish" });
    for (const listener of [...listeners]) listener();
  };

  const changed = (): void => {
    if (notify === "every-step") publishNow();
  };

  /** One public command: on-commit publishes once when the outermost command of this machine ends. */
  const command = <Result>(operation: string, body: () => Result): Result => {
    requireLive(operation);
    depth += 1;
    try {
      return body();
    } finally {
      depth -= 1;
      if (depth === 0 && notify === "on-commit") publishNow();
    }
  };

  const transition = (strategy: MachineStrategy | undefined, label: string | undefined): Candidate | undefined => {
    running = true;
    let chosen: Candidate | undefined;
    try {
      const before = live.term;
      const all = parsedRules(live.rules);
      const rules = label === undefined ? all : all.filter((rule) => rule.label === label);
      chosen = selectCandidate(candidates(before, rules, modules), strategy ?? definition.strategy);
      if (chosen === undefined) return undefined;
      const after = applyCandidate(before, chosen, (operation) => (
        executeMeta(operation, modules, (entry) => trace.record({ kind: "meta", ...entry }))
      ));
      // Rules changed while this step ran are kept; they take effect from the next step.
      setLive(after, live.rules);
      trace.record({
        kind: "transition",
        ruleLabel: chosen.ruleLabel,
        path: chosen.path,
        bindings: chosen.bindings,
        before,
        after,
        ...(chosen.consumed === undefined ? {} : { consumed: chosen.consumed, rest: chosen.rest }),
      });
    } finally {
      running = false;
    }
    changed();
    return chosen;
  };

  const single = (
    name: "step" | "apply",
    strategy: MachineStrategy | undefined,
    label: string | undefined,
  ): StepResult => command(name, () => {
    requireIdle(name);
    assertStrategy(strategy, name);
    try {
      const chosen = transition(strategy, label);
      trace.record({ kind: "command-end", command: name, reason: chosen === undefined ? "stuck" : "applied", steps: chosen === undefined ? 0 : 1 });
      return chosen === undefined
        ? { status: "stuck", term: live.term }
        : { status: "applied", term: live.term, ruleLabel: chosen.ruleLabel };
    } catch (error: unknown) {
      trace.record({ kind: "command-end", command: name, reason: "error", steps: 0, error });
      throw error;
    }
  });

  const indexOfRule = (label: string): number => live.rules.findIndex((rule) => parseRule(rule).label === label);

  const controller: MachineController = Object.freeze({
    get(): MachineMeta {
      requireLive("get");
      return live;
    },
    step: (strategy?: MachineStrategy): StepResult => single("step", strategy, undefined),
    apply(label: string, strategy?: MachineStrategy): StepResult {
      if (typeof label !== "string") throw new Error("Behavon machine apply requires a rule label");
      return single("apply", strategy, label);
    },
    rewrite: (maxSteps: number, strategy?: MachineStrategy): RewriteResult => command("rewrite", () => {
      requireIdle("rewrite");
      assertStrategy(strategy, "rewrite");
      if (!Number.isInteger(maxSteps) || maxSteps < 0) {
        throw new Error("Behavon machine rewrite requires maxSteps to be a non-negative integer");
      }
      let steps = 0;
      try {
        while (steps < maxSteps) {
          if (transition(strategy, undefined) === undefined) {
            trace.record({ kind: "command-end", command: "rewrite", reason: "stuck", steps });
            return { status: "stuck", term: live.term, steps };
          }
          steps += 1;
        }
      } catch (error: unknown) {
        trace.record({ kind: "command-end", command: "rewrite", reason: "error", steps, error });
        throw error;
      }
      trace.record({ kind: "command-end", command: "rewrite", reason: "limit", steps });
      return { status: "limit", term: live.term, steps };
    }),
    addRule: (rule: RuleTerm): void => command("addRule", () => {
      const label = parseRule(rule).label;
      if (indexOfRule(label) !== -1) throw new Error(`Behavon machine already has a rule labeled '${label}'`);
      setLive(live.term, Object.freeze([...live.rules, rule]));
      trace.record({ kind: "rule-added", label });
      changed();
    }),
    delRule: (label: string): boolean => command("delRule", () => {
      const index = indexOfRule(label);
      if (index === -1) return false;
      setLive(live.term, Object.freeze(live.rules.filter((_, position) => position !== index)));
      trace.record({ kind: "rule-removed", label });
      changed();
      return true;
    }),
    replaceRule: (label: string, rule: RuleTerm): boolean => command("replaceRule", () => {
      if (parseRule(rule).label !== label) {
        throw new Error(`Behavon machine replaceRule requires the replacement to keep the label '${label}'`);
      }
      const index = indexOfRule(label);
      if (index === -1) return false;
      setLive(live.term, Object.freeze(live.rules.map((existing, position) => position === index ? rule : existing)));
      trace.record({ kind: "rule-replaced", label });
      changed();
      return true;
    }),
    replaceTerm: (next: Term): void => command("replaceTerm", () => {
      requireIdle("replaceTerm");
      assertTerm(next, "replaceTerm");
      if (Object.is(next, live.term)) return;
      const before = live.term;
      setLive(next, live.rules);
      trace.record({ kind: "term-replaced", before, after: next });
      changed();
    }),
    publish(): void {
      requireLive("publish");
      publishNow();
    },
    trace: trace.source,
  });

  return {
    controller,
    getPublished: () => published,
    subscribe(listener: () => void): () => void {
      requireLive("subscription");
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose(): void {
      disposed = true;
      listeners.clear();
      trace.dispose();
    },
  };
}
