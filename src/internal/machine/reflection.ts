import type { CompoundTerm, MachineModules, QuoteTerm, RuleTerm, StepResult, Term } from "../../index.js";
import {
  BAG_OP,
  META_OPS,
  QUOTE_OP,
  assertTerm,
  isBag,
  isCompound,
  isNative,
  isQuote,
  isReservedOp,
  isVar,
  makeBag,
  makeReserved,
  q,
  term,
  v,
} from "./terms.js";

/** Turns a term into data that rules can inspect and rewrite. `down` restores it. */
export function up(value: Term): Term {
  assertTerm(value, "up");
  const encode = (node: Term): Term => {
    if (isVar(node)) return term("Var", node.var);
    if (isNative(node)) return term("Native", node);
    if (isBag(node)) return term("Bag", ...node.items.map(encode));
    if (isQuote(node)) return term("Quote", encode(node.args[0]));
    if (isCompound(node)) return term("Compound", node.op, term("Args", ...node.args.map(encode)));
    return term("Atom", node);
  };
  return encode(value);
}

export function down(meta: Term): Term {
  const fail = (): never => {
    throw new Error("Behavon down requires a meta representation produced by up");
  };
  const decode = (node: Term): Term => {
    if (!isCompound(node)) return fail();
    const args = node.args;
    switch (node.op) {
      case "Atom":
        if (args.length !== 1 || (typeof args[0] === "object" && args[0] !== null)) return fail();
        return args[0];
      case "Var":
        return args.length === 1 && typeof args[0] === "string" && args[0].length > 0 ? v(args[0]) : fail();
      case "Native":
        return args.length === 1 && isNative(args[0]) ? args[0] : fail();
      case "Bag":
        return makeBag(args.map(decode));
      case "Quote":
        return args.length === 1 ? q(decode(args[0])) : fail();
      case "Compound": {
        const [op, list] = args;
        if (args.length !== 2 || typeof op !== "string" || !isCompound(list) || list.op !== "Args") return fail();
        if (op === BAG_OP || op === QUOTE_OP) return fail();
        const decodedArgs = list.args.map(decode);
        if (isReservedOp(op)) {
          const validMeta =
            (op === META_OPS.step && decodedArgs.length === 1) ||
            (op === META_OPS.apply && decodedArgs.length === 2) ||
            (op === META_OPS.addRule &&
              decodedArgs.length === 2 &&
              (isVar(decodedArgs[1]!) || isQuote(decodedArgs[1]!))) ||
            (op === META_OPS.delRule && decodedArgs.length === 2) ||
            (op === META_OPS.replaceRule &&
              decodedArgs.length === 3 &&
              (isVar(decodedArgs[2]!) || isQuote(decodedArgs[2]!))) ||
            (op === META_OPS.replaceTerm && decodedArgs.length === 2) ||
            (op === META_OPS.seq && decodedArgs.length >= 1);
          if (!validMeta) return fail();
        }
        return makeReserved(op, decodedArgs);
      }
      default:
        return fail();
    }
  };
  return decode(meta);
}

function quotedRule(rule: QuoteTerm): QuoteTerm {
  if (!isQuote(rule)) throw new Error("Behavon meta operation requires its rule argument as q(rule)");
  return rule;
}

export function metaStep(module: string): CompoundTerm {
  return makeReserved(META_OPS.step, [module]);
}

export function metaApply(module: string, label: Term): CompoundTerm {
  return makeReserved(META_OPS.apply, [module, label]);
}

export function metaAddRule(module: string, rule: Term): CompoundTerm {
  return makeReserved(META_OPS.addRule, [module, isVar(rule) ? rule : quotedRule(rule as QuoteTerm)]);
}

export function metaDelRule(module: string, label: Term): CompoundTerm {
  return makeReserved(META_OPS.delRule, [module, label]);
}

export function metaReplaceRule(module: string, label: Term, rule: Term): CompoundTerm {
  return makeReserved(META_OPS.replaceRule, [module, label, isVar(rule) ? rule : quotedRule(rule as QuoteTerm)]);
}

export function metaReplaceTerm(module: string, next: Term): CompoundTerm {
  assertTerm(next, "metaReplaceTerm");
  return makeReserved(META_OPS.replaceTerm, [module, next]);
}

export function metaSeq(...operations: Term[]): CompoundTerm {
  if (operations.length === 0) throw new Error("Behavon metaSeq requires at least one operation");
  for (const operation of operations) assertTerm(operation, "metaSeq");
  return makeReserved(META_OPS.seq, operations);
}

function stepResultTerm(result: StepResult): Term {
  return result.status === "applied" ? term("applied", result.ruleLabel) : term("stuck");
}

export interface MetaRecord {
  readonly operation: string;
  readonly module: string;
  readonly result: Term;
}

/**
 * Runs one meta operation of a selected right-hand side against the machine it names.
 * The operation's arguments are already instantiated. The target follows its own publication policy.
 */
export function executeMeta(
  operation: CompoundTerm,
  modules: MachineModules,
  record: (entry: MetaRecord) => void,
): Term {
  const args = operation.args;
  if (operation.op === META_OPS.seq) return args[args.length - 1];
  const name = args[0];
  if (typeof name !== "string" || !Object.hasOwn(modules, name)) {
    throw new Error(`Behavon machine has no module named '${String(name)}'`);
  }
  const target = modules[name][1];
  const label = (value: Term): string => {
    if (typeof value !== "string") throw new Error("Behavon meta operation requires a string rule label");
    return value;
  };
  const rule = (value: Term): RuleTerm => {
    if (!isQuote(value)) throw new Error("Behavon meta operation requires its rule argument as q(rule)");
    return value.args[0] as RuleTerm;
  };
  let result: Term;
  switch (operation.op) {
    case META_OPS.step:
      result = stepResultTerm(target.step());
      break;
    case META_OPS.apply:
      result = stepResultTerm(target.apply(label(args[1])));
      break;
    case META_OPS.addRule:
      target.addRule(rule(args[1]));
      result = term("ok");
      break;
    case META_OPS.delRule:
      result = target.delRule(label(args[1]));
      break;
    case META_OPS.replaceRule:
      result = target.replaceRule(label(args[1]), rule(args[2]));
      break;
    case META_OPS.replaceTerm:
      target.replaceTerm(isQuote(args[1]) ? args[1].args[0] : args[1]);
      result = term("ok");
      break;
    default:
      throw new Error(`Behavon machine cannot execute the reserved operator '${operation.op}'`);
  }
  record({ operation: operation.op, module: name, result });
  return result;
}
