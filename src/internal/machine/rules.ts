import type { MachineCondition, RuleTerm, Term } from "../../index.js";
import { assertTerm, isCompound, isNative } from "./terms.js";

export const RULE_OP = "rule";

export interface ParsedRule {
  readonly label: string;
  readonly lhs: Term;
  readonly rhs: Term;
  readonly condition: MachineCondition | undefined;
  readonly source: RuleTerm;
}

function makeRule(label: string, lhs: Term, rhs: Term, condition?: MachineCondition): RuleTerm {
  if (typeof label !== "string" || label.length === 0) {
    throw new Error("Behavon rule requires a non-empty string label");
  }
  assertTerm(lhs, `rule '${label}' lhs`);
  assertTerm(rhs, `rule '${label}' rhs`);
  const args: Term[] = [label, lhs, rhs];
  if (condition !== undefined) args.push(Object.freeze({ native: condition }));
  return Object.freeze({ op: RULE_OP, args: Object.freeze(args) }) as RuleTerm;
}

export function rl(label: string, lhs: Term, rhs: Term): RuleTerm {
  return makeRule(label, lhs, rhs);
}

export function crl(label: string, lhs: Term, rhs: Term, condition: MachineCondition): RuleTerm {
  if (typeof condition !== "function") throw new Error(`Behavon crl '${label}' requires a condition function`);
  return makeRule(label, lhs, rhs, condition);
}

const parsed = new WeakMap<object, ParsedRule>();

/** Reads a rule term. The rule term stays the source of truth; the parsed form is only a cache. */
export function parseRule(rule: unknown): ParsedRule {
  if (typeof rule === "object" && rule !== null) {
    const cached = parsed.get(rule);
    if (cached !== undefined) return cached;
  }
  assertTerm(rule, "rule");
  if (!isCompound(rule) || rule.op !== RULE_OP || (rule.args.length !== 3 && rule.args.length !== 4)) {
    throw new Error("Behavon machine requires a rule term built as rule(label, lhs, rhs, cond?)");
  }
  const [label, lhs, rhs, condition] = rule.args;
  if (typeof label !== "string" || label.length === 0) {
    throw new Error("Behavon machine rule requires a non-empty string label");
  }
  if (condition !== undefined && !isNative(condition)) {
    throw new Error(`Behavon machine rule '${label}' condition must be a native condition reference`);
  }
  const result: ParsedRule = Object.freeze({
    label,
    lhs,
    rhs,
    condition: condition?.native,
    source: rule as RuleTerm,
  });
  parsed.set(rule, result);
  return result;
}
