import Behavon, {
  type CompoundTerm,
  type MachineMeta,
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
  decodeFirstOrderRule,
  encodeFirstOrderRule,
  encodeFirstOrderTerm,
} from "./encoding";

/**
 * Pure `rl` rule compiler machine.
 * Every rule matches only at the root `cm(task, continuation)` control tag so that:
 *  - data inside encoded rules is never rewritten as a control term
 *  - ordered rules (`eq-same` followed by `eq-diff`) provide deterministic equality/inequality without `crl`.
 */
export const compilerRules: readonly RuleTerm[] = [
  // --- Entry points ---
  // 1) Reverse: check Vars(R) ⊆ Vars(L) (valid source), then Vars(L) ⊆ Vars(R) (reversible).
  rl(
    "reverse-start",
    term("cm", term("reverse", v("OutLabel"), term("rewriteRule", v("InLabel"), v("L"), v("R"))), NIL),
    term(
      "cm",
      term("vars", v("L"), NIL),
      term("k-rev-lhs-vars", v("OutLabel"), v("L"), v("R")),
    ),
  ),
  rl(
    "reverse-got-lhs-vars",
    term("cm", term("val", v("LVars")), term("k-rev-lhs-vars", v("OutLabel"), v("L"), v("R"))),
    term(
      "cm",
      term("vars", v("R"), NIL),
      term("k-rev-rhs-vars", v("OutLabel"), v("L"), v("R"), v("LVars")),
    ),
  ),
  rl(
    "reverse-got-rhs-vars",
    term("cm", term("val", v("RVars")), term("k-rev-rhs-vars", v("OutLabel"), v("L"), v("R"), v("LVars"))),
    term(
      "cm",
      term("subset", v("RVars"), v("LVars")),
      term("k-rev-check-orig", v("OutLabel"), v("L"), v("R"), v("LVars"), v("RVars")),
    ),
  ),
  rl(
    "reverse-orig-ok",
    term("cm", term("val", true), term("k-rev-check-orig", v("OutLabel"), v("L"), v("R"), v("LVars"), v("RVars"))),
    term(
      "cm",
      term("subset", v("LVars"), v("RVars")),
      term("k-rev-check-back", v("OutLabel"), v("L"), v("R")),
    ),
  ),
  rl(
    "reverse-orig-fail",
    term("cm", term("val", false), term("k-rev-check-orig", v("OutLabel"), v("L"), v("R"), v("LVars"), v("RVars"))),
    term("rejected", "unbound-source-rhs-variable"),
  ),
  rl(
    "reverse-back-ok",
    term("cm", term("val", true), term("k-rev-check-back", v("OutLabel"), v("L"), v("R"))),
    term("compiled", term("rewriteRule", v("OutLabel"), v("R"), v("L"))),
  ),
  rl(
    "reverse-back-fail",
    term("cm", term("val", false), term("k-rev-check-back", v("OutLabel"), v("L"), v("R"))),
    term("rejected", "unbound-reversed-variable"),
  ),

  // 2) Specialize: substitute a variable with a ground encoded term in both LHS and RHS.
  rl(
    "specialize-start",
    term("cm", term("specialize", v("OutLabel"), term("rewriteRule", v("InLabel"), v("L"), v("R")), v("VarName"), v("Val")), NIL),
    term(
      "cm",
      term("subst", v("L"), v("VarName"), v("Val")),
      term("k-spec-lhs", v("OutLabel"), v("R"), v("VarName"), v("Val")),
    ),
  ),
  rl(
    "specialize-got-lhs",
    term("cm", term("val", v("NewL")), term("k-spec-lhs", v("OutLabel"), v("R"), v("VarName"), v("Val"))),
    term(
      "cm",
      term("subst", v("R"), v("VarName"), v("Val")),
      term("k-spec-rhs", v("OutLabel"), v("NewL")),
    ),
  ),
  rl(
    "specialize-got-rhs",
    term("cm", term("val", v("NewR")), term("k-spec-rhs", v("OutLabel"), v("NewL"))),
    term("compiled", term("rewriteRule", v("OutLabel"), v("NewL"), v("NewR"))),
  ),

  // 3) Compose: given A -> B and B -> C with structurally identical middle term B, produce A -> C.
  rl(
    "compose-match",
    term(
      "cm",
      term(
        "compose",
        v("OutLabel"),
        term("rewriteRule", v("L1"), v("A"), v("Mid")),
        term("rewriteRule", v("L2"), v("Mid"), v("C")),
      ),
      NIL,
    ),
    term("compiled", term("rewriteRule", v("OutLabel"), v("A"), v("C"))),
  ),
  rl(
    "compose-mismatch",
    term(
      "cm",
      term(
        "compose",
        v("OutLabel"),
        term("rewriteRule", v("L1"), v("A"), v("B1")),
        term("rewriteRule", v("L2"), v("B2"), v("C")),
      ),
      NIL,
    ),
    term("rejected", "composition-middle-mismatch"),
  ),

  // --- Variable collection: vars(EncodedTerm, Acc) -> val(VarList) ---
  rl(
    "vars-atom",
    term("cm", term("vars", term("atom", v("A")), v("Acc")), v("K")),
    term("cm", term("val", v("Acc")), v("K")),
  ),
  rl(
    "vars-var",
    term("cm", term("vars", term("variable", v("Name")), v("Acc")), v("K")),
    term("cm", term("val", term("cons", v("Name"), v("Acc"))), v("K")),
  ),
  rl(
    "vars-compound",
    term("cm", term("vars", term("compound", v("Op"), v("Args")), v("Acc")), v("K")),
    term("cm", term("varsList", v("Args"), v("Acc")), v("K")),
  ),
  rl(
    "vars-list-nil",
    term("cm", term("varsList", NIL, v("Acc")), v("K")),
    term("cm", term("val", v("Acc")), v("K")),
  ),
  rl(
    "vars-list-cons",
    term("cm", term("varsList", term("cons", v("Head"), v("Tail")), v("Acc")), v("K")),
    term("cm", term("vars", v("Head"), v("Acc")), term("k-vars-tail", v("Tail"), v("K"))),
  ),
  rl(
    "vars-list-cont",
    term("cm", term("val", v("Acc")), term("k-vars-tail", v("Tail"), v("K"))),
    term("cm", term("varsList", v("Tail"), v("Acc")), v("K")),
  ),

  // --- Subset & membership (ordered first-match for equality/inequality) ---
  rl(
    "subset-nil",
    term("cm", term("subset", NIL, v("Ys")), v("K")),
    term("cm", term("val", true), v("K")),
  ),
  rl(
    "subset-cons",
    term("cm", term("subset", term("cons", v("X"), v("Xs")), v("Ys")), v("K")),
    term("cm", term("member", v("X"), v("Ys")), term("k-subset-next", v("Xs"), v("Ys"), v("K"))),
  ),
  rl(
    "subset-member-true",
    term("cm", term("val", true), term("k-subset-next", v("Xs"), v("Ys"), v("K"))),
    term("cm", term("subset", v("Xs"), v("Ys")), v("K")),
  ),
  rl(
    "subset-member-false",
    term("cm", term("val", false), term("k-subset-next", v("Xs"), v("Ys"), v("K"))),
    term("cm", term("val", false), v("K")),
  ),
  rl(
    "member-nil",
    term("cm", term("member", v("X"), NIL), v("K")),
    term("cm", term("val", false), v("K")),
  ),
  rl(
    "member-hit",
    term("cm", term("member", v("X"), term("cons", v("X"), v("Tail"))), v("K")),
    term("cm", term("val", true), v("K")),
  ),
  rl(
    "member-miss",
    term("cm", term("member", v("X"), term("cons", v("Y"), v("Tail"))), v("K")),
    term("cm", term("member", v("X"), v("Tail")), v("K")),
  ),

  // --- Substitution: subst(EncodedTerm, VarName, Val) -> val(EncodedTerm) ---
  rl(
    "subst-atom",
    term("cm", term("subst", term("atom", v("A")), v("VarName"), v("Val")), v("K")),
    term("cm", term("val", term("atom", v("A"))), v("K")),
  ),
  rl(
    "subst-var-hit",
    term("cm", term("subst", term("variable", v("VarName")), v("VarName"), v("Val")), v("K")),
    term("cm", term("val", v("Val")), v("K")),
  ),
  rl(
    "subst-var-miss",
    term("cm", term("subst", term("variable", v("Other")), v("VarName"), v("Val")), v("K")),
    term("cm", term("val", term("variable", v("Other"))), v("K")),
  ),
  rl(
    "subst-compound",
    term("cm", term("subst", term("compound", v("Op"), v("Args")), v("VarName"), v("Val")), v("K")),
    term(
      "cm",
      term("substList", v("Args"), v("VarName"), v("Val")),
      term("k-subst-compound", v("Op"), v("K")),
    ),
  ),
  rl(
    "subst-compound-done",
    term("cm", term("val", v("NewArgs")), term("k-subst-compound", v("Op"), v("K"))),
    term("cm", term("val", term("compound", v("Op"), v("NewArgs"))), v("K")),
  ),
  rl(
    "subst-list-nil",
    term("cm", term("substList", NIL, v("VarName"), v("Val")), v("K")),
    term("cm", term("val", NIL), v("K")),
  ),
  rl(
    "subst-list-cons",
    term("cm", term("substList", term("cons", v("Head"), v("Tail")), v("VarName"), v("Val")), v("K")),
    term(
      "cm",
      term("subst", v("Head"), v("VarName"), v("Val")),
      term("k-subst-tail", v("Tail"), v("VarName"), v("Val"), v("K")),
    ),
  ),
  rl(
    "subst-list-head-done",
    term("cm", term("val", v("NewHead")), term("k-subst-tail", v("Tail"), v("VarName"), v("Val"), v("K"))),
    term(
      "cm",
      term("substList", v("Tail"), v("VarName"), v("Val")),
      term("k-subst-join", v("NewHead"), v("K")),
    ),
  ),
  rl(
    "subst-list-join",
    term("cm", term("val", v("NewTail")), term("k-subst-join", v("NewHead"), v("K"))),
    term("cm", term("val", term("cons", v("NewHead"), v("NewTail"))), v("K")),
  ),
];

const CompilerMachine = Behavon.createMachine({
  name: "rule-compiler",
  initial: term("idle"),
  rules: compilerRules,
});

const TargetMachine = Behavon.createMachine<Term>({
  name: "compiled-target",
  initial: (initial) => initial,
  rules: [],
});

export type CompileOutcome =
  | { readonly kind: "idle" }
  | { readonly kind: "compiled"; readonly rule: RuleTerm; readonly installed: boolean; readonly label: string }
  | { readonly kind: "rejected"; readonly reason: string }
  | { readonly kind: "unsupported"; readonly reason: string };

export interface CompilerView {
  readonly outcome: CompileOutcome;
  readonly targetTerm: Term;
  readonly targetRules: readonly string[];
}

export interface RuleCompilerPort {
  view: SnapshotRootId<CompilerView>;
  compileReverse: Signal<readonly [rule: RuleTerm, outputLabel: string, options?: { readonly replace?: boolean }]>;
  compileSpecialize: Signal<readonly [rule: RuleTerm, outputLabel: string, varName: string, value: Term]>;
  compileCompose: Signal<readonly [first: RuleTerm, second: RuleTerm, outputLabel: string]>;
  setTargetTerm: Signal<readonly [next: Term]>;
  stepTarget: Signal;
}

const ruleCompilerPort = Behavon.createPort<RuleCompilerPort>({
  view: Behavon.SnapshotType(),
  compileReverse: Behavon.SignalType(),
  compileSpecialize: Behavon.SignalType(),
  compileCompose: Behavon.SignalType(),
  setTargetTerm: Behavon.SignalType(),
  stepTarget: Behavon.SignalType(),
});

function isCompound(node: Term): node is CompoundTerm {
  return typeof node === "object" && node !== null && "op" in node && "args" in node;
}

function readCompilerOutcome(meta: MachineMeta): {
  readonly kind: "compiled" | "rejected" | "unsupported" | "idle";
  readonly payload?: Term;
  readonly reason?: string;
} {
  const t = meta.term;
  if (!isCompound(t)) return { kind: "idle" };
  if (t.op === "compiled" && t.args.length === 1) return { kind: "compiled", payload: t.args[0] };
  if (t.op === "rejected" && t.args.length === 1) return { kind: "rejected", reason: String(t.args[0]) };
  if (t.op === "unsupported" && t.args.length === 1) return { kind: "unsupported", reason: String(t.args[0]) };
  return { kind: "idle" };
}

export const RuleCompilerModel: Model<Term, undefined, RuleCompilerPort> = (initialTargetTerm) => {
  const viewId = Behavon.useExport(ruleCompilerPort, "view");
  const [, compilerMachine] = Behavon.useMachine(CompilerMachine, undefined, { notify: "manual" });
  const [targetMeta, targetMachine] = Behavon.useMachine(TargetMachine, initialTargetTerm);
  const [outcome, setOutcome] = Behavon.useState<CompileOutcome>({ kind: "idle" });

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      outcome,
      targetTerm: targetMeta.term,
      targetRules: targetMeta.rules.map((r) => String(r.args[0])),
    });
  }, [outcome, targetMeta, publish]);

  const runAndInstall = Behavon.useCallback(
    (job: Term, outputLabel: string, replace = false) => {
      compilerMachine.replaceTerm(job);
      const result = compilerMachine.rewrite(500);
      if (result.status !== "stuck") {
        setOutcome({ kind: "rejected", reason: "compiler-step-limit" });
        return;
      }
      const parsed = readCompilerOutcome(compilerMachine.get());
      if (parsed.kind === "rejected") {
        setOutcome({ kind: "rejected", reason: parsed.reason ?? "rejected" });
        return;
      }
      if (parsed.kind === "unsupported") {
        setOutcome({ kind: "unsupported", reason: parsed.reason ?? "unsupported" });
        return;
      }
      if (parsed.kind !== "compiled" || parsed.payload === undefined) {
        setOutcome({ kind: "rejected", reason: "unexpected-compiler-state" });
        return;
      }
      const compiledRule = decodeFirstOrderRule(parsed.payload);
      const exists = targetMachine.get().rules.some((r) => r.args[0] === outputLabel);
      if (exists && !replace) {
        setOutcome({ kind: "rejected", reason: "duplicate-label" });
        return;
      }
      if (exists && replace) {
        targetMachine.replaceRule(outputLabel, compiledRule);
      } else {
        targetMachine.addRule(compiledRule);
      }
      setOutcome({ kind: "compiled", rule: compiledRule, installed: true, label: outputLabel });
    },
    [compilerMachine, targetMachine, setOutcome],
  );

  const compileReverse = Behavon.useCallback(
    (rule: RuleTerm, outputLabel: string, options?: { readonly replace?: boolean }) => {
      const encoded = encodeFirstOrderRule(rule);
      if (!encoded.ok) {
        setOutcome({ kind: "unsupported", reason: encoded.reason });
        return;
      }
      runAndInstall(term("cm", term("reverse", outputLabel, encoded.term), NIL), outputLabel, options?.replace ?? false);
    },
    [runAndInstall, setOutcome],
  );
  Behavon.useSignal(ruleCompilerPort, "compileReverse", compileReverse);
  Behavon.useExport(ruleCompilerPort, "compileReverse");

  const compileSpecialize = Behavon.useCallback(
    (rule: RuleTerm, outputLabel: string, varName: string, value: Term) => {
      const encodedRule = encodeFirstOrderRule(rule);
      if (!encodedRule.ok) {
        setOutcome({ kind: "unsupported", reason: encodedRule.reason });
        return;
      }
      const encodedVal = encodeFirstOrderTerm(value);
      if (!encodedVal.ok) {
        setOutcome({ kind: "unsupported", reason: encodedVal.reason });
        return;
      }
      runAndInstall(
        term("cm", term("specialize", outputLabel, encodedRule.term, varName, encodedVal.term), NIL),
        outputLabel,
      );
    },
    [runAndInstall, setOutcome],
  );
  Behavon.useSignal(ruleCompilerPort, "compileSpecialize", compileSpecialize);
  Behavon.useExport(ruleCompilerPort, "compileSpecialize");

  const compileCompose = Behavon.useCallback(
    (first: RuleTerm, second: RuleTerm, outputLabel: string) => {
      const enc1 = encodeFirstOrderRule(first);
      if (!enc1.ok) {
        setOutcome({ kind: "unsupported", reason: enc1.reason });
        return;
      }
      const enc2 = encodeFirstOrderRule(second);
      if (!enc2.ok) {
        setOutcome({ kind: "unsupported", reason: enc2.reason });
        return;
      }
      runAndInstall(term("cm", term("compose", outputLabel, enc1.term, enc2.term), NIL), outputLabel);
    },
    [runAndInstall, setOutcome],
  );
  Behavon.useSignal(ruleCompilerPort, "compileCompose", compileCompose);
  Behavon.useExport(ruleCompilerPort, "compileCompose");

  const setTargetTerm = Behavon.useCallback(
    (next: Term) => {
      targetMachine.replaceTerm(next);
    },
    [targetMachine],
  );
  Behavon.useSignal(ruleCompilerPort, "setTargetTerm", setTargetTerm);
  Behavon.useExport(ruleCompilerPort, "setTargetTerm");

  const stepTarget = Behavon.useCallback(() => {
    targetMachine.step();
  }, [targetMachine]);
  Behavon.useSignal(ruleCompilerPort, "stepTarget", stepTarget);
  Behavon.useExport(ruleCompilerPort, "stepTarget");

  return undefined;
};
