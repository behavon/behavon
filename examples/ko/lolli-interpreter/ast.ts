import { type CompoundTerm, type Term, term } from "behavon";
import { NIL, arrayFromList, cons, listFromArray } from "../rule-compiler/encoding";
import { ZERO, decodeNat, encodeNat, succ } from "../reflective-interpreter/interpreter";

export { NIL, ZERO, arrayFromList, cons, decodeNat, encodeNat, listFromArray, succ };

// --- Object-level terms ---
export const lConst = (name: string): CompoundTerm => term("lConst", name);
export const lFun = (name: string, ...args: Term[]): CompoundTerm => term("lFun", name, listFromArray(args));
export const lBVar = (name: string): CompoundTerm => term("lBVar", name);
export const lVar = (id: number, level = 0): CompoundTerm => term("lVar", encodeNat(id), encodeNat(level));
export const lRigid = (id: number, level: number): CompoundTerm => term("lRigid", encodeNat(id), encodeNat(level));

// --- Goals (G) ---
export const gAtom = (pred: string, ...args: Term[]): CompoundTerm => term("gAtom", pred, listFromArray(args));
export const gOne = (): CompoundTerm => term("gOne");
export const gTop = (): CompoundTerm => term("gTop");
export const gTensor = (a: Term, b: Term): CompoundTerm => term("gTensor", a, b);
export const gWith = (a: Term, b: Term): CompoundTerm => term("gWith", a, b);
export const gPlus = (a: Term, b: Term): CompoundTerm => term("gPlus", a, b);
export const gBang = (g: Term): CompoundTerm => term("gBang", g);
export const gLinImp = (d: Term, g: Term): CompoundTerm => term("gLinImp", d, g);
export const gIntImp = (r: Term, g: Term): CompoundTerm => term("gIntImp", r, g);
export const gForall = (varName: string, g: Term): CompoundTerm => term("gForall", varName, g);
export const gExists = (varName: string, g: Term): CompoundTerm => term("gExists", varName, g);

// --- Clauses (D / R) ---
export const cFact = (head: CompoundTerm): CompoundTerm => term("cFact", head);
export const cClause = (head: CompoundTerm, body: Term): CompoundTerm => term("cClause", head, body);
export const cIntClause = (head: CompoundTerm, body: Term): CompoundTerm => term("cIntClause", head, body);
export const cWith = (d1: Term, d2: Term): CompoundTerm => term("cWith", d1, d2);
export const cTensor = (d1: Term, d2: Term): CompoundTerm => term("cTensor", d1, d2);
export const cBang = (r: Term): CompoundTerm => term("cBang", r);
export const cForall = (varName: string, body: Term): CompoundTerm => term("cForall", varName, body);

export type SearchPolicy = "dfs" | "bfs";

export function isCompound(node: Term): node is CompoundTerm {
  return typeof node === "object" && node !== null && "op" in node && "args" in node;
}

export function formatObjectTerm(node: Term): string {
  if (!isCompound(node)) return String(node);
  switch (node.op) {
    case "lConst":
      return String(node.args[0]);
    case "lBVar":
      return String(node.args[0]);
    case "lVar":
      return `?v${decodeNat(node.args[0])}`;
    case "lRigid":
      return `#c${decodeNat(node.args[0])}`;
    case "lFun": {
      const args = arrayFromList(node.args[1]).map(formatObjectTerm);
      return args.length === 0 ? String(node.args[0]) : `${String(node.args[0])}(${args.join(", ")})`;
    }
    case "gAtom": {
      const args = arrayFromList(node.args[1]).map(formatObjectTerm);
      return args.length === 0 ? String(node.args[0]) : `${String(node.args[0])}(${args.join(", ")})`;
    }
    case "gOne":
      return "1";
    case "gTop":
      return "⊤";
    case "gTensor":
      return `(${formatObjectTerm(node.args[0])} ⊗ ${formatObjectTerm(node.args[1])})`;
    case "gWith":
      return `(${formatObjectTerm(node.args[0])} & ${formatObjectTerm(node.args[1])})`;
    case "gPlus":
      return `(${formatObjectTerm(node.args[0])} ⊕ ${formatObjectTerm(node.args[1])})`;
    case "gBang":
      return `!${formatObjectTerm(node.args[0])}`;
    case "gLinImp":
      return `(${formatObjectTerm(node.args[0])} ⊸ ${formatObjectTerm(node.args[1])})`;
    case "gIntImp":
      return `(${formatObjectTerm(node.args[0])} ⇒ ${formatObjectTerm(node.args[1])})`;
    case "gForall":
      return `∀${String(node.args[0])}. ${formatObjectTerm(node.args[1])}`;
    case "gExists":
      return `∃${String(node.args[0])}. ${formatObjectTerm(node.args[1])}`;
    case "cFact":
      return formatObjectTerm(node.args[0]);
    case "cClause":
      return `${formatObjectTerm(node.args[0])} :- ${formatObjectTerm(node.args[1])}`;
    case "cIntClause":
      return `${formatObjectTerm(node.args[0])} <= ${formatObjectTerm(node.args[1])}`;
    case "cWith":
      return `(${formatObjectTerm(node.args[0])} & ${formatObjectTerm(node.args[1])})`;
    case "cTensor":
      return `(${formatObjectTerm(node.args[0])} ⊗ ${formatObjectTerm(node.args[1])})`;
    case "cBang":
      return `!${formatObjectTerm(node.args[0])}`;
    case "cForall":
      return `∀${String(node.args[0])}. ${formatObjectTerm(node.args[1])}`;
    default:
      return `${node.op}(${node.args.map(formatObjectTerm).join(", ")})`;
  }
}

export function decodeSubst(substList: Term): Map<number, Term> {
  const map = new Map<number, Term>();
  for (const entry of arrayFromList(substList)) {
    if (isCompound(entry) && entry.op === "sBind" && entry.args.length === 2) {
      map.set(decodeNat(entry.args[0]), entry.args[1]);
    }
  }
  return map;
}

export function resolveTerm(node: Term, subst: ReadonlyMap<number, Term>): Term {
  if (!isCompound(node)) return node;
  if (node.op === "lVar") {
    const id = decodeNat(node.args[0]);
    const bound = subst.get(id);
    return bound === undefined ? node : resolveTerm(bound, subst);
  }
  if (node.op === "lFun") {
    const args = arrayFromList(node.args[1]).map((a) => resolveTerm(a, subst));
    return term("lFun", node.args[0], listFromArray(args));
  }
  return node;
}
