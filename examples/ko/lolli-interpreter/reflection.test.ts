import { describe, expect, it } from "vitest";
import Behavon, {
  bag,
  down,
  metaAddRule,
  q,
  rl,
  term,
  up,
  v,
  type Model,
  type RuleTerm,
  type Term,
} from "behavon";
import { cClause, cFact, formatObjectTerm, gAtom, gPlus, gTensor, lConst, lVar } from "./ast";
import { runInterpreter } from "../reflective-interpreter/interpreter";
import {
  LolliMachine,
  buildInitialSearchState,
  resolveTerm,
  rewriteProgramRequireBefore,
  runLolliQuery,
  toggleSearchPolicy,
} from "./lolli";
import { lolliRules } from "./semantics";

// 11.3 Linear meta-permit machine: consumes a single linear permit token to install one rule.
const PermitTargetMachine = Behavon.createMachine({
  name: "permit-target",
  initial: "start",
  rules: [],
});

const PermitPolicyMachine = Behavon.createMachine({
  name: "permit-policy",
  initial: bag(term("permit", "add", "go")),
  rules: [
    rl(
      "use-permit",
      bag(term("permit", "add", "go"), term("req", "add", "go")),
      term("granted", metaAddRule("target", q(rl("go", "start", "done")))),
    ),
  ],
});

interface PermitRunnerInput {
  readonly onResult: (res: { readonly firstApplied: boolean; readonly secondApplied: boolean; readonly targetTerm: Term }) => void;
}

const PermitRunner: Model<PermitRunnerInput, undefined> = (input) => {
  const [, target] = Behavon.useMachine(PermitTargetMachine, undefined, { notify: "manual" });
  const targetRef = Behavon.useMemo(() => [target.get, target] as const, [target]);
  const [, policy] = Behavon.useMachine(PermitPolicyMachine, undefined, {
    modules: { target: targetRef },
    notify: "manual",
  });

  Behavon.useEffect(() => {
    // First request consumes the single linear permit token and installs the rule.
    policy.replaceTerm(bag(policy.get().term, term("req", "add", "go")));
    const first = policy.step();
    target.step();

    // Second request fails because the linear permit token is already gone.
    policy.replaceTerm(bag(policy.get().term, term("req", "add", "go")));
    const second = policy.step();

    input.onResult({
      firstApplied: first.status === "applied",
      secondApplied: second.status === "applied",
      targetTerm: target.get().term,
    });
  }, [target, policy, input]);

  return undefined;
};

// 11.4 Reflective rule label renamer using `up` / `down`
const LabelPrefixMachine = Behavon.createMachine<Term>({
  name: "label-prefixer",
  initial: (input) => input,
  rules: [
    rl(
      "rename-rule",
      term("Compound", "rule", term("Args", term("Atom", v("Label")), v("L"), v("R"))),
      term("Compound", "rule", term("Args", term("Atom", "renamed"), v("L"), v("R"))),
    ),
  ],
});

interface RenameRunnerInput {
  readonly rule: RuleTerm;
  readonly onResult: (renamed: RuleTerm) => void;
}

const RenameRunner: Model<RenameRunnerInput, undefined> = (input) => {
  const [, editor] = Behavon.useMachine(LabelPrefixMachine, up(input.rule), { notify: "manual" });
  Behavon.useEffect(() => {
    editor.step();
    input.onResult(down(editor.get().term) as RuleTerm);
  }, [editor, input]);
  return undefined;
};

// Runs the Lolli interpreter machine directly and keeps its final term and the (label, path) of every step.
interface DirectRunInput {
  readonly initial: Term;
  readonly onResult: (res: { readonly term: Term; readonly steps: number; readonly order: readonly string[] }) => void;
}

const DirectLolliRunner: Model<DirectRunInput, undefined> = (input) => {
  const [, machine] = Behavon.useMachine(LolliMachine, input.initial, { notify: "manual", trace: true });
  Behavon.useEffect(() => {
    const res = machine.rewrite(10_000);
    const order = machine.trace
      .read()
      .flatMap((entry) => (entry.kind === "transition" ? [`${entry.ruleLabel}@${entry.path.join(".")}`] : []));
    input.onResult({ term: res.term, steps: res.steps, order });
  }, [machine, input]);
  return undefined;
};

describe("Lolli Interpreter — Stage E Reflective Extensions", () => {
  it("11.1 rewrites a Lolli program term (ship :- paid -> ship :- paid ⊗ inspect) and observes query change", () => {
    const original = [cClause(gAtom("ship"), gAtom("paid"))];
    const paidOnly = [cFact(gAtom("paid"))];
    const paidAndInspect = [cFact(gAtom("paid")), cFact(gAtom("inspect"))];

    expect(runLolliQuery({ persistent: original, linear: paidOnly, goal: gAtom("ship") }).provable).toBe(true);

    const edited = rewriteProgramRequireBefore(original, "ship", gAtom("inspect"));
    expect(runLolliQuery({ persistent: edited, linear: paidOnly, goal: gAtom("ship") }).provable).toBe(false);
    expect(runLolliQuery({ persistent: edited, linear: paidAndInspect, goal: gAtom("ship") }).provable).toBe(true);
  });

  it("11.1b rewrites programs of any length (125 clauses, 250 facts)", () => {
    const clauses = Array.from({ length: 125 }, (_, i) => cClause(gAtom(`p${i}`), gAtom("q")));
    const edited = rewriteProgramRequireBefore(clauses, "p0", gAtom("extra"));
    expect(edited).toHaveLength(125);
    expect(edited[0]).toEqual(cClause(gAtom("p0"), gTensor(gAtom("q"), gAtom("extra"))));
    expect(edited.slice(1)).toEqual(clauses.slice(1));
    const facts = Array.from({ length: 250 }, (_, i) => cFact(gAtom(`f${i}`)));
    expect(rewriteProgramRequireBefore(facts, "p0", gAtom("extra"))).toEqual(facts);
  });

  it("11.2 rewrites the search policy term (dfs <-> bfs) and preserves the finite answer set", () => {
    const toggled = toggleSearchPolicy("dfs");
    expect(toggled).toBe("bfs");
    expect(toggleSearchPolicy(toggled)).toBe("dfs");

    const persistent = [cFact(gAtom("a")), cFact(gAtom("b"))];
    const goal = gPlus(gTensor(gAtom("a"), gAtom("b")), gAtom("a"));
    const dfs = runLolliQuery({ persistent, linear: [], goal, policy: "dfs" });
    const bfs = runLolliQuery({ persistent, linear: [], goal, policy: toggled });

    expect(dfs.status).toBe("exhausted");
    expect(bfs.status).toBe("exhausted");
    expect(dfs.provable).toBe(true);
    expect(bfs.provable).toBe(true);
    expect(dfs.answers.length).toBe(bfs.answers.length);
  });

  it("11.2 the rewritten policy changes the order of branch selections and answers, not the answer set", () => {
    // Γ = {p(a), q(b), r(a)}, goal (p(X) ⊗ r(X)) ⊕ q(X). The left alternative needs more branches than the right one.
    const x = lVar(0);
    const persistent = [cFact(gAtom("p", lConst("a"))), cFact(gAtom("q", lConst("b"))), cFact(gAtom("r", lConst("a")))];
    const goal = gPlus(gTensor(gAtom("p", x), gAtom("r", x)), gAtom("q", x));
    const policy = toggleSearchPolicy("dfs");
    const dfs = runLolliQuery({ persistent, linear: [], goal, policy: "dfs" });
    const bfs = runLolliQuery({ persistent, linear: [], goal, policy });
    const values = (res: typeof dfs) => res.answers.map((answer) => formatObjectTerm(resolveTerm(x, answer)));
    const branches = (res: typeof dfs) =>
      res.events.flatMap((event) => (event.kind === "branch" ? [event.goal] : []));

    expect(dfs.status).toBe("exhausted");
    expect(bfs.status).toBe("exhausted");
    // Answer order: dfs finishes the left alternative first, bfs reaches the shorter right one first.
    expect(values(dfs)).toEqual(["a", "b"]);
    expect(values(bfs)).toEqual(["b", "a"]);
    expect([...values(dfs)].sort()).toEqual([...values(bfs)].sort());
    // Selection history: after splitting ⊕, dfs takes p(?v0) (from the left ⊗) and bfs takes q(?v0) (the right alternative).
    expect(branches(dfs).slice(0, 3)).toEqual(["((p(?v0) ⊗ r(?v0)) ⊕ q(?v0))", "(p(?v0) ⊗ r(?v0))", "p(?v0)"]);
    expect(branches(bfs).slice(0, 3)).toEqual(["((p(?v0) ⊗ r(?v0)) ⊕ q(?v0))", "(p(?v0) ⊗ r(?v0))", "q(?v0)"]);
    // The first answer comes after a different number of branch selections.
    const branchesBeforeFirstAnswer = (res: typeof dfs) =>
      res.events.findIndex((event) => event.kind === "answer");
    expect(branchesBeforeFirstAnswer(dfs)).toBe(7);
    expect(branchesBeforeFirstAnswer(bfs)).toBe(6);
  });

  it("11.3 consumes a linear meta-permit token once to install a rule", () => {
    let outcome = { firstApplied: false, secondApplied: true, targetTerm: "" as Term };
    const instance = Behavon.createModel(PermitRunner, {
      onResult: (res) => {
        outcome = res;
      },
    });
    instance.dispose();

    expect(outcome.firstApplied).toBe(true);
    expect(outcome.secondApplied).toBe(false);
    expect(outcome.targetTerm).toBe("done");
  });

  it("11.4 transforms a Lolli interpreter rule via up/rewrite/down and runs the modified interpreter", () => {
    // Transform the first rule's label via `up` -> rewrite -> `down`, reinstall all rules, and re-verify a query.
    let transformedFirst: RuleTerm = lolliRules[0];
    const instance = Behavon.createModel(RenameRunner, {
      rule: lolliRules[0],
      onResult: (res) => {
        transformedFirst = res;
      },
    });
    instance.dispose();

    expect(transformedFirst.args[0]).toBe("renamed");
    const modifiedRules = [transformedFirst, ...lolliRules.slice(1)];
    const res = runLolliQuery(
      {
        persistent: [cClause(gAtom("c"), gTensor(gAtom("a"), gAtom("b")))],
        linear: [cFact(gAtom("a")), cFact(gAtom("b"))],
        goal: gAtom("c"),
      },
      { customRules: modifiedRules },
    );
    expect(res.status).toBe("exhausted");
    expect(res.provable).toBe(true);
  });

  it("11.4 the reflective interpreter runs the Lolli interpreter rules and reproduces a ground query", () => {
    // Δ = {a} ⊢ a: the smallest query. The reflective interpreter (examples/ko/reflective-interpreter) gets the
    // 180 Lolli rules as data and interprets them; the result must match the direct run step for step.
    const initial = buildInitialSearchState({ persistent: [], linear: [cFact(gAtom("a"))], goal: gAtom("a") });
    let direct = { term: "" as Term, steps: 0, order: [] as readonly string[] };
    Behavon.createModel(DirectLolliRunner, {
      initial,
      onResult: (res) => {
        direct = res;
      },
    }).dispose();

    const meta = runInterpreter(lolliRules, initial, direct.steps + 5, 200_000);

    expect(direct.steps).toBe(32);
    expect(meta.status).toBe("stuck");
    if (meta.status !== "stuck") return;
    expect(meta.term).toEqual(direct.term);
    expect(meta.steps).toBe(direct.steps);
    expect(meta.trace.map((step) => `${step.label}@${step.path.join(".")}`)).toEqual(direct.order);
    // One object step costs hundreds of interpreter steps here: 27,711 for 32, the cost the README states.
    expect(lolliRules).toHaveLength(180);
    expect(meta.driverSteps).toBe(27_711);
  }, 30_000);
});
