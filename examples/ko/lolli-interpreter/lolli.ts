import Behavon, {
  type MachineTraceEntry,
  type Model,
  type RuleTerm,
  type Signal,
  type SnapshotRootId,
  type Term,
  rl,
  term,
  v,
} from "behavon";
import {
  NIL,
  ZERO,
  arrayFromList,
  cClause,
  cFact,
  decodeNat,
  decodeSubst,
  encodeNat,
  formatObjectTerm,
  gAtom,
  gTensor,
  isCompound,
  listFromArray,
  resolveTerm,
  type SearchPolicy,
} from "./ast";
import { lolliRules } from "./semantics";

export const LolliMachine = Behavon.createMachine<Term>({
  name: "lolli-interpreter",
  initial: (input) => input,
  rules: lolliRules,
});

// Reflective program editor (Section 11.1): rewrites a clause `Head :- Body` to `Head :- Body ⊗ Extra`.
export const ProgramEditorMachine = Behavon.createMachine<Term>({
  name: "lolli-program-editor",
  initial: (input) => input,
  rules: [
    rl(
      "edit-req-eq-same",
      term("edit", term("eq", v("A"), v("A")), v("K")),
      term("edit", term("bool", true), v("K")),
    ),
    rl(
      "edit-req-eq-diff",
      term("edit", term("eq", v("A"), v("B")), v("K")),
      term("edit", term("bool", false), v("K")),
    ),
    rl(
      "edit-list-nil",
      term("edit", term("requireBefore", v("HeadPred"), v("ExtraGoal"), NIL), v("K")),
      term("edit", term("list", NIL), v("K")),
    ),
    rl(
      "edit-list-clause",
      term(
        "edit",
        term(
          "requireBefore",
          v("HeadPred"),
          v("ExtraGoal"),
          term("cons", term("cClause", term("gAtom", v("Pred"), v("Args")), v("Body")), v("Rest")),
        ),
        v("K"),
      ),
      term(
        "edit",
        term("eq", v("HeadPred"), v("Pred")),
        term("k-edit-cl", v("HeadPred"), v("ExtraGoal"), v("Pred"), v("Args"), v("Body"), v("Rest"), v("K")),
      ),
    ),
    rl(
      "edit-cl-hit",
      term(
        "edit",
        term("bool", true),
        term("k-edit-cl", v("HeadPred"), v("ExtraGoal"), v("Pred"), v("Args"), v("Body"), v("Rest"), v("K")),
      ),
      term(
        "edit",
        term("requireBefore", v("HeadPred"), v("ExtraGoal"), v("Rest")),
        term(
          "k-edit-join",
          term("cClause", term("gAtom", v("Pred"), v("Args")), term("gTensor", v("Body"), v("ExtraGoal"))),
          v("K"),
        ),
      ),
    ),
    rl(
      "edit-cl-miss",
      term(
        "edit",
        term("bool", false),
        term("k-edit-cl", v("HeadPred"), v("ExtraGoal"), v("Pred"), v("Args"), v("Body"), v("Rest"), v("K")),
      ),
      term(
        "edit",
        term("requireBefore", v("HeadPred"), v("ExtraGoal"), v("Rest")),
        term("k-edit-join", term("cClause", term("gAtom", v("Pred"), v("Args")), v("Body")), v("K")),
      ),
    ),
    rl(
      "edit-list-other",
      term("edit", term("requireBefore", v("HeadPred"), v("ExtraGoal"), term("cons", v("Other"), v("Rest"))), v("K")),
      term(
        "edit",
        term("requireBefore", v("HeadPred"), v("ExtraGoal"), v("Rest")),
        term("k-edit-join", v("Other"), v("K")),
      ),
    ),
    rl(
      "edit-join",
      term("edit", term("list", v("Tail")), term("k-edit-join", v("Head"), v("K"))),
      term("edit", term("list", term("cons", v("Head"), v("Tail"))), v("K")),
    ),
    rl(
      "edit-done",
      term("edit", term("list", v("Program")), term("kEditDone")),
      term("edited", v("Program")),
    ),
  ],
});

// Reflective search-policy transformer (Section 11.2): rewrites policy term.
export const PolicyEditorMachine = Behavon.createMachine<Term>({
  name: "lolli-policy-editor",
  initial: (input) => input,
  rules: [
    rl("toggle-dfs-to-bfs", term("toggle", term("searchPolicy", "dfs")), term("searchPolicy", "bfs")),
    rl("toggle-bfs-to-dfs", term("toggle", term("searchPolicy", "bfs")), term("searchPolicy", "dfs")),
  ],
});

export interface LolliQuery {
  readonly persistent: readonly Term[];
  readonly linear: readonly Term[];
  readonly goal: Term;
  readonly policy?: SearchPolicy;
  readonly initialSupply?: number;
  readonly maxSteps?: number;
}

/**
 * One entry of the search history, read from the interpreter machine's trace.
 * - `branch`: the `next-branch-pop` rule took a branch from the frontier; `goal` is the goal it starts solving.
 * - `answer`: the `cont-done` rule recorded an answer; `index` is its position in `answers`.
 */
export type LolliSearchEvent =
  | { readonly kind: "branch"; readonly goal: string }
  | { readonly kind: "answer"; readonly index: number };

export interface LolliRunResult {
  readonly status: "exhausted" | "limit" | "interpreter-stuck";
  readonly provable: boolean;
  readonly answers: readonly ReadonlyMap<number, Term>[];
  readonly steps: number;
  /** Branch selections and answers in the order the interpreter made them. */
  readonly events: readonly LolliSearchEvent[];
}

export function searchEventsFromTrace(entries: readonly MachineTraceEntry[]): LolliSearchEvent[] {
  const events: LolliSearchEvent[] = [];
  let answers = 0;
  for (const entry of entries) {
    if (entry.kind !== "transition") continue;
    if (entry.ruleLabel === "next-branch-pop") {
      const goal = entry.bindings.get("Goal");
      if (goal === undefined) throw new Error("next-branch-pop binds Goal");
      events.push({ kind: "branch", goal: formatObjectTerm(goal) });
    } else if (entry.ruleLabel === "cont-done") {
      events.push({ kind: "answer", index: answers });
      answers += 1;
    }
  }
  return events;
}

/** The largest number used by a logic variable or rigid constant in the term, or -1. */
function largestVariableNumber(node: Term): number {
  if (!isCompound(node)) return -1;
  let largest = node.op === "lVar" || node.op === "lRigid" ? decodeNat(node.args[0]) : -1;
  for (const arg of node.args) largest = Math.max(largest, largestVariableNumber(arg));
  return largest;
}

export function buildInitialSearchState(query: LolliQuery): Term {
  const gamma = listFromArray(query.persistent);
  const delta = listFromArray(query.linear);
  const policy: SearchPolicy = query.policy ?? "dfs";
  // Fresh variables are numbered from the supply, so it starts above every number the query already uses.
  const used = Math.max(...[...query.persistent, ...query.linear, query.goal].map(largestVariableNumber));
  const supply = encodeNat(Math.max(query.initialSupply ?? 10, used + 1));
  const rootBranch = term("branch", query.goal, gamma, delta, NIL, term("cDone"), ZERO, supply);
  return term("ls", term("nextBranch"), term("kTop"), term("cons", rootBranch, NIL), policy, NIL);
}

function decodeAnswers(ansList: Term): ReadonlyMap<number, Term>[] {
  return arrayFromList(ansList)
    .reverse()
    .map((item) => {
      if (!isCompound(item) || item.op !== "answer") throw new Error("Expected answer term");
      return decodeSubst(item.args[0]);
    });
}

/** A machine that runs the search state: `LolliMachine`, or one with other rules (see interpreter-mutants.ts). */
export type LolliMachineDefinition = typeof LolliMachine;

interface QueryRunnerInput {
  readonly initial: Term;
  readonly maxSteps: number;
  readonly machine: LolliMachineDefinition;
  readonly customRules?: readonly RuleTerm[];
  readonly onResult: (res: LolliRunResult) => void;
}

const CustomLolliMachine = Behavon.createMachine<Term>({
  name: "lolli-custom",
  initial: (input) => input,
  rules: [],
});

const LolliQueryRunner: Model<QueryRunnerInput, undefined> = (input) => {
  const [, defaultMachine] = Behavon.useMachine(input.machine, input.initial, { notify: "manual", trace: true });
  const [, customMachine] = Behavon.useMachine(CustomLolliMachine, input.initial, { notify: "manual", trace: true });

  Behavon.useEffect(() => {
    const machine = input.customRules === undefined ? defaultMachine : customMachine;
    if (input.customRules !== undefined) {
      for (const rule of input.customRules) machine.addRule(rule);
    }
    const res = machine.rewrite(input.maxSteps);
    const events = searchEventsFromTrace(machine.trace.read());
    if (isCompound(res.term) && res.term.op === "exhausted" && res.term.args.length === 1) {
      const answers = decodeAnswers(res.term.args[0]);
      input.onResult({ status: "exhausted", provable: answers.length > 0, answers, steps: res.steps, events });
      return;
    }
    if (res.status === "limit") {
      // The search state keeps the answers found so far in its last argument (rule cont-done). A limit is not a
      // failure: those answers are proved, and the rest of the search is undecided (plan 7.4).
      const found =
        isCompound(res.term) && res.term.op === "ls" && res.term.args.length === 5 ? decodeAnswers(res.term.args[4]) : [];
      input.onResult({ status: "limit", provable: found.length > 0, answers: found, steps: res.steps, events });
      return;
    }
    // A stuck search state still carries the answers found before it stopped (same layout as at the limit).
    const found =
      isCompound(res.term) && res.term.op === "ls" && res.term.args.length === 5 ? decodeAnswers(res.term.args[4]) : [];
    input.onResult({ status: "interpreter-stuck", provable: false, answers: found, steps: res.steps, events });
  }, [defaultMachine, customMachine, input]);

  return undefined;
};

/** Runs one query; `runLolliQuery` with the interpreter's own rules, or with other rules (see interpreter-mutants.ts). */
export type QueryRunner = (query: LolliQuery) => LolliRunResult;

/**
 * Runs one query. `machine` replaces the interpreter machine; `customRules` instead adds rules one by one to an
 * empty machine, which is slower because the rules are parsed again for each query.
 */
export function runLolliQuery(
  query: LolliQuery,
  options?: { readonly customRules?: readonly RuleTerm[]; readonly machine?: LolliMachineDefinition },
): LolliRunResult {
  let result: LolliRunResult = { status: "limit", provable: false, answers: [], steps: 0, events: [] };
  const instance = Behavon.createModel(LolliQueryRunner, {
    initial: buildInitialSearchState(query),
    maxSteps: query.maxSteps ?? 100_000,
    machine: options?.machine ?? LolliMachine,
    customRules: options?.customRules,
    onResult: (res) => {
      result = res;
    },
  });
  instance.dispose();
  return result;
}

interface EditorRunnerInput {
  readonly initial: Term;
  readonly onResult: (term: Term) => void;
}

const ProgramEditorRunner: Model<EditorRunnerInput, undefined> = (input) => {
  const [, machine] = Behavon.useMachine(ProgramEditorMachine, input.initial, { notify: "manual" });
  Behavon.useEffect(() => {
    // Each rule consumes one list cell, so the editor always ends; keep going while the step budget runs out.
    let res = machine.rewrite(500);
    while (res.status === "limit") res = machine.rewrite(500);
    input.onResult(res.term);
  }, [machine, input]);
  return undefined;
};

export function rewriteProgramRequireBefore(
  persistent: readonly Term[],
  headPred: string,
  extraGoal: Term,
): Term[] {
  let out: Term = NIL;
  const instance = Behavon.createModel(ProgramEditorRunner, {
    initial: term("edit", term("requireBefore", headPred, extraGoal, listFromArray(persistent)), term("kEditDone")),
    onResult: (res) => {
      out = res;
    },
  });
  instance.dispose();
  if (!isCompound(out) || out.op !== "edited") throw new Error("Program editor did not finish");
  return arrayFromList(out.args[0]);
}

const PolicyEditorRunner: Model<EditorRunnerInput, undefined> = (input) => {
  const [, machine] = Behavon.useMachine(PolicyEditorMachine, input.initial, { notify: "manual" });
  Behavon.useEffect(() => {
    const res = machine.rewrite(10);
    input.onResult(res.term);
  }, [machine, input]);
  return undefined;
};

export function toggleSearchPolicy(current: SearchPolicy): SearchPolicy {
  let out: Term = term("searchPolicy", current);
  const instance = Behavon.createModel(PolicyEditorRunner, {
    initial: term("toggle", term("searchPolicy", current)),
    onResult: (res) => {
      out = res;
    },
  });
  instance.dispose();
  if (isCompound(out) && out.op === "searchPolicy" && (out.args[0] === "dfs" || out.args[0] === "bfs")) {
    return out.args[0];
  }
  throw new Error("Policy editor did not produce a valid searchPolicy");
}

// =========================================================================
// Interactive Recipe Query Model (Section 12 UI Demo)
// =========================================================================
export interface LolliDemoView {
  readonly persistent: readonly string[];
  readonly linear: readonly string[];
  readonly goal: string;
  readonly policy: SearchPolicy;
  readonly status: "idle" | "exhausted" | "limit" | "interpreter-stuck";
  readonly provable: boolean;
  readonly answerCount: number;
  readonly steps: number;
  /** The search history of the last query (see `LolliSearchEvent`). */
  readonly events: readonly LolliSearchEvent[];
}

export interface LolliDemoPort {
  view: SnapshotRootId<LolliDemoView>;
  run: Signal;
  togglePolicy: Signal;
  requireInspect: Signal;
  reset: Signal;
}

const lolliDemoPort = Behavon.createPort<LolliDemoPort>({
  view: Behavon.SnapshotType(),
  run: Behavon.SignalType(),
  togglePolicy: Behavon.SignalType(),
  requireInspect: Behavon.SignalType(),
  reset: Behavon.SignalType(),
});

const defaultRecipePersistent: readonly Term[] = [
  cClause(gAtom("cake"), gTensor(gAtom("flour"), gAtom("sugar"))),
  cClause(gAtom("bread"), gTensor(gAtom("flour"), gAtom("yeast"))),
  cClause(gAtom("meal"), gTensor(gAtom("cake"), gAtom("tea"))),
  cClause(gAtom("meal"), gTensor(gAtom("bread"), gAtom("tea"))),
];
const defaultRecipeLinear: readonly Term[] = [
  cFact(gAtom("flour")),
  cFact(gAtom("yeast")),
  cFact(gAtom("tea")),
];
const defaultRecipeGoal: Term = gAtom("meal");

export const LolliRecipeDemo: Model<undefined, undefined, LolliDemoPort> = () => {
  const viewId = Behavon.useExport(lolliDemoPort, "view");
  const [persistent, setPersistent] = Behavon.useState<readonly Term[]>(defaultRecipePersistent);
  const persistentRef = Behavon.useMutable<readonly Term[]>(defaultRecipePersistent);
  const [policy, setPolicy] = Behavon.useState<SearchPolicy>("dfs");
  const policyRef = Behavon.useMutable<SearchPolicy>("dfs");
  const [result, setResult] = Behavon.useState<LolliRunResult | undefined>(undefined);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      persistent: persistent.map(formatObjectTerm),
      linear: defaultRecipeLinear.map(formatObjectTerm),
      goal: formatObjectTerm(defaultRecipeGoal),
      policy,
      status: result?.status ?? "idle",
      provable: result?.provable ?? false,
      answerCount: result?.answers.length ?? 0,
      steps: result?.steps ?? 0,
      events: result?.events ?? [],
    });
  }, [persistent, policy, result, publish]);

  const run = Behavon.useCallback(() => {
    const outcome = runLolliQuery({
      persistent: persistentRef.get(),
      linear: defaultRecipeLinear,
      goal: defaultRecipeGoal,
      policy: policyRef.get(),
    });
    setResult(outcome);
  }, [persistentRef, policyRef, setResult]);
  Behavon.useSignal(lolliDemoPort, "run", run);
  Behavon.useExport(lolliDemoPort, "run");

  const togglePolicy = Behavon.useCallback(() => {
    const next = toggleSearchPolicy(policyRef.get());
    policyRef.set(next);
    setPolicy(next);
    setResult(undefined);
  }, [policyRef, setPolicy, setResult]);
  Behavon.useSignal(lolliDemoPort, "togglePolicy", togglePolicy);
  Behavon.useExport(lolliDemoPort, "togglePolicy");

  const requireInspect = Behavon.useCallback(() => {
    const next = rewriteProgramRequireBefore(persistentRef.get(), "bread", gAtom("inspect"));
    persistentRef.set(next);
    setPersistent(next);
    setResult(undefined);
  }, [persistentRef, setPersistent, setResult]);
  Behavon.useSignal(lolliDemoPort, "requireInspect", requireInspect);
  Behavon.useExport(lolliDemoPort, "requireInspect");

  const reset = Behavon.useCallback(() => {
    persistentRef.set(defaultRecipePersistent);
    setPersistent(defaultRecipePersistent);
    policyRef.set("dfs");
    setPolicy("dfs");
    setResult(undefined);
  }, [persistentRef, setPersistent, policyRef, setPolicy, setResult]);
  Behavon.useSignal(lolliDemoPort, "reset", reset);
  Behavon.useExport(lolliDemoPort, "reset");

  return undefined;
};

export { resolveTerm };
