import Behavon, {
  type CompoundTerm,
  type Model,
  type RuleTerm,
  type Term,
  rl,
  term,
  v,
} from "behavon";
import {
  NIL,
  arrayFromList,
  cons,
  decodeFirstOrderTerm,
  encodeFirstOrderRule,
  encodeFirstOrderTerm,
  listFromArray,
} from "../rule-compiler/encoding";

export const ZERO = term("zero");
export const succ = (n: Term): CompoundTerm => term("succ", n);

export function encodeNat(n: number): Term {
  if (!Number.isInteger(n) || n < 0) throw new Error(`Expected non-negative integer, got ${n}`);
  let acc: Term = ZERO;
  for (let i = 0; i < n; i += 1) acc = succ(acc);
  return acc;
}

export function decodeNat(node: Term): number {
  let count = 0;
  let cursor = node;
  while (typeof cursor === "object" && cursor !== null && "op" in cursor && cursor.op === "succ" && "args" in cursor) {
    count += 1;
    cursor = cursor.args[0];
  }
  if (typeof cursor !== "object" || cursor === null || !("op" in cursor) || cursor.op !== "zero") {
    throw new Error("Expected Peano natural number term");
  }
  return count;
}

/**
 * Pure first-order, fixed-arity, root-only meta-circular interpreter rules.
 * Every rule uses only `rl` (no `crl`, no `bag`, no `q`, no `meta*`), so this exact
 * rule set can be encoded and interpreted by itself (Reflective Tower Level 2).
 */
export const interpreterRules: readonly RuleTerm[] = [
  // --- 1. Atomic equality (only place using repeated-variable matching on primitive atoms) ---
  rl(
    "eq-atom-same",
    term("interp", term("eqAtom", v("A"), v("A")), v("K")),
    term("interp", term("bool", true), v("K")),
  ),
  rl(
    "eq-atom-diff",
    term("interp", term("eqAtom", v("A"), v("B")), v("K")),
    term("interp", term("bool", false), v("K")),
  ),

  // --- 2. Structural equality for encoded terms (used for repeated pattern variables) ---
  rl(
    "eq-term-atom",
    term("interp", term("eqTerm", term("atom", v("A")), term("atom", v("B"))), v("K")),
    term("interp", term("eqAtom", v("A"), v("B")), v("K")),
  ),
  rl(
    "eq-term-var",
    term("interp", term("eqTerm", term("variable", v("A")), term("variable", v("B"))), v("K")),
    term("interp", term("eqAtom", v("A"), v("B")), v("K")),
  ),
  rl(
    "eq-term-compound",
    term(
      "interp",
      term("eqTerm", term("compound", v("Op1"), v("Args1")), term("compound", v("Op2"), v("Args2"))),
      v("K"),
    ),
    term("interp", term("eqAtom", v("Op1"), v("Op2")), term("k-eq-args", v("Args1"), v("Args2"), v("K"))),
  ),
  rl(
    "eq-term-other",
    term("interp", term("eqTerm", v("T1"), v("T2")), v("K")),
    term("interp", term("bool", false), v("K")),
  ),
  rl(
    "eq-args-op-ok",
    term("interp", term("bool", true), term("k-eq-args", v("Args1"), v("Args2"), v("K"))),
    term("interp", term("eqList", v("Args1"), v("Args2")), v("K")),
  ),
  rl(
    "eq-args-op-fail",
    term("interp", term("bool", false), term("k-eq-args", v("Args1"), v("Args2"), v("K"))),
    term("interp", term("bool", false), v("K")),
  ),
  rl(
    "eq-list-nil-nil",
    term("interp", term("eqList", NIL, NIL), v("K")),
    term("interp", term("bool", true), v("K")),
  ),
  rl(
    "eq-list-cons-cons",
    term(
      "interp",
      term("eqList", term("cons", v("H1"), v("T1")), term("cons", v("H2"), v("T2"))),
      v("K"),
    ),
    term("interp", term("eqTerm", v("H1"), v("H2")), term("k-eq-tail", v("T1"), v("T2"), v("K"))),
  ),
  rl(
    "eq-list-other",
    term("interp", term("eqList", v("L1"), v("L2")), v("K")),
    term("interp", term("bool", false), v("K")),
  ),
  rl(
    "eq-tail-ok",
    term("interp", term("bool", true), term("k-eq-tail", v("T1"), v("T2"), v("K"))),
    term("interp", term("eqList", v("T1"), v("T2")), v("K")),
  ),
  rl(
    "eq-tail-fail",
    term("interp", term("bool", false), term("k-eq-tail", v("T1"), v("T2"), v("K"))),
    term("interp", term("bool", false), v("K")),
  ),

  // --- 3. Environment lookup ---
  rl(
    "lookup-nil",
    term("interp", term("lookup", v("Name"), NIL), v("K")),
    term("interp", term("notFound"), v("K")),
  ),
  rl(
    "lookup-cons",
    term("interp", term("lookup", v("Name"), term("cons", term("entry", v("Key"), v("Val")), v("Rest"))), v("K")),
    term("interp", term("eqAtom", v("Name"), v("Key")), term("k-lookup", v("Name"), v("Val"), v("Rest"), v("K"))),
  ),
  rl(
    "lookup-hit",
    term("interp", term("bool", true), term("k-lookup", v("Name"), v("Val"), v("Rest"), v("K"))),
    term("interp", term("found", v("Val")), v("K")),
  ),
  rl(
    "lookup-miss",
    term("interp", term("bool", false), term("k-lookup", v("Name"), v("Val"), v("Rest"), v("K"))),
    term("interp", term("lookup", v("Name"), v("Rest")), v("K")),
  ),

  // --- 4. Pattern matching ---
  rl(
    "match-var",
    term("interp", term("match", term("variable", v("Name")), v("Subj"), v("Env")), v("K")),
    term("interp", term("lookup", v("Name"), v("Env")), term("k-bind", v("Name"), v("Subj"), v("Env"), v("K"))),
  ),
  rl(
    "bind-new",
    term("interp", term("notFound"), term("k-bind", v("Name"), v("Subj"), v("Env"), v("K"))),
    term("interp", term("matched", term("cons", term("entry", v("Name"), v("Subj")), v("Env"))), v("K")),
  ),
  rl(
    "bind-existing",
    term("interp", term("found", v("Existing")), term("k-bind", v("Name"), v("Subj"), v("Env"), v("K"))),
    term("interp", term("eqTerm", v("Existing"), v("Subj")), term("k-bind-check", v("Env"), v("K"))),
  ),
  rl(
    "bind-check-ok",
    term("interp", term("bool", true), term("k-bind-check", v("Env"), v("K"))),
    term("interp", term("matched", v("Env")), v("K")),
  ),
  rl(
    "bind-check-fail",
    term("interp", term("bool", false), term("k-bind-check", v("Env"), v("K"))),
    term("interp", term("mismatch"), v("K")),
  ),
  rl(
    "match-atom",
    term("interp", term("match", term("atom", v("A")), term("atom", v("B")), v("Env")), v("K")),
    term("interp", term("eqAtom", v("A"), v("B")), term("k-match-atom", v("Env"), v("K"))),
  ),
  rl(
    "match-atom-ok",
    term("interp", term("bool", true), term("k-match-atom", v("Env"), v("K"))),
    term("interp", term("matched", v("Env")), v("K")),
  ),
  rl(
    "match-atom-fail",
    term("interp", term("bool", false), term("k-match-atom", v("Env"), v("K"))),
    term("interp", term("mismatch"), v("K")),
  ),
  rl(
    "match-compound",
    term(
      "interp",
      term("match", term("compound", v("Op1"), v("PArgs")), term("compound", v("Op2"), v("SArgs")), v("Env")),
      v("K"),
    ),
    term("interp", term("eqAtom", v("Op1"), v("Op2")), term("k-match-op", v("PArgs"), v("SArgs"), v("Env"), v("K"))),
  ),
  rl(
    "match-other",
    term("interp", term("match", v("Pat"), v("Subj"), v("Env")), v("K")),
    term("interp", term("mismatch"), v("K")),
  ),
  rl(
    "match-op-ok",
    term("interp", term("bool", true), term("k-match-op", v("PArgs"), v("SArgs"), v("Env"), v("K"))),
    term("interp", term("matchList", v("PArgs"), v("SArgs"), v("Env")), v("K")),
  ),
  rl(
    "match-op-fail",
    term("interp", term("bool", false), term("k-match-op", v("PArgs"), v("SArgs"), v("Env"), v("K"))),
    term("interp", term("mismatch"), v("K")),
  ),
  rl(
    "match-list-nil",
    term("interp", term("matchList", NIL, NIL, v("Env")), v("K")),
    term("interp", term("matched", v("Env")), v("K")),
  ),
  rl(
    "match-list-cons",
    term(
      "interp",
      term("matchList", term("cons", v("P"), v("Ps")), term("cons", v("S"), v("Ss")), v("Env")),
      v("K"),
    ),
    term("interp", term("match", v("P"), v("S"), v("Env")), term("k-match-tail", v("Ps"), v("Ss"), v("K"))),
  ),
  rl(
    "match-list-other",
    term("interp", term("matchList", v("Ps"), v("Ss"), v("Env")), v("K")),
    term("interp", term("mismatch"), v("K")),
  ),
  rl(
    "match-tail-ok",
    term("interp", term("matched", v("Env")), term("k-match-tail", v("Ps"), v("Ss"), v("K"))),
    term("interp", term("matchList", v("Ps"), v("Ss"), v("Env")), v("K")),
  ),
  rl(
    "match-tail-fail",
    term("interp", term("mismatch"), term("k-match-tail", v("Ps"), v("Ss"), v("K"))),
    term("interp", term("mismatch"), v("K")),
  ),

  // --- 5. Substitution ---
  rl(
    "subst-atom",
    term("interp", term("subst", term("atom", v("A")), v("Env")), v("K")),
    term("interp", term("built", term("atom", v("A"))), v("K")),
  ),
  rl(
    "subst-var",
    term("interp", term("subst", term("variable", v("Name")), v("Env")), v("K")),
    term("interp", term("lookup", v("Name"), v("Env")), term("k-subst-var", v("Name"), v("K"))),
  ),
  rl(
    "subst-var-found",
    term("interp", term("found", v("Val")), term("k-subst-var", v("Name"), v("K"))),
    term("interp", term("built", v("Val")), v("K")),
  ),
  rl(
    "subst-var-missing",
    term("interp", term("notFound"), term("k-subst-var", v("Name"), v("K"))),
    term("invalid", term("unbound-rhs-variable", v("Name"))),
  ),
  rl(
    "subst-compound",
    term("interp", term("subst", term("compound", v("Op"), v("Args")), v("Env")), v("K")),
    term("interp", term("substList", v("Args"), v("Env")), term("k-subst-compound", v("Op"), v("K"))),
  ),
  rl(
    "subst-compound-done",
    term("interp", term("builtList", v("NewArgs")), term("k-subst-compound", v("Op"), v("K"))),
    term("interp", term("built", term("compound", v("Op"), v("NewArgs"))), v("K")),
  ),
  rl(
    "subst-list-nil",
    term("interp", term("substList", NIL, v("Env")), v("K")),
    term("interp", term("builtList", NIL), v("K")),
  ),
  rl(
    "subst-list-cons",
    term("interp", term("substList", term("cons", v("H"), v("T")), v("Env")), v("K")),
    term("interp", term("subst", v("H"), v("Env")), term("k-subst-tail", v("T"), v("Env"), v("K"))),
  ),
  rl(
    "subst-list-head-done",
    term("interp", term("built", v("NewH")), term("k-subst-tail", v("T"), v("Env"), v("K"))),
    term("interp", term("substList", v("T"), v("Env")), term("k-subst-join", v("NewH"), v("K"))),
  ),
  rl(
    "subst-list-join",
    term("interp", term("builtList", v("NewT")), term("k-subst-join", v("NewH"), v("K"))),
    term("interp", term("builtList", term("cons", v("NewH"), v("NewT"))), v("K")),
  ),

  // --- 6. List reverse-append helper (for zipper reconstruction) ---
  rl(
    "rev-append-nil",
    term("interp", term("revAppend", NIL, v("Acc")), v("K")),
    term("interp", term("listVal", v("Acc")), v("K")),
  ),
  rl(
    "rev-append-cons",
    term("interp", term("revAppend", term("cons", v("H"), v("T")), v("Acc")), v("K")),
    term("interp", term("revAppend", v("T"), term("cons", v("H"), v("Acc"))), v("K")),
  ),

  // --- 7. Rule selection at one position ---
  rl(
    "try-rules-nil",
    term("interp", term("tryRules", NIL, v("Subj")), v("K")),
    term("interp", term("noRule"), v("K")),
  ),
  rl(
    "try-rules-cons",
    term(
      "interp",
      term("tryRules", term("cons", term("rewriteRule", v("Label"), v("Lhs"), v("Rhs")), v("Rest")), v("Subj")),
      v("K"),
    ),
    term(
      "interp",
      term("match", v("Lhs"), v("Subj"), NIL),
      term("k-try-rule", v("Label"), v("Rhs"), v("Rest"), v("Subj"), v("K")),
    ),
  ),
  rl(
    "try-rule-matched",
    term("interp", term("matched", v("Env")), term("k-try-rule", v("Label"), v("Rhs"), v("Rest"), v("Subj"), v("K"))),
    term("interp", term("subst", v("Rhs"), v("Env")), term("k-rule-built", v("Label"), v("K"))),
  ),
  rl(
    "try-rule-mismatch",
    term("interp", term("mismatch"), term("k-try-rule", v("Label"), v("Rhs"), v("Rest"), v("Subj"), v("K"))),
    term("interp", term("tryRules", v("Rest"), v("Subj")), v("K")),
  ),
  rl(
    "rule-built",
    term("interp", term("built", v("Produced")), term("k-rule-built", v("Label"), v("K"))),
    term("interp", term("ruleHit", v("Label"), v("Produced")), v("K")),
  ),

  // --- 8. Pre-order depth-first position search with zipper context ---
  rl(
    "try-pos-start",
    term("interp", term("tryPos", v("Rules"), v("Focus"), v("Ctx"), v("PathRev")), v("K")),
    term(
      "interp",
      term("tryRules", v("Rules"), v("Focus")),
      term("k-pos-tried", v("Rules"), v("Focus"), v("Ctx"), v("PathRev"), v("K")),
    ),
  ),
  rl(
    "pos-hit",
    term("interp", term("ruleHit", v("Label"), v("NewFocus")), term("k-pos-tried", v("Rules"), v("Focus"), v("Ctx"), v("PathRev"), v("K"))),
    term("interp", term("plug", v("Ctx"), v("NewFocus")), term("k-plugged", v("Label"), v("PathRev"), v("K"))),
  ),
  rl(
    "pos-miss-compound-args",
    term(
      "interp",
      term("noRule"),
      term("k-pos-tried", v("Rules"), term("compound", v("Op"), term("cons", v("First"), v("Rest"))), v("Ctx"), v("PathRev"), v("K")),
    ),
    term(
      "interp",
      term("tryPos", v("Rules"), v("First"), term("frame", v("Op"), NIL, v("Rest"), v("Ctx")), term("cons", ZERO, v("PathRev"))),
      v("K"),
    ),
  ),
  rl(
    "pos-miss-leaf",
    term("interp", term("noRule"), term("k-pos-tried", v("Rules"), v("Focus"), v("Ctx"), v("PathRev"), v("K"))),
    term("interp", term("backtrack", v("Rules"), v("Focus"), v("Ctx"), v("PathRev")), v("K")),
  ),
  rl(
    "backtrack-top",
    term("interp", term("backtrack", v("Rules"), v("Done"), term("ctxTop"), v("PathRev")), v("K")),
    term("interp", term("noMatch"), v("K")),
  ),
  rl(
    "backtrack-next-sibling",
    term(
      "interp",
      term(
        "backtrack",
        v("Rules"),
        v("Done"),
        term("frame", v("Op"), v("LeftRev"), term("cons", v("Next"), v("Right")), v("ParentCtx")),
        term("cons", v("Idx"), v("ParentPath")),
      ),
      v("K"),
    ),
    term(
      "interp",
      term(
        "tryPos",
        v("Rules"),
        v("Next"),
        term("frame", v("Op"), term("cons", v("Done"), v("LeftRev")), v("Right"), v("ParentCtx")),
        term("cons", term("succ", v("Idx")), v("ParentPath")),
      ),
      v("K"),
    ),
  ),
  rl(
    "backtrack-up",
    term(
      "interp",
      term(
        "backtrack",
        v("Rules"),
        v("Done"),
        term("frame", v("Op"), v("LeftRev"), NIL, v("ParentCtx")),
        term("cons", v("Idx"), v("ParentPath")),
      ),
      v("K"),
    ),
    term(
      "interp",
      term("revAppend", v("LeftRev"), term("cons", v("Done"), NIL)),
      term("k-backtrack-up", v("Rules"), v("Op"), v("ParentCtx"), v("ParentPath"), v("K")),
    ),
  ),
  rl(
    "backtrack-up-done",
    term("interp", term("listVal", v("Args")), term("k-backtrack-up", v("Rules"), v("Op"), v("ParentCtx"), v("ParentPath"), v("K"))),
    term("interp", term("backtrack", v("Rules"), term("compound", v("Op"), v("Args")), v("ParentCtx"), v("ParentPath")), v("K")),
  ),
  rl(
    "plug-top",
    term("interp", term("plug", term("ctxTop"), v("Focus")), v("K")),
    term("interp", term("plugged", v("Focus")), v("K")),
  ),
  rl(
    "plug-frame",
    term("interp", term("plug", term("frame", v("Op"), v("LeftRev"), v("Right"), v("ParentCtx")), v("Focus")), v("K")),
    term(
      "interp",
      term("revAppend", v("LeftRev"), term("cons", v("Focus"), v("Right"))),
      term("k-plug-frame", v("Op"), v("ParentCtx"), v("K")),
    ),
  ),
  rl(
    "plug-frame-done",
    term("interp", term("listVal", v("Args")), term("k-plug-frame", v("Op"), v("ParentCtx"), v("K"))),
    term("interp", term("plug", v("ParentCtx"), term("compound", v("Op"), v("Args"))), v("K")),
  ),
  rl(
    "plugged-done",
    term("interp", term("plugged", v("Root")), term("k-plugged", v("Label"), v("PathRev"), v("K"))),
    term("interp", term("revAppend", v("PathRev"), NIL), term("k-path-done", v("Root"), v("Label"), v("K"))),
  ),
  rl(
    "path-done",
    term("interp", term("listVal", v("Path")), term("k-path-done", v("Root"), v("Label"), v("K"))),
    term("interp", term("stepped", v("Root"), v("Label"), v("Path")), v("K")),
  ),

  // --- 9. Top-level rewrite loop ---
  rl(
    "rewrite-zero-fuel",
    term("interp", term("rewrite", v("Rules"), v("Subj"), ZERO, v("Steps"), v("TraceRev")), term("kDone")),
    term("interp", term("revAppend", v("TraceRev"), NIL), term("k-finish", "limit", v("Subj"), v("Steps"))),
  ),
  rl(
    "rewrite-step",
    term("interp", term("rewrite", v("Rules"), v("Subj"), term("succ", v("Fuel")), v("Steps"), v("TraceRev")), term("kDone")),
    term(
      "interp",
      term("tryPos", v("Rules"), v("Subj"), term("ctxTop"), NIL),
      term("k-after-step", v("Rules"), v("Subj"), v("Fuel"), v("Steps"), v("TraceRev")),
    ),
  ),
  rl(
    "rewrite-stepped",
    term(
      "interp",
      term("stepped", v("NextSubj"), v("Label"), v("Path")),
      term("k-after-step", v("Rules"), v("Subj"), v("Fuel"), v("Steps"), v("TraceRev")),
    ),
    term(
      "interp",
      term(
        "rewrite",
        v("Rules"),
        v("NextSubj"),
        v("Fuel"),
        term("succ", v("Steps")),
        term("cons", term("traceStep", v("Label"), v("Path")), v("TraceRev")),
      ),
      term("kDone"),
    ),
  ),
  rl(
    "rewrite-stuck",
    term("interp", term("noMatch"), term("k-after-step", v("Rules"), v("Subj"), v("Fuel"), v("Steps"), v("TraceRev"))),
    term("interp", term("revAppend", v("TraceRev"), NIL), term("k-finish", "stuck", v("Subj"), v("Steps"))),
  ),
  rl(
    "rewrite-finish",
    term("interp", term("listVal", v("Trace")), term("k-finish", v("Status"), v("Subj"), v("Steps"))),
    term("done", v("Status"), v("Subj"), v("Steps"), v("Trace")),
  ),
];

export const InterpreterMachine = Behavon.createMachine<Term>({
  name: "reflective-interpreter",
  initial: (input) => input,
  rules: interpreterRules,
});

export interface StepTrace {
  readonly label: string;
  readonly path: readonly number[];
}

export type InterpretResult =
  | {
      readonly status: "stuck" | "limit";
      readonly term: Term;
      readonly steps: number;
      readonly trace: readonly StepTrace[];
      readonly driverSteps: number;
    }
  | { readonly status: "unsupported" | "invalid" | "driver-limit"; readonly reason: string; readonly driverSteps: number };

export function buildInterpreterInput(rules: readonly RuleTerm[], subject: Term, objectFuel: number):
  | { readonly ok: true; readonly term: Term }
  | { readonly ok: false; readonly status: "unsupported" | "invalid"; readonly reason: string } {
  const seenLabels = new Set<string>();
  const encodedRules: Term[] = [];
  for (const rule of rules) {
    const encoded = encodeFirstOrderRule(rule);
    if (!encoded.ok) {
      return {
        ok: false,
        status: encoded.reason === "invalid-rule-shape" ? "invalid" : "unsupported",
        reason: encoded.reason,
      };
    }
    const label = String(encoded.term.args[0]);
    if (seenLabels.has(label)) {
      return { ok: false, status: "invalid", reason: `duplicate-label:${label}` };
    }
    seenLabels.add(label);
    encodedRules.push(encoded.term);
  }
  const encodedSubject = encodeFirstOrderTerm(subject);
  if (!encodedSubject.ok) {
    return { ok: false, status: "unsupported", reason: encodedSubject.reason };
  }
  return {
    ok: true,
    term: term(
      "interp",
      term("rewrite", listFromArray(encodedRules), encodedSubject.term, encodeNat(objectFuel), ZERO, NIL),
      term("kDone"),
    ),
  };
}

function isCompound(node: Term): node is CompoundTerm {
  return typeof node === "object" && node !== null && "op" in node && "args" in node;
}

export function decodeInterpreterOutput(output: Term, driverSteps: number): InterpretResult {
  if (!isCompound(output)) {
    return { status: "invalid", reason: "unexpected-output", driverSteps };
  }
  if (output.op === "invalid") {
    // The rules report `invalid(unbound-rhs-variable(Name))`; the reason reads like the others, "op:argument".
    const detail = output.args[0];
    const reason = isCompound(detail) ? [detail.op, ...detail.args.map(String)].join(":") : String(detail);
    return { status: "invalid", reason, driverSteps };
  }
  if (output.op !== "done" || output.args.length !== 4) {
    return { status: "invalid", reason: `unexpected-op:${output.op}`, driverSteps };
  }
  const [status, encodedSubject, encodedSteps, encodedTrace] = output.args;
  const trace: StepTrace[] = arrayFromList(encodedTrace).map((entry) => {
    if (!isCompound(entry) || entry.op !== "traceStep") {
      throw new Error("Expected traceStep");
    }
    return {
      label: String(entry.args[0]),
      path: arrayFromList(entry.args[1]).map(decodeNat),
    };
  });
  return {
    status: status === "limit" ? "limit" : "stuck",
    term: decodeFirstOrderTerm(encodedSubject),
    steps: decodeNat(encodedSteps),
    trace,
    driverSteps,
  };
}

interface RunnerInput {
  readonly initial: Term;
  readonly maxSteps: number;
  readonly onResult: (result: InterpretResult) => void;
}

const InterpreterRunner: Model<RunnerInput, undefined> = (input) => {
  const [, machine] = Behavon.useMachine(InterpreterMachine, input.initial, {
    notify: "manual",
    trace: false,
  });
  Behavon.useEffect(() => {
    const outcome = machine.rewrite(input.maxSteps);
    if (outcome.status === "limit") {
      input.onResult({ status: "driver-limit", reason: "driver-step-limit", driverSteps: outcome.steps });
    } else {
      input.onResult(decodeInterpreterOutput(outcome.term, outcome.steps));
    }
  }, [machine, input]);
  return undefined;
};

export function runInterpreter(
  rules: readonly RuleTerm[],
  subject: Term,
  objectFuel: number,
  driverMaxSteps = 50_000,
): InterpretResult {
  const prepared = buildInterpreterInput(rules, subject, objectFuel);
  if (!prepared.ok) {
    return { status: prepared.status, reason: prepared.reason, driverSteps: 0 };
  }

  let result: InterpretResult = { status: "driver-limit", reason: "not-run", driverSteps: 0 };
  const instance = Behavon.createModel(InterpreterRunner, {
    initial: prepared.term,
    maxSteps: driverMaxSteps,
    onResult: (r) => {
      result = r;
    },
  });
  instance.dispose();
  return result;
}
