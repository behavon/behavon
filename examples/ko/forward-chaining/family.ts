import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, bag, crl, term, v } from "behavon";

export type ParentFact = readonly [parent: string, child: string];

export interface FamilyView {
  /** Every fact, given or derived, as text. Sorted so the screen is stable. */
  readonly facts: readonly string[];
}

export interface FamilyPort {
  view: SnapshotRootId<FamilyView>;
  addParent: Signal<[parent: string, child: string]>;
  infer: Signal;
}

const familyPort = Behavon.createPort<FamilyPort>({
  view: Behavon.SnapshotType(),
  addParent: Behavon.SignalType(),
  infer: Behavon.SignalType(),
});

const parent = (older: Term, younger: Term) => term("parent", older, younger);
const ancestor = (older: Term, younger: Term) => term("ancestor", older, younger);

function itemsOf(value: Term | undefined): readonly Term[] {
  if (value === undefined) return [];
  return typeof value === "object" && value !== null && "items" in value ? value.items : [value];
}

function hasAncestor(facts: Term | undefined, older: Term | undefined, younger: Term | undefined): boolean {
  return itemsOf(facts).some((fact) => (
    typeof fact === "object" && fact !== null && "args" in fact
      && fact.op === "ancestor" && fact.args[0] === older && fact.args[1] === younger
  ));
}

// The facts are a bag inside kb(...). A bag inside a term is matched as a whole,
// so v("Rest") receives every fact the rule did not name, and the condition can look for a fact that is already there.
// A rule keeps the facts it used and adds the new one. Without the condition it would add the same fact forever.
const FamilyMachine = Behavon.createMachine<readonly ParentFact[]>({
  name: "FAMILY",
  // "facts" is a marker that is always there, so Rest is never empty.
  initial: (parents) => term("kb", bag("facts", ...parents.map(([older, younger]) => parent(older, younger)))),
  rules: [
    // A parent is an ancestor.
    crl(
      "ancestor-base",
      term("kb", bag(parent(v("X"), v("Y")), v("Rest"))),
      term("kb", bag(parent(v("X"), v("Y")), ancestor(v("X"), v("Y")), v("Rest"))),
      (b) => !hasAncestor(b.get("Rest"), b.get("X"), b.get("Y")),
    ),
    // An ancestor of a parent is an ancestor.
    crl(
      "ancestor-step",
      term("kb", bag(ancestor(v("X"), v("Y")), parent(v("Y"), v("Z")), v("Rest"))),
      term("kb", bag(ancestor(v("X"), v("Y")), parent(v("Y"), v("Z")), ancestor(v("X"), v("Z")), v("Rest"))),
      (b) => !hasAncestor(b.get("Rest"), b.get("X"), b.get("Z")),
    ),
  ],
});

function factsOf(state: Term): readonly Term[] {
  return typeof state === "object" && state !== null && "args" in state ? itemsOf(state.args[0]) : [];
}

/** Derives every ancestor from parent facts by applying two rules until neither adds anything new. */
export const Family: Model<readonly ParentFact[], undefined, FamilyPort> = (parents) => {
  const viewId = Behavon.useExport(familyPort, "view");
  const [state, machine] = Behavon.useMachine(FamilyMachine, parents);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    const facts: string[] = [];
    for (const fact of factsOf(state.term)) {
      if (typeof fact === "object" && fact !== null && "args" in fact) {
        facts.push(`${fact.op}(${String(fact.args[0])}, ${String(fact.args[1])})`);
      }
    }
    publish({ facts: facts.sort() });
  }, [state, publish]);

  const addParent = Behavon.useCallback((older: string, younger: string) => {
    machine.replaceTerm(term("kb", bag(...factsOf(machine.get().term), parent(older, younger))));
  }, [machine]);
  Behavon.useSignal(familyPort, "addParent", addParent);
  Behavon.useExport(familyPort, "addParent");

  // Stops when no rule has anything new to add.
  const infer = Behavon.useCallback(() => {
    machine.rewrite(1000);
  }, [machine]);
  Behavon.useSignal(familyPort, "infer", infer);
  Behavon.useExport(familyPort, "infer");

  return undefined;
};
