import type {
  BagTerm,
  CompoundTerm,
  NativeConditionTerm,
  QuoteTerm,
  Term,
  VarTerm,
} from "../../index.js";

export const BAG_OP = "__bag__";
export const QUOTE_OP = "__quote__";
export const META_OPS = Object.freeze({
  step: "__meta-step__",
  apply: "__meta-apply__",
  addRule: "__add-rule__",
  delRule: "__del-rule__",
  replaceRule: "__replace-rule__",
  replaceTerm: "__replace-term__",
  seq: "__meta-seq__",
});

const reservedOps: ReadonlySet<string> = new Set([BAG_OP, QUOTE_OP, ...Object.values(META_OPS)]);

export function isReservedOp(op: string): boolean {
  return reservedOps.has(op);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isVar(term: Term): term is VarTerm {
  return isObject(term) && typeof (term as { var?: unknown }).var === "string";
}

export function isBag(term: Term): term is BagTerm {
  return isObject(term) && (term as { op?: unknown }).op === BAG_OP;
}

export function isNative(term: Term): term is NativeConditionTerm {
  return isObject(term) && typeof (term as { native?: unknown }).native === "function";
}

export function isCompound(term: Term): term is CompoundTerm {
  return isObject(term) && typeof (term as { op?: unknown }).op === "string" && (term as { op: string }).op !== BAG_OP;
}

export function isQuote(term: Term): term is QuoteTerm {
  return isCompound(term) && term.op === QUOTE_OP;
}

/** Throws when `value` is not a finite, acyclic term made of the supported node shapes. */
export function assertTerm(value: unknown, where: string): asserts value is Term {
  const ancestors = new Set<object>();
  const visit = (node: unknown): void => {
    if (typeof node === "function") {
      throw new Error(`Behavon machine ${where}: a function is not a term; conditions are attached with crl`);
    }
    if (!isObject(node)) return;
    if (ancestors.has(node)) throw new Error(`Behavon machine ${where}: a term cannot contain itself`);
    const term = node as unknown as Term;
    if (isVar(term) || isNative(term)) return;
    let children: unknown;
    if (isBag(term)) children = term.items;
    else if (isCompound(term)) children = term.args;
    if (!Array.isArray(children)) {
      throw new Error(`Behavon machine ${where}: an object that is not a term node cannot be used as a term`);
    }
    if (isQuote(term) && children.length !== 1) {
      throw new Error(`Behavon machine ${where}: a quote holds exactly one term`);
    }
    ancestors.add(node);
    for (const child of children) visit(child);
    ancestors.delete(node);
  };
  visit(value);
}

function compound(op: string, args: readonly Term[]): CompoundTerm {
  return Object.freeze({ op, args: Object.freeze(args.slice()) });
}

/** Builds a bag from already valid items, flattening bags that sit directly under it. */
export function makeBag(items: readonly Term[]): BagTerm {
  const flat: Term[] = [];
  for (const item of items) {
    if (isBag(item)) flat.push(...item.items);
    else flat.push(item);
  }
  return Object.freeze({ op: BAG_OP, items: Object.freeze(flat) });
}

/** Builds a compound term with a reserved operator. Only the machine modules call this. */
export function makeReserved(op: string, args: readonly Term[]): CompoundTerm {
  return compound(op, args);
}

export function term(op: string, ...args: Term[]): CompoundTerm {
  if (typeof op !== "string") throw new Error("Behavon term requires a string operator name");
  if (isReservedOp(op)) throw new Error(`Behavon term cannot use the reserved operator name '${op}'`);
  for (const arg of args) assertTerm(arg, `term '${op}'`);
  return compound(op, args);
}

export function v(name: string): VarTerm {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error("Behavon v requires a non-empty variable name");
  }
  return Object.freeze({ var: name });
}

export function bag(...items: Term[]): BagTerm {
  for (const item of items) assertTerm(item, "bag");
  return makeBag(items);
}

export function q(quoted: Term): QuoteTerm {
  assertTerm(quoted, "q");
  return compound(QUOTE_OP, [quoted]) as QuoteTerm;
}

export function unquote(quoted: Term): Term {
  if (!isQuote(quoted)) throw new Error("Behavon unquote requires a quoted term");
  return quoted.args[0];
}

export function equalTerms(left: Term, right: Term): boolean {
  if (Object.is(left, right)) return true;
  if (!isObject(left) || !isObject(right)) return false;
  if (isVar(left)) return isVar(right) && left.var === right.var;
  if (isNative(left)) return isNative(right) && left.native === right.native;
  if (isBag(left)) {
    if (!isBag(right) || left.items.length !== right.items.length) return false;
    const used = new Array<boolean>(right.items.length).fill(false);
    for (const item of left.items) {
      const index = right.items.findIndex((candidate, position) => !used[position] && equalTerms(item, candidate));
      if (index === -1) return false;
      used[index] = true;
    }
    return true;
  }
  if (!isCompound(left) || !isCompound(right)) return false;
  if (left.op !== right.op || left.args.length !== right.args.length) return false;
  return left.args.every((arg, index) => equalTerms(arg, right.args[index]));
}
