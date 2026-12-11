import {
  type BagTerm,
  type CompoundTerm,
  type NativeConditionTerm,
  type QuoteTerm,
  type RuleTerm,
  type Term,
  type VarTerm,
  rl,
  term,
  v,
} from "behavon";

// Shared fixed-arity encoding (matching Section 6.2) for pure first-order terms & rules.
export const NIL = term("nil");
export const cons = (head: Term, tail: Term): CompoundTerm => term("cons", head, tail);
export const encAtom = (value: Term): CompoundTerm => term("atom", value);
export const encVar = (name: string): CompoundTerm => term("variable", name);
export const encCompound = (op: string, args: Term): CompoundTerm => term("compound", op, args);
export const encRule = (label: string, lhs: Term, rhs: Term): CompoundTerm =>
  term("rewriteRule", label, lhs, rhs);

const RESERVED_OPS = new Set([
  "__bag__",
  "__quote__",
  "__meta-step__",
  "__meta-apply__",
  "__add-rule__",
  "__del-rule__",
  "__replace-rule__",
  "__replace-term__",
  "__meta-seq__",
]);

function isObject(value: Term): value is Exclude<Term, string | number | boolean | symbol | bigint | null | undefined> {
  return typeof value === "object" && value !== null;
}

function isVar(node: Term): node is VarTerm {
  return isObject(node) && "var" in node;
}

function isNative(node: Term): node is NativeConditionTerm {
  return isObject(node) && "native" in node;
}

function isBag(node: Term): node is BagTerm {
  return isObject(node) && "op" in node && node.op === "__bag__";
}

function isQuote(node: Term): node is QuoteTerm {
  return isObject(node) && "op" in node && node.op === "__quote__";
}

function isCompound(node: Term): node is CompoundTerm {
  return isObject(node) && "op" in node && "args" in node && node.op !== "__bag__";
}

export type EncodeResult =
  | { readonly ok: true; readonly term: CompoundTerm }
  | { readonly ok: false; readonly reason: string };

export function listFromArray(items: readonly Term[]): Term {
  let acc: Term = NIL;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    acc = cons(items[i], acc);
  }
  return acc;
}

export function arrayFromList(list: Term): Term[] {
  const items: Term[] = [];
  let cursor = list;
  while (isCompound(cursor) && cursor.op === "cons" && cursor.args.length === 2) {
    items.push(cursor.args[0]);
    cursor = cursor.args[1];
  }
  if (!isCompound(cursor) || cursor.op !== "nil" || cursor.args.length !== 0) {
    throw new Error("Expected nil/cons list term");
  }
  return items;
}

export function encodeFirstOrderTerm(node: Term): EncodeResult {
  if (isVar(node)) return { ok: true, term: encVar(node.var) };
  if (isBag(node)) return { ok: false, reason: "bag-unsupported" };
  if (isQuote(node)) return { ok: false, reason: "quote-unsupported" };
  if (isNative(node)) return { ok: false, reason: "native-condition-unsupported" };
  if (isCompound(node)) {
    if (RESERVED_OPS.has(node.op)) {
      return { ok: false, reason: "meta-operation-unsupported" };
    }
    const encodedArgs: Term[] = [];
    for (const arg of node.args) {
      const encoded = encodeFirstOrderTerm(arg);
      if (!encoded.ok) return encoded;
      encodedArgs.push(encoded.term);
    }
    return { ok: true, term: encCompound(node.op, listFromArray(encodedArgs)) };
  }
  return { ok: true, term: encAtom(node) };
}

export function encodeFirstOrderRule(rule: RuleTerm): EncodeResult {
  if (!isCompound(rule) || rule.op !== "rule") {
    return { ok: false, reason: "invalid-rule-shape" };
  }
  if (rule.args.length === 4) {
    return { ok: false, reason: "conditional-rule-unsupported" };
  }
  if (rule.args.length !== 3 || typeof rule.args[0] !== "string") {
    return { ok: false, reason: "invalid-rule-shape" };
  }
  const [label, lhs, rhs] = rule.args;
  const encLhs = encodeFirstOrderTerm(lhs);
  if (!encLhs.ok) return encLhs;
  const encRhs = encodeFirstOrderTerm(rhs);
  if (!encRhs.ok) return encRhs;
  return { ok: true, term: encRule(label, encLhs.term, encRhs.term) };
}

export function decodeFirstOrderTerm(encoded: Term): Term {
  if (!isCompound(encoded)) throw new Error("Expected encoded term");
  switch (encoded.op) {
    case "atom":
      return encoded.args[0];
    case "variable":
      return v(String(encoded.args[0]));
    case "compound": {
      const op = String(encoded.args[0]);
      const args = arrayFromList(encoded.args[1]).map(decodeFirstOrderTerm);
      return term(op, ...args);
    }
    default:
      throw new Error(`Unknown encoded term operator: ${encoded.op}`);
  }
}

export function decodeFirstOrderRule(encoded: Term): RuleTerm {
  if (!isCompound(encoded) || encoded.op !== "rewriteRule" || encoded.args.length !== 3) {
    throw new Error("Expected encoded rewriteRule");
  }
  const label = String(encoded.args[0]);
  const lhs = decodeFirstOrderTerm(encoded.args[1]);
  const rhs = decodeFirstOrderTerm(encoded.args[2]);
  return rl(label, lhs, rhs);
}
