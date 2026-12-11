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

// A derived class initializes its private fields on the object returned by super(), so a plain node
// object can carry a mark that reflection does not show and that code outside this module cannot set.
class TermNodeTarget {
  constructor(node: object) {
    return node;
  }
}

// Marks a node built by this module whose whole subtree is frozen and already valid: the node and its
// child array are frozen, and every child is a primitive or another marked node. assertTerm skips them.
class ValidatedTerm extends TermNodeTarget {
  readonly #validated = true;

  static mark(node: object): void {
    new ValidatedTerm(node);
  }

  static has(value: object): boolean {
    return #validated in value;
  }
}

function markValidated(node: object): void {
  ValidatedTerm.mark(node);
}

function isValidated(value: unknown): boolean {
  return typeof value === "object" ? value === null || ValidatedTerm.has(value) : typeof value !== "function";
}

// assertTerm recurses for this many levels and walks deeper levels in a loop with its own stack,
// so that a deep term cannot exhaust the call stack.
const ASSERT_TERM_RECURSION_DEPTH = 256;
// As the depth argument: check the node only and hand its child array back to the loop.
const ASSERT_TERM_LOOP = -1;

/** Throws when `value` is not a finite, acyclic term made of the supported node shapes. */
export function assertTerm(value: unknown, where: string): asserts value is Term {
  if (!isValidated(value)) visitTerm(value, where, new Set<object>(), 0);
}

// Depth first, in argument order. `ancestors` holds the nodes whose children are being walked.
function visitTerm(
  node: unknown,
  where: string,
  ancestors: Set<object>,
  depth: number,
): readonly unknown[] | undefined {
  if (typeof node === "function") {
    throw new Error(`Behavon machine ${where}: a function is not a term; conditions are attached with crl`);
  }
  if (!isObject(node)) return undefined;
  if (ancestors.has(node)) throw new Error(`Behavon machine ${where}: a term cannot contain itself`);
  const term = node as unknown as Term;
  if (isVar(term)) {
    const rec = node as Record<string, unknown>;
    if (
      term.var.length === 0 ||
      "op" in rec ||
      "native" in rec ||
      "items" in rec ||
      "args" in rec
    ) {
      throw new Error(`Behavon machine ${where}: invalid variable term`);
    }
    return undefined;
  }
  if (isNative(term)) {
    const rec = node as Record<string, unknown>;
    if ("op" in rec || "var" in rec || "items" in rec || "args" in rec) {
      throw new Error(`Behavon machine ${where}: invalid native condition term`);
    }
    return undefined;
  }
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
  if (depth === ASSERT_TERM_LOOP) return children;
  if (depth < ASSERT_TERM_RECURSION_DEPTH) {
    for (const child of children) {
      if (!isValidated(child)) visitTerm(child, where, ancestors, depth + 1);
    }
    ancestors.delete(node);
    return undefined;
  }
  // The same walk without recursion. A frame takes two slots: the node and the iterator over its
  // children. Children are read through the iterator, as the recursive part reads them with for-of.
  const frames: unknown[] = [];
  let current: object = node;
  let iterator: Iterator<unknown> = (children as readonly unknown[])[Symbol.iterator]();
  try {
    for (;;) {
      const step = iterator.next();
      if (step.done !== true) {
        const child: unknown = step.value;
        const opened = isValidated(child) ? undefined : visitTerm(child, where, ancestors, ASSERT_TERM_LOOP);
        if (opened !== undefined) {
          frames.push(current, iterator);
          current = child as object;
          iterator = opened[Symbol.iterator]();
        }
      } else {
        ancestors.delete(current);
        if (frames.length === 0) return undefined;
        iterator = frames.pop() as Iterator<unknown>;
        current = frames.pop() as object;
      }
    }
  } catch (error) {
    // for-of closes every open iterator, innermost first, when its body throws.
    for (let open: Iterator<unknown> | undefined = iterator; open !== undefined; ) {
      try {
        open.return?.();
      } catch {
        // The first error is the one reported, as with for-of.
      }
      open = frames.length === 0 ? undefined : (frames.pop() as Iterator<unknown>);
      frames.pop();
    }
    throw error;
  }
}

// `validated` is passed only by term and q, after they found every argument a primitive or a marked node.
function compound(op: string, args: readonly Term[], validated = false): CompoundTerm {
  const node: CompoundTerm = { op, args: Object.freeze(args.slice()) };
  if (validated) markValidated(node);
  return Object.freeze(node);
}

/** Builds a bag from already valid items, flattening bags that sit directly under it. */
export function makeBag(items: readonly Term[], validated = false): BagTerm {
  const flat: Term[] = [];
  for (const item of items) {
    if (isBag(item)) flat.push(...item.items);
    else flat.push(item);
  }
  const node: BagTerm = { op: BAG_OP, items: Object.freeze(flat) };
  if (validated) markValidated(node);
  return Object.freeze(node);
}

/** Builds a compound term with a reserved operator. Only the machine modules call this. */
export function makeReserved(op: string, args: readonly Term[]): CompoundTerm {
  return compound(op, args);
}

export function term(op: string, ...args: Term[]): CompoundTerm {
  if (typeof op !== "string") throw new Error("Behavon term requires a string operator name");
  if (isReservedOp(op)) throw new Error(`Behavon term cannot use the reserved operator name '${op}'`);
  let validated = true;
  for (const arg of args) {
    if (isValidated(arg)) continue;
    validated = false;
    visitTerm(arg, `term '${op}'`, new Set<object>(), 0);
  }
  return compound(op, args, validated);
}

export function v(name: string): VarTerm {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error("Behavon v requires a non-empty variable name");
  }
  const node: VarTerm = { var: name };
  markValidated(node);
  return Object.freeze(node);
}

export function bag(...items: Term[]): BagTerm {
  let validated = true;
  for (const item of items) {
    if (isValidated(item)) continue;
    validated = false;
    visitTerm(item, "bag", new Set<object>(), 0);
  }
  return makeBag(items, validated);
}

export function q(quoted: Term): QuoteTerm {
  const validated = isValidated(quoted);
  if (!validated) visitTerm(quoted, "q", new Set<object>(), 0);
  return compound(QUOTE_OP, [quoted], validated) as QuoteTerm;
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
