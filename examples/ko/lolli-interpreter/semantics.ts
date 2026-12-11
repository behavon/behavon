import { type RuleTerm, rl, term, v } from "behavon";
import { NIL, ZERO } from "./ast";

/**
 * Pure `rl` Lolli goal-directed proof search semantics.
 *
 * Root state: `ls(cmd, k, frontier, policy, answers)`
 *  - `cmd`: active micro-step (goal dispatch, context split, backchain, unify, substBVar, ...)
 *  - `k`: local continuation stack for the current micro-step
 *  - `frontier`: list of pending `branch(goal, gamma, delta, subst, cont, level, supply)`
 *  - `policy`: `"dfs"` | `"bfs"`
 *  - `answers`: collected list of `answer(subst)`
 *
 * Every rule uses only `rl` (no `crl`, no `bag`, no `q`, no `meta*`) and fixed arity,
 * so the interpreter is both self-contained and compatible with reflective rule transformations.
 */
export const lolliRules: readonly RuleTerm[] = [
  // =========================================================================
  // 1. Primitive equality & Peano natural comparisons
  // =========================================================================
  rl(
    "eq-atom-same",
    term("ls", term("eqAtom", v("A"), v("A")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bool", true), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "eq-atom-diff",
    term("ls", term("eqAtom", v("A"), v("B")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bool", false), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "eq-nat-zz",
    term("ls", term("eqNat", ZERO, ZERO), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bool", true), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "eq-nat-ss",
    term("ls", term("eqNat", term("succ", v("A")), term("succ", v("B"))), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqNat", v("A"), v("B")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "eq-nat-other",
    term("ls", term("eqNat", v("A"), v("B")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bool", false), v("K"), v("F"), v("P"), v("Ans")),
  ),
  // leNat(A, B): A <= B
  rl(
    "le-nat-z",
    term("ls", term("leNat", ZERO, v("B")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bool", true), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "le-nat-sz",
    term("ls", term("leNat", term("succ", v("A")), ZERO), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bool", false), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "le-nat-ss",
    term("ls", term("leNat", term("succ", v("A")), term("succ", v("B"))), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("leNat", v("A"), v("B")), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // =========================================================================
  // 2. List append helper & frontier scheduling (DFS vs BFS)
  // =========================================================================
  rl(
    "append-nil",
    term("ls", term("append", NIL, v("Ys")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", v("Ys")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "append-cons",
    term("ls", term("append", term("cons", v("H"), v("T")), v("Ys")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("append", v("T"), v("Ys")), term("k-app", v("H"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "append-join",
    term("ls", term("list", v("Rest")), term("k-app", v("H"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", v("H"), v("Rest"))), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // Enqueue new branches according to policy ("dfs" prepends, "bfs" appends)
  rl(
    "enq-dfs",
    term("ls", term("enqueue", v("NewBranches")), v("K"), v("F"), "dfs", v("Ans")),
    term("ls", term("append", v("NewBranches"), v("F")), term("k-enq-done", v("K")), NIL, "dfs", v("Ans")),
  ),
  rl(
    "enq-bfs",
    term("ls", term("enqueue", v("NewBranches")), v("K"), v("F"), "bfs", v("Ans")),
    term("ls", term("append", v("F"), v("NewBranches")), term("k-enq-done", v("K")), NIL, "bfs", v("Ans")),
  ),
  rl(
    "enq-done",
    term("ls", term("list", v("NextF")), term("k-enq-done", v("K")), v("OldF"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), v("K"), v("NextF"), v("P"), v("Ans")),
  ),

  // =========================================================================
  // 3. Frontier driver
  // =========================================================================
  rl(
    "next-branch-empty",
    term("ls", term("nextBranch"), term("kTop"), NIL, v("P"), v("Ans")),
    term("exhausted", v("Ans")),
  ),
  rl(
    "next-branch-pop",
    term(
      "ls",
      term("nextBranch"),
      term("kTop"),
      term("cons", term("branch", v("Goal"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("RestF")),
      v("P"),
      v("Ans"),
    ),
    term(
      "ls",
      term("solve", v("Goal"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      term("kTop"),
      v("RestF"),
      v("P"),
      v("Ans"),
    ),
  ),

  // =========================================================================
  // 4. Branch success continuation
  // =========================================================================
  rl(
    "cont-done",
    term("ls", term("proved", v("G"), v("S"), term("cDone"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), term("cons", term("answer", v("S")), v("Ans"))),
  ),
  rl(
    "cont-second",
    term(
      "ls",
      term("proved", v("G"), v("S"), term("cSecond", v("Goal2"), v("D2"), v("Cont")), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
    term(
      "ls",
      term("solve", v("Goal2"), v("G"), v("D2"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "cont-restore-gamma",
    term(
      "ls",
      term("proved", v("G"), v("S"), term("cRestoreGamma", v("OldG"), v("Cont")), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
    term(
      "ls",
      term("proved", v("OldG"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "cont-restore-level",
    term(
      "ls",
      term("proved", v("G"), v("S"), term("cRestoreLevel", v("OldLvl"), v("Cont")), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
    term(
      "ls",
      term("proved", v("G"), v("S"), v("Cont"), v("OldLvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),

  // =========================================================================
  // 5. Goal dispatch (exact-context Lolli rules)
  // =========================================================================
  // gOne: succeeds iff linear context is empty
  rl(
    "goal-one-ok",
    term("ls", term("solve", term("gOne"), v("G"), NIL, v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("proved", v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "goal-one-fail",
    term("ls", term("solve", term("gOne"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // gTop: succeeds with any linear context
  rl(
    "goal-top",
    term("ls", term("solve", term("gTop"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("proved", v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // gWith(A, B): prove A with full D, then B with the SAME full D and resulting substitution
  rl(
    "goal-with",
    term("ls", term("solve", term("gWith", v("A"), v("B")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("solve", v("A"), v("G"), v("D"), v("S"), term("cSecond", v("B"), v("D"), v("Cont")), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // gPlus(A, B): enqueue both branches
  rl(
    "goal-plus",
    term("ls", term("solve", term("gPlus", v("A"), v("B")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term(
        "enqueue",
        term(
          "cons",
          term("branch", v("A"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
          term("cons", term("branch", v("B"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), NIL),
        ),
      ),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),

  // gBang(A): requires empty linear context
  rl(
    "goal-bang-ok",
    term("ls", term("solve", term("gBang", v("A")), v("G"), NIL, v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("solve", v("A"), v("G"), NIL, v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "goal-bang-fail",
    term("ls", term("solve", term("gBang", v("A")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // gIntImp(R, Body): add R to persistent context G, restore OldG on exit
  rl(
    "goal-int-imp",
    term("ls", term("solve", term("gIntImp", v("R"), v("Body")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("solve", v("Body"), term("cons", v("R"), v("G")), v("D"), v("S"), term("cRestoreGamma", v("G"), v("Cont")), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),

  // gLinImp(DClause, Body): decompose DClause into G/D (handling cTensor and cBang)
  rl(
    "goal-lin-imp",
    term("ls", term("solve", term("gLinImp", v("DClause"), v("Body")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("decompD", v("DClause"), v("G"), v("D")),
      term("k-lin-imp", v("Body"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "decomp-tensor",
    term("ls", term("decompD", term("cTensor", v("D1"), v("D2")), v("G"), v("D")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("decompD", v("D1"), v("G"), v("D")), term("k-decomp-second", v("D2"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "decomp-tensor-second",
    term("ls", term("decompRes", v("G1"), v("D1")), term("k-decomp-second", v("D2"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("decompD", v("D2"), v("G1"), v("D1")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "decomp-bang",
    term("ls", term("decompD", term("cBang", v("R")), v("G"), v("D")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("decompRes", term("cons", v("R"), v("G")), v("D")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "decomp-other",
    term("ls", term("decompD", v("DClause"), v("G"), v("D")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("decompRes", v("G"), term("cons", v("DClause"), v("D"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "lin-imp-ready",
    term("ls", term("decompRes", v("NewG"), v("NewD")), term("k-lin-imp", v("Body"), v("OldG"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("solve", v("Body"), v("NewG"), v("NewD"), v("S"), term("cRestoreGamma", v("OldG"), v("Cont")), v("Lvl"), v("Sup")),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),

  // gTensor(A, B): enumerate all disjoint splits (D1, D2) of D
  rl(
    "goal-tensor",
    term("ls", term("solve", term("gTensor", v("A"), v("B")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("splits", v("D")),
      term("k-tensor-splits", v("A"), v("B"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "splits-nil",
    term("ls", term("splits", NIL), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", term("split", NIL, NIL), NIL)), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "splits-cons",
    term("ls", term("splits", term("cons", v("Item"), v("Rest"))), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("splits", v("Rest")), term("k-splits-expand", v("Item"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "splits-expand-start",
    term("ls", term("list", v("Pairs")), term("k-splits-expand", v("Item"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("expandSplits", v("Item"), v("Pairs")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "expand-splits-nil",
    term("ls", term("expandSplits", v("Item"), NIL), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", NIL), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "expand-splits-cons",
    term("ls", term("expandSplits", v("Item"), term("cons", term("split", v("L"), v("R")), v("Tail"))), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("expandSplits", v("Item"), v("Tail")), term("k-exp-join", v("Item"), v("L"), v("R"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "expand-splits-join",
    term("ls", term("list", v("RestPairs")), term("k-exp-join", v("Item"), v("L"), v("R"), v("K")), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term(
        "list",
        term(
          "cons",
          term("split", term("cons", v("Item"), v("L")), v("R")),
          term("cons", term("split", v("L"), term("cons", v("Item"), v("R"))), v("RestPairs")),
        ),
      ),
      v("K"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "tensor-build-branches",
    term("ls", term("list", v("Pairs")), term("k-tensor-splits", v("A"), v("B"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term("ls", term("mkTensorBranches", v("Pairs"), v("A"), v("B"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("k-tensor-enq"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "mk-tensor-nil",
    term("ls", term("mkTensorBranches", NIL, v("A"), v("B"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", NIL), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "mk-tensor-cons",
    term(
      "ls",
      term("mkTensorBranches", term("cons", term("split", v("D1"), v("D2")), v("Rest")), v("A"), v("B"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("K"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
    term(
      "ls",
      term("mkTensorBranches", v("Rest"), v("A"), v("B"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      term("k-mk-t-join", term("branch", v("A"), v("G"), v("D1"), v("S"), term("cSecond", v("B"), v("D2"), v("Cont")), v("Lvl"), v("Sup")), v("K")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "mk-tensor-join",
    term("ls", term("list", v("Tail")), term("k-mk-t-join", v("Head"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", v("Head"), v("Tail"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "tensor-enqueue",
    term("ls", term("list", v("Branches")), term("k-tensor-enq"), v("F"), v("P"), v("Ans")),
    term("ls", term("enqueue", v("Branches")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // gForall(Var, Body): introduce fresh rigid eigenconstant at succ(Lvl)
  rl(
    "goal-forall",
    term("ls", term("solve", term("gForall", v("Var"), v("Body")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("substBVarGoal", v("Body"), v("Var"), term("lRigid", v("Sup"), term("succ", v("Lvl")))),
      term("k-forall-done", v("G"), v("D"), v("S"), term("cRestoreLevel", v("Lvl"), v("Cont")), term("succ", v("Lvl")), term("succ", v("Sup"))),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "goal-forall-done",
    term("ls", term("goalVal", v("InstBody")), term("k-forall-done", v("G"), v("D"), v("S"), v("Cont"), v("NewLvl"), v("NewSup")), v("F"), v("P"), v("Ans")),
    term("ls", term("solve", v("InstBody"), v("G"), v("D"), v("S"), v("Cont"), v("NewLvl"), v("NewSup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // gExists(Var, Body): introduce fresh logic variable at current Lvl
  rl(
    "goal-exists",
    term("ls", term("solve", term("gExists", v("Var"), v("Body")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("substBVarGoal", v("Body"), v("Var"), term("lVar", v("Sup"), v("Lvl"))),
      term("k-exists-done", v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), term("succ", v("Sup"))),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "goal-exists-done",
    term("ls", term("goalVal", v("InstBody")), term("k-exists-done", v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("NewSup")), v("F"), v("P"), v("Ans")),
    term("ls", term("solve", v("InstBody"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("NewSup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // =========================================================================
  // 6. Atomic goal backchaining (linear picks + persistent picks)
  // =========================================================================
  rl(
    "goal-atom",
    term("ls", term("solve", term("gAtom", v("Pred"), v("Args")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("pickLinear", v("D"), NIL),
      term("k-atom-lin", term("gAtom", v("Pred"), v("Args")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  // pickLinear(Remaining, Prefix) -> list of pick(Clause, RestDelta)
  rl(
    "pick-lin-nil",
    term("ls", term("pickLinear", NIL, v("Pref")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", NIL), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "pick-lin-cons",
    term("ls", term("pickLinear", term("cons", v("H"), v("T")), v("Pref")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("append", v("Pref"), v("T")), term("k-pick-rest", v("H"), v("T"), v("Pref"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "pick-lin-rest-done",
    term("ls", term("list", v("RestD")), term("k-pick-rest", v("H"), v("T"), v("Pref"), v("K")), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("pickLinear", v("T"), term("cons", v("H"), v("Pref"))),
      term("k-pick-join", term("pick", v("H"), v("RestD")), v("K")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "pick-lin-join",
    term("ls", term("list", v("Tail")), term("k-pick-join", v("Head"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", v("Head"), v("Tail"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  // Combine linear picks and persistent picks into focus branches
  rl(
    "atom-lin-done",
    term("ls", term("list", v("LinPicks")), term("k-atom-lin", v("Target"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("mkPersPicks", v("G"), v("D")),
      term("k-atom-pers", v("LinPicks"), v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "mk-pers-nil",
    term("ls", term("mkPersPicks", NIL, v("D")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", NIL), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "mk-pers-cons",
    term("ls", term("mkPersPicks", term("cons", v("H"), v("T")), v("D")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("mkPersPicks", v("T"), v("D")), term("k-pers-join", term("pick", v("H"), v("D")), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "mk-pers-join",
    term("ls", term("list", v("Tail")), term("k-pers-join", v("Head"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", v("Head"), v("Tail"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "atom-pers-done",
    term("ls", term("list", v("PersPicks")), term("k-atom-pers", v("LinPicks"), v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("append", v("LinPicks"), v("PersPicks")),
      term("k-atom-all", v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "atom-all-picks",
    term("ls", term("list", v("AllPicks")), term("k-atom-all", v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term("ls", term("mkFocusBranches", v("AllPicks"), v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("k-focus-enq"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "mk-focus-nil",
    term("ls", term("mkFocusBranches", NIL, v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", NIL), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "mk-focus-cons",
    term(
      "ls",
      term("mkFocusBranches", term("cons", term("pick", v("Clause"), v("RemD")), v("Rest")), v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      v("K"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
    term(
      "ls",
      term("mkFocusBranches", v("Rest"), v("Target"), v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
      term("k-mk-f-join", term("branch", term("gFocus", v("Clause"), v("Target")), v("G"), v("RemD"), v("S"), v("Cont"), v("Lvl"), v("Sup")), v("K")),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "mk-focus-join",
    term("ls", term("list", v("Tail")), term("k-mk-f-join", v("Head"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", v("Head"), v("Tail"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "focus-enqueue",
    term("ls", term("list", v("Branches")), term("k-focus-enq"), v("F"), v("P"), v("Ans")),
    term("ls", term("enqueue", v("Branches")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // =========================================================================
  // 7. Focusing on a selected clause
  // =========================================================================
  // cForall: instantiate universally quantified clause with a fresh logic variable
  rl(
    "focus-forall",
    term("ls", term("solve", term("gFocus", term("cForall", v("Var"), v("Body")), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term("substBVarClause", v("Body"), v("Var"), term("lVar", v("Sup"), v("Lvl"))),
      term("k-focus-forall", v("Target"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), term("succ", v("Sup"))),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),
  rl(
    "focus-forall-done",
    term("ls", term("clauseVal", v("InstClause")), term("k-focus-forall", v("Target"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("NewSup")), v("F"), v("P"), v("Ans")),
    term("ls", term("solve", term("gFocus", v("InstClause"), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("NewSup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // cWith(D1, D2): choose one side of additive conjunction clause
  rl(
    "focus-with",
    term("ls", term("solve", term("gFocus", term("cWith", v("D1"), v("D2")), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term(
      "ls",
      term(
        "enqueue",
        term(
          "cons",
          term("branch", term("gFocus", v("D1"), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")),
          term("cons", term("branch", term("gFocus", v("D2"), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), NIL),
        ),
      ),
      term("kTop"),
      v("F"),
      v("P"),
      v("Ans"),
    ),
  ),

  // cFact(Head): requires empty remaining D, then unify Head with Target
  rl(
    "focus-fact-ok",
    term("ls", term("solve", term("gFocus", term("cFact", v("Head")), v("Target")), v("G"), NIL, v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("unifyAtom", v("Head"), v("Target"), v("S"), v("Sup")), term("k-fact-unified", v("G"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "focus-fact-nonempty",
    term("ls", term("solve", term("gFocus", term("cFact", v("Head")), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "fact-unified-ok",
    term("ls", term("uOk", v("NewS"), v("NewSup")), term("k-fact-unified", v("G"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term("ls", term("proved", v("G"), v("NewS"), v("Cont"), v("Lvl"), v("NewSup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "fact-unified-fail",
    term("ls", term("uFail"), term("k-fact-unified", v("G"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // cClause(Head, Body): unify Head with Target, then prove Body with remaining D
  rl(
    "focus-clause",
    term("ls", term("solve", term("gFocus", term("cClause", v("Head"), v("Body")), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("unifyAtom", v("Head"), v("Target"), v("S"), v("Sup")), term("k-clause-unified", v("Body"), v("G"), v("D"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "clause-unified-ok",
    term("ls", term("uOk", v("NewS"), v("NewSup")), term("k-clause-unified", v("Body"), v("G"), v("D"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term("ls", term("solve", v("Body"), v("G"), v("D"), v("NewS"), v("Cont"), v("Lvl"), v("NewSup")), term("kTop"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "clause-unified-fail",
    term("ls", term("uFail"), term("k-clause-unified", v("Body"), v("G"), v("D"), v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // cIntClause(Head, Body): Head <= Body requires empty remaining D AND proves Body with empty D
  rl(
    "focus-int-clause-ok",
    term("ls", term("solve", term("gFocus", term("cIntClause", v("Head"), v("Body")), v("Target")), v("G"), NIL, v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("unifyAtom", v("Head"), v("Target"), v("S"), v("Sup")), term("k-clause-unified", v("Body"), v("G"), NIL, v("Cont"), v("Lvl"), v("Sup")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "focus-int-clause-nonempty",
    term("ls", term("solve", term("gFocus", term("cIntClause", v("Head"), v("Body")), v("Target")), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), term("kTop"), v("F"), v("P"), v("Ans")),
    term("ls", term("nextBranch"), term("kTop"), v("F"), v("P"), v("Ans")),
  ),

  // =========================================================================
  // 8. First-order unification + occurs check + eigenconstant level check
  // =========================================================================
  rl(
    "unify-atom",
    term("ls", term("unifyAtom", term("gAtom", v("P1"), v("A1")), term("gAtom", v("P2"), v("A2")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("P1"), v("P2")), term("k-ua-pred", v("A1"), v("A2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "ua-pred-ok",
    term("ls", term("bool", true), term("k-ua-pred", v("A1"), v("A2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("unifyList", v("A1"), v("A2"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "ua-pred-fail",
    term("ls", term("bool", false), term("k-ua-pred", v("A1"), v("A2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-list-nil",
    term("ls", term("unifyList", NIL, NIL, v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("uOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-list-cons",
    term("ls", term("unifyList", term("cons", v("H1"), v("T1")), term("cons", v("H2"), v("T2")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("unify", v("H1"), v("H2"), v("S"), v("Sup")), term("k-ul-tail", v("T1"), v("T2"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-list-other",
    term("ls", term("unifyList", v("L1"), v("L2"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("uFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "ul-tail-ok",
    term("ls", term("uOk", v("S"), v("Sup")), term("k-ul-tail", v("T1"), v("T2"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("unifyList", v("T1"), v("T2"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "ul-tail-fail",
    term("ls", term("uFail"), term("k-ul-tail", v("T1"), v("T2"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // Dereference a term in substitution S
  rl(
    "deref-var",
    term("ls", term("deref", term("lVar", v("Id"), v("Lvl")), v("S")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("sLookup", v("Id"), v("S")), term("k-deref", term("lVar", v("Id"), v("Lvl")), v("S"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "deref-nonvar",
    term("ls", term("deref", v("T"), v("S")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("dVal", v("T")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "deref-found",
    term("ls", term("sFound", v("Val")), term("k-deref", v("Orig"), v("S"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("deref", v("Val"), v("S")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "deref-missing",
    term("ls", term("sMissing"), term("k-deref", v("Orig"), v("S"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("dVal", v("Orig")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "slookup-nil",
    term("ls", term("sLookup", v("Id"), NIL), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("sMissing"), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "slookup-cons",
    term("ls", term("sLookup", v("Id"), term("cons", term("sBind", v("Key"), v("Val")), v("Rest"))), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqNat", v("Id"), v("Key")), term("k-slookup", v("Id"), v("Val"), v("Rest"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "slookup-hit",
    term("ls", term("bool", true), term("k-slookup", v("Id"), v("Val"), v("Rest"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("sFound", v("Val")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "slookup-miss",
    term("ls", term("bool", false), term("k-slookup", v("Id"), v("Val"), v("Rest"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("sLookup", v("Id"), v("Rest")), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // unify(T1, T2, S) -> deref both sides first
  rl(
    "unify-start",
    term("ls", term("unify", v("T1"), v("T2"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("deref", v("T1"), v("S")), term("k-u-d1", v("T2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-d1",
    term("ls", term("dVal", v("D1")), term("k-u-d1", v("T2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("deref", v("T2"), v("S")), term("k-u-d2", v("D1"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-d2",
    term("ls", term("dVal", v("D2")), term("k-u-d2", v("D1"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("unifyD", v("D1"), v("D2"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // unifyD cases
  rl(
    "unify-var-var",
    term("ls", term("unifyD", term("lVar", v("Id1"), v("L1")), term("lVar", v("Id2"), v("L2")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqNat", v("Id1"), v("Id2")), term("k-uvv-eq", v("Id1"), v("L1"), v("Id2"), v("L2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "uvv-same",
    term("ls", term("bool", true), term("k-uvv-eq", v("Id1"), v("L1"), v("Id2"), v("L2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "uvv-diff",
    term("ls", term("bool", false), term("k-uvv-eq", v("Id1"), v("L1"), v("Id2"), v("L2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    // Keep the lower-level variable as representative to prevent indirect eigenconstant escape!
    term("ls", term("leNat", v("L1"), v("L2")), term("k-uvv-le", v("Id1"), v("L1"), v("Id2"), v("L2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "uvv-l1-le-l2",
    term("ls", term("bool", true), term("k-uvv-le", v("Id1"), v("L1"), v("Id2"), v("L2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uOk", term("cons", term("sBind", v("Id2"), term("lVar", v("Id1"), v("L1"))), v("S")), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "uvv-l2-lt-l1",
    term("ls", term("bool", false), term("k-uvv-le", v("Id1"), v("L1"), v("Id2"), v("L2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uOk", term("cons", term("sBind", v("Id1"), term("lVar", v("Id2"), v("L2"))), v("S")), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // Variable vs non-variable: occurs check + eigenconstant level check
  rl(
    "unify-var-left",
    term("ls", term("unifyD", term("lVar", v("Id"), v("VLvl")), v("T"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bindVar", v("Id"), v("VLvl"), v("T"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-var-right",
    term("ls", term("unifyD", v("T"), term("lVar", v("Id"), v("VLvl")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("bindVar", v("Id"), v("VLvl"), v("T"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "bind-var-start",
    term("ls", term("bindVar", v("Id"), v("VLvl"), v("T"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("checkTerm", v("Id"), v("VLvl"), v("T"), v("S"), v("Sup")), term("k-bind-checked", v("Id"), v("T"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "bind-checked-ok",
    term("ls", term("chkOk", v("S2"), v("Sup")), term("k-bind-checked", v("Id"), v("T"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uOk", term("cons", term("sBind", v("Id"), v("T")), v("S2")), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "bind-checked-fail",
    term("ls", term("chkFail"), term("k-bind-checked", v("Id"), v("T"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // checkTerm(TargetId, MaxLvl, Term, S) -> chkOk(S') | chkFail
  // Verifies: (1) TargetId does not occur, (2) all rigids have rLvl <= MaxLvl,
  // (3) any lVar with higher level is lowered by binding to a proxy level-capped var?
  // Simpler & exact: lower any lVar(OtherId, OtherLvl > MaxLvl) by checking via deref & re-binding?
  // Note: for ground/rigid terms inside fun, recursive check handles all nested rigids and vars!
  rl(
    "chk-start",
    term("ls", term("checkTerm", v("Tid"), v("MaxL"), v("T"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("deref", v("T"), v("S")), term("k-chk-d", v("Tid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-const",
    term("ls", term("dVal", term("lConst", v("C"))), term("k-chk-d", v("Tid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-rigid",
    term("ls", term("dVal", term("lRigid", v("Rid"), v("RLvl"))), term("k-chk-d", v("Tid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("leNat", v("RLvl"), v("MaxL")), term("k-chk-rigid", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-rigid-ok",
    term("ls", term("bool", true), term("k-chk-rigid", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-rigid-fail",
    term("ls", term("bool", false), term("k-chk-rigid", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-var",
    term("ls", term("dVal", term("lVar", v("Oid"), v("OLvl"))), term("k-chk-d", v("Tid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("eqNat", v("Tid"), v("Oid")), term("k-chk-var-occ", v("Oid"), v("OLvl"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-var-occurs",
    term("ls", term("bool", true), term("k-chk-var-occ", v("Oid"), v("OLvl"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-var-no-occ",
    term("ls", term("bool", false), term("k-chk-var-occ", v("Oid"), v("OLvl"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("leNat", v("OLvl"), v("MaxL")), term("k-chk-var-lvl", v("Oid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-var-lvl-ok",
    term("ls", term("bool", true), term("k-chk-var-lvl", v("Oid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  // A higher-level variable inside the term is bound to a fresh variable at MaxL, so it can no longer take an
  // eigenconstant created after the variable being bound.
  rl(
    "chk-var-lower",
    term("ls", term("bool", false), term("k-chk-var-lvl", v("Oid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkOk", term("cons", term("sBind", v("Oid"), term("lVar", v("Sup"), v("MaxL"))), v("S")), term("succ", v("Sup"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-fun",
    term("ls", term("dVal", term("lFun", v("Fn"), v("Args"))), term("k-chk-d", v("Tid"), v("MaxL"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("checkList", v("Tid"), v("MaxL"), v("Args"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-list-nil",
    term("ls", term("checkList", v("Tid"), v("MaxL"), NIL, v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("chkOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-list-cons",
    term("ls", term("checkList", v("Tid"), v("MaxL"), term("cons", v("H"), v("T")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("checkTerm", v("Tid"), v("MaxL"), v("H"), v("S"), v("Sup")), term("k-chk-tail", v("Tid"), v("MaxL"), v("T"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-tail-ok",
    term("ls", term("chkOk", v("S"), v("Sup")), term("k-chk-tail", v("Tid"), v("MaxL"), v("T"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("checkList", v("Tid"), v("MaxL"), v("T"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "chk-tail-fail",
    term("ls", term("chkFail"), term("k-chk-tail", v("Tid"), v("MaxL"), v("T"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("chkFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // Constants, rigids, functions
  rl(
    "unify-const",
    term("ls", term("unifyD", term("lConst", v("A")), term("lConst", v("B")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("A"), v("B")), term("k-u-bool", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-rigid",
    term("ls", term("unifyD", term("lRigid", v("Id1"), v("L1")), term("lRigid", v("Id2"), v("L2")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqNat", v("Id1"), v("Id2")), term("k-u-bool", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "u-bool-ok",
    term("ls", term("bool", true), term("k-u-bool", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uOk", v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "u-bool-fail",
    term("ls", term("bool", false), term("k-u-bool", v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("uFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-fun",
    term("ls", term("unifyD", term("lFun", v("F1"), v("A1")), term("lFun", v("F2"), v("A2")), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("F1"), v("F2")), term("k-ua-pred", v("A1"), v("A2"), v("S"), v("Sup"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "unify-other",
    term("ls", term("unifyD", v("T1"), v("T2"), v("S"), v("Sup")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("uFail"), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // =========================================================================
  // 9. Bound variable substitution (for forall, exists, cForall)
  // =========================================================================
  rl(
    "sb-term-bvar",
    term("ls", term("substBVarTerm", term("lBVar", v("Name")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("Name"), v("Var")), term("k-sb-bvar", v("Name"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-bvar-hit",
    term("ls", term("bool", true), term("k-sb-bvar", v("Name"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("termVal", v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-bvar-miss",
    term("ls", term("bool", false), term("k-sb-bvar", v("Name"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("termVal", term("lBVar", v("Name"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-term-fun",
    term("ls", term("substBVarTerm", term("lFun", v("Fn"), v("Args")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarList", v("Args"), v("Var"), v("Rep")), term("k-sb-fun", v("Fn"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-fun-done",
    term("ls", term("list", v("NewArgs")), term("k-sb-fun", v("Fn"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("termVal", term("lFun", v("Fn"), v("NewArgs"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-term-other",
    term("ls", term("substBVarTerm", v("T"), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("termVal", v("T")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-list-nil",
    term("ls", term("substBVarList", NIL, v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("list", NIL), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-list-cons",
    term("ls", term("substBVarList", term("cons", v("H"), v("T")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarTerm", v("H"), v("Var"), v("Rep")), term("k-sb-ltail", v("T"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-list-head",
    term("ls", term("termVal", v("NewH")), term("k-sb-ltail", v("T"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarList", v("T"), v("Var"), v("Rep")), term("k-sb-ljoin", v("NewH"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-list-join",
    term("ls", term("list", v("NewT")), term("k-sb-ljoin", v("NewH"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("list", term("cons", v("NewH"), v("NewT"))), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // substBVarGoal
  rl(
    "sb-goal-atom",
    term("ls", term("substBVarGoal", term("gAtom", v("Pred"), v("Args")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarList", v("Args"), v("Var"), v("Rep")), term("k-sb-gatom", v("Pred"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-gatom-done",
    term("ls", term("list", v("NewArgs")), term("k-sb-gatom", v("Pred"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gAtom", v("Pred"), v("NewArgs"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-one",
    term("ls", term("substBVarGoal", term("gOne"), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gOne")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-top",
    term("ls", term("substBVarGoal", term("gTop"), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gTop")), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-bang",
    term("ls", term("substBVarGoal", term("gBang", v("A")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("A"), v("Var"), v("Rep")), term("k-sb-gbang", v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-gbang-done",
    term("ls", term("goalVal", v("NA")), term("k-sb-gbang", v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gBang", v("NA"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-tensor",
    term("ls", term("substBVarGoal", term("gTensor", v("A"), v("B")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("A"), v("Var"), v("Rep")), term("k-sb-bin1", "gTensor", v("B"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-with",
    term("ls", term("substBVarGoal", term("gWith", v("A"), v("B")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("A"), v("Var"), v("Rep")), term("k-sb-bin1", "gWith", v("B"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-plus",
    term("ls", term("substBVarGoal", term("gPlus", v("A"), v("B")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("A"), v("Var"), v("Rep")), term("k-sb-bin1", "gPlus", v("B"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-bin1-done",
    term("ls", term("goalVal", v("NA")), term("k-sb-bin1", v("Op"), v("B"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("B"), v("Var"), v("Rep")), term("k-sb-bin2", v("Op"), v("NA"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-bin2-tensor",
    term("ls", term("goalVal", v("NB")), term("k-sb-bin2", "gTensor", v("NA"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gTensor", v("NA"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-bin2-with",
    term("ls", term("goalVal", v("NB")), term("k-sb-bin2", "gWith", v("NA"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gWith", v("NA"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-bin2-plus",
    term("ls", term("goalVal", v("NB")), term("k-sb-bin2", "gPlus", v("NA"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gPlus", v("NA"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-lin-imp",
    term("ls", term("substBVarGoal", term("gLinImp", v("D"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("D"), v("Var"), v("Rep")), term("k-sb-imp1", "gLinImp", v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-int-imp",
    term("ls", term("substBVarGoal", term("gIntImp", v("R"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("R"), v("Var"), v("Rep")), term("k-sb-imp1", "gIntImp", v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-imp1-done",
    term("ls", term("clauseVal", v("ND")), term("k-sb-imp1", v("Op"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("Body"), v("Var"), v("Rep")), term("k-sb-imp2", v("Op"), v("ND"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-imp2-lin",
    term("ls", term("goalVal", v("NB")), term("k-sb-imp2", "gLinImp", v("ND"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gLinImp", v("ND"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-imp2-int",
    term("ls", term("goalVal", v("NB")), term("k-sb-imp2", "gIntImp", v("ND"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gIntImp", v("ND"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-forall",
    term("ls", term("substBVarGoal", term("gForall", v("BV"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("BV"), v("Var")), term("k-sb-q", "gForall", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-goal-exists",
    term("ls", term("substBVarGoal", term("gExists", v("BV"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("BV"), v("Var")), term("k-sb-q", "gExists", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-q-shadow-forall",
    term("ls", term("bool", true), term("k-sb-q", "gForall", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gForall", v("BV"), v("Body"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-q-shadow-exists",
    term("ls", term("bool", true), term("k-sb-q", "gExists", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gExists", v("BV"), v("Body"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-q-descend",
    term("ls", term("bool", false), term("k-sb-q", v("Op"), v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("Body"), v("Var"), v("Rep")), term("k-sb-q-done", v("Op"), v("BV"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-q-done-forall",
    term("ls", term("goalVal", v("NB")), term("k-sb-q-done", "gForall", v("BV"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gForall", v("BV"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-q-done-exists",
    term("ls", term("goalVal", v("NB")), term("k-sb-q-done", "gExists", v("BV"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("goalVal", term("gExists", v("BV"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),

  // substBVarClause
  rl(
    "sb-cl-fact",
    term("ls", term("substBVarClause", term("cFact", v("Head")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("Head"), v("Var"), v("Rep")), term("k-sb-cfact", v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cfact-done",
    term("ls", term("goalVal", v("NH")), term("k-sb-cfact", v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cFact", v("NH"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cl-clause",
    term("ls", term("substBVarClause", term("cClause", v("Head"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("Head"), v("Var"), v("Rep")), term("k-sb-ccl1", "cClause", v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cl-intclause",
    term("ls", term("substBVarClause", term("cIntClause", v("Head"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("Head"), v("Var"), v("Rep")), term("k-sb-ccl1", "cIntClause", v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-ccl1-done",
    term("ls", term("goalVal", v("NH")), term("k-sb-ccl1", v("Op"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarGoal", v("Body"), v("Var"), v("Rep")), term("k-sb-ccl2", v("Op"), v("NH"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-ccl2-clause",
    term("ls", term("goalVal", v("NB")), term("k-sb-ccl2", "cClause", v("NH"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cClause", v("NH"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-ccl2-intclause",
    term("ls", term("goalVal", v("NB")), term("k-sb-ccl2", "cIntClause", v("NH"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cIntClause", v("NH"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cl-with",
    term("ls", term("substBVarClause", term("cWith", v("D1"), v("D2")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("D1"), v("Var"), v("Rep")), term("k-sb-cbin1", "cWith", v("D2"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cl-tensor",
    term("ls", term("substBVarClause", term("cTensor", v("D1"), v("D2")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("D1"), v("Var"), v("Rep")), term("k-sb-cbin1", "cTensor", v("D2"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cbin1-done",
    term("ls", term("clauseVal", v("N1")), term("k-sb-cbin1", v("Op"), v("D2"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("D2"), v("Var"), v("Rep")), term("k-sb-cbin2", v("Op"), v("N1"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cbin2-with",
    term("ls", term("clauseVal", v("N2")), term("k-sb-cbin2", "cWith", v("N1"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cWith", v("N1"), v("N2"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cbin2-tensor",
    term("ls", term("clauseVal", v("N2")), term("k-sb-cbin2", "cTensor", v("N1"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cTensor", v("N1"), v("N2"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cl-bang",
    term("ls", term("substBVarClause", term("cBang", v("R")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("R"), v("Var"), v("Rep")), term("k-sb-cbang", v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cbang-done",
    term("ls", term("clauseVal", v("NR")), term("k-sb-cbang", v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cBang", v("NR"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cl-forall",
    term("ls", term("substBVarClause", term("cForall", v("BV"), v("Body")), v("Var"), v("Rep")), v("K"), v("F"), v("P"), v("Ans")),
    term("ls", term("eqAtom", v("BV"), v("Var")), term("k-sb-cf", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cf-shadow",
    term("ls", term("bool", true), term("k-sb-cf", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cForall", v("BV"), v("Body"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cf-descend",
    term("ls", term("bool", false), term("k-sb-cf", v("BV"), v("Body"), v("Var"), v("Rep"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("substBVarClause", v("Body"), v("Var"), v("Rep")), term("k-sb-cf-done", v("BV"), v("K")), v("F"), v("P"), v("Ans")),
  ),
  rl(
    "sb-cf-done",
    term("ls", term("clauseVal", v("NB")), term("k-sb-cf-done", v("BV"), v("K")), v("F"), v("P"), v("Ans")),
    term("ls", term("clauseVal", term("cForall", v("BV"), v("NB"))), v("K"), v("F"), v("P"), v("Ans")),
  ),
];
