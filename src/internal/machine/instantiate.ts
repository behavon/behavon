import type { CompoundTerm, Term } from "../../index.js";
import type { Bindings } from "./match.js";
import { isBag, isCompound, isNative, isQuote, isReservedOp, isVar, makeBag, makeReserved } from "./terms.js";

/** Runs a reserved meta operation whose arguments are already instantiated and returns its result term. */
export type MetaExecutor = (operation: CompoundTerm) => Term;

/**
 * Builds the right-hand side for one match.
 * Quoted terms are kept as data. Meta operations outside a quote run after their arguments, left to right.
 */
export function instantiate(rhs: Term, bindings: Bindings, executeMeta?: MetaExecutor): Term {
  if (isVar(rhs)) {
    if (!bindings.has(rhs.var)) {
      throw new Error(`Behavon machine rule right-hand side uses the unbound variable '${rhs.var}'`);
    }
    return bindings.get(rhs.var);
  }
  if (isBag(rhs)) return makeBag(rhs.items.map((item) => instantiate(item, bindings, executeMeta)));
  if (isNative(rhs) || !isCompound(rhs) || isQuote(rhs)) return rhs;
  const args = rhs.args.map((arg) => instantiate(arg, bindings, executeMeta));
  const built = makeReserved(rhs.op, args);
  if (executeMeta !== undefined && isReservedOp(rhs.op)) return executeMeta(built);
  return built;
}
