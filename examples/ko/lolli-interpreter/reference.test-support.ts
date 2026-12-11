import { type Term } from "behavon";
import { isCompound } from "./ast";

/**
 * Independent exact-context propositional Lolli reference oracle (test-only).
 * Does not share matching, splitting, or search code with the term-rewriting interpreter.
 */
function atomName(node: Term): string {
  if (!isCompound(node) || node.op !== "gAtom") throw new Error("Expected ground gAtom");
  return String(node.args[0]);
}

function allSplits<T>(items: readonly T[]): [T[], T[]][] {
  let acc: [T[], T[]][] = [[[], []]];
  for (const item of items) {
    const next: [T[], T[]][] = [];
    for (const [l, r] of acc) {
      next.push([[...l, item], r]);
      next.push([l, [...r, item]]);
    }
    acc = next;
  }
  return acc;
}

function decomposeD(d: Term, gamma: readonly Term[], delta: readonly Term[]): [Term[], Term[]] {
  if (isCompound(d) && d.op === "cTensor") {
    const [g1, d1] = decomposeD(d.args[0], gamma, delta);
    return decomposeD(d.args[1], g1, d1);
  }
  if (isCompound(d) && d.op === "cBang") {
    return [[...gamma, d.args[0]], [...delta]];
  }
  return [[...gamma], [...delta, d]];
}

function focusOracle(
  clause: Term,
  target: string,
  gamma: readonly Term[],
  delta: readonly Term[],
  depth: number,
): boolean {
  if (depth <= 0 || !isCompound(clause)) return false;
  switch (clause.op) {
    case "cFact":
      return delta.length === 0 && atomName(clause.args[0]) === target;
    case "cClause":
      return atomName(clause.args[0]) === target && solveOracle(clause.args[1], gamma, delta, depth - 1);
    case "cIntClause":
      return delta.length === 0 && atomName(clause.args[0]) === target && solveOracle(clause.args[1], gamma, [], depth - 1);
    case "cWith":
      return (
        focusOracle(clause.args[0], target, gamma, delta, depth - 1) ||
        focusOracle(clause.args[1], target, gamma, delta, depth - 1)
      );
    default:
      return false;
  }
}

export function solveOracle(
  goal: Term,
  gamma: readonly Term[],
  delta: readonly Term[],
  depth = 12,
): boolean {
  if (depth <= 0 || !isCompound(goal)) return false;
  switch (goal.op) {
    case "gOne":
      return delta.length === 0;
    case "gTop":
      return true;
    case "gTensor":
      return allSplits(delta).some(
        ([d1, d2]) => solveOracle(goal.args[0], gamma, d1, depth - 1) && solveOracle(goal.args[1], gamma, d2, depth - 1),
      );
    case "gWith":
      return solveOracle(goal.args[0], gamma, delta, depth - 1) && solveOracle(goal.args[1], gamma, delta, depth - 1);
    case "gPlus":
      return solveOracle(goal.args[0], gamma, delta, depth - 1) || solveOracle(goal.args[1], gamma, delta, depth - 1);
    case "gBang":
      return delta.length === 0 && solveOracle(goal.args[0], gamma, [], depth - 1);
    case "gLinImp": {
      const [g2, d2] = decomposeD(goal.args[0], gamma, delta);
      return solveOracle(goal.args[1], g2, d2, depth - 1);
    }
    case "gIntImp":
      return solveOracle(goal.args[1], [...gamma, goal.args[0]], delta, depth - 1);
    case "gAtom": {
      const target = atomName(goal);
      for (let i = 0; i < delta.length; i += 1) {
        const rest = delta.filter((_, idx) => idx !== i);
        if (focusOracle(delta[i], target, gamma, rest, depth - 1)) return true;
      }
      for (const clause of gamma) {
        if (focusOracle(clause, target, gamma, delta, depth - 1)) return true;
      }
      return false;
    }
    default:
      return false;
  }
}
