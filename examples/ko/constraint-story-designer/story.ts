import Behavon, {
  type BagTerm,
  type CompoundTerm,
  type MachineMeta,
  type MachineTraceEntry,
  type Model,
  type RuleTerm,
  type Signal,
  type SnapshotRootId,
  type Term,
  bag,
  crl,
  metaAddRule,
  metaDelRule,
  metaSeq,
  q,
  rl,
  term,
  v,
} from "behavon";

export const domains = {
  goal: ["escape", "expose"],
  method: ["stealth", "bargain", "confront"],
  ending: ["escaped", "revealed"],
} as const;

export type Field = keyof typeof domains;
export type Selection = Partial<Record<Field, string>>;
export type DesignMode = "free" | "tragic" | "optimistic";

export interface Relation {
  readonly left: Field;
  readonly right: Field;
  readonly allowed: readonly (readonly [string, string])[];
}

export const baseConstraints: readonly Relation[] = [
  {
    left: "goal",
    right: "method",
    allowed: [
      ["escape", "stealth"],
      ["escape", "bargain"],
      ["expose", "bargain"],
      ["expose", "confront"],
    ],
  },
  {
    left: "method",
    right: "ending",
    allowed: [
      ["stealth", "escaped"],
      ["bargain", "escaped"],
      ["bargain", "revealed"],
      ["confront", "revealed"],
    ],
  },
];

export const fields: readonly Field[] = ["goal", "method", "ending"];

export const domainTerm = (field: Field, values: readonly string[]): CompoundTerm =>
  term("domain", field, bag(...values));

export function initialTerm(selected: Selection = {}): BagTerm {
  return bag(
    ...fields.map((field) => {
      const allowed: readonly string[] = domains[field];
      const chosen = selected[field];
      if (chosen !== undefined && !allowed.includes(chosen)) {
        throw new Error(`Invalid selection: ${field}=${chosen}`);
      }
      return domainTerm(field, chosen === undefined ? allowed : [chosen]);
    }),
  );
}

function subsets(values: readonly string[]): string[][] {
  return values.reduce<string[][]>(
    (sets, value) => [...sets, ...sets.map((set) => [...set, value])],
    [[]],
  );
}

export function compileConstraints(relations: readonly Relation[]): RuleTerm[] {
  const rules: RuleTerm[] = [];

  function compileDirection(
    left: Field,
    right: Field,
    allowed: readonly (readonly [string, string])[],
  ): void {
    for (const leftValues of subsets(domains[left])) {
      for (const rightValues of subsets(domains[right])) {
        const next = leftValues.filter((x) =>
          rightValues.some((y) => allowed.some(([u, w]) => x === u && y === w)),
        );
        if (next.length === leftValues.length) continue;

        rules.push(
          rl(
            `prune:${left}:${right}:${rules.length}`,
            bag(domainTerm(left, leftValues), domainTerm(right, rightValues)),
            bag(domainTerm(left, next), domainTerm(right, rightValues)),
          ),
        );
      }
    }
  }

  for (const { left, right, allowed } of relations) {
    compileDirection(left, right, allowed);
    compileDirection(
      right,
      left,
      allowed.map(([a, b]) => [b, a] as const),
    );
  }
  return rules;
}

// Reflective genre constraints toggled at runtime by ModePolicyMachine.
// Using crl keeps each genre constraint to a small, predictable set of labels.
const tragicEndingRule = crl(
  "genre:tragic",
  term("domain", "ending", bag("escaped", v("Rest"))),
  term("domain", "ending", bag(v("Rest"))),
  () => true,
);
const tragicEndingSingleRule = rl(
  "genre:tragic-single",
  term("domain", "ending", bag("escaped")),
  term("domain", "ending", bag()),
);

const optimisticMethodRule = crl(
  "genre:optimistic",
  term("domain", "method", bag("confront", v("Rest"))),
  term("domain", "method", bag(v("Rest"))),
  () => true,
);
const optimisticMethodSingleRule = rl(
  "genre:optimistic-single",
  term("domain", "method", bag("confront")),
  term("domain", "method", bag()),
);

export const StoryMachine = Behavon.createMachine({
  name: "constraint-story-designer",
  initial: initialTerm(),
  rules: compileConstraints(baseConstraints),
});

// Meta-level machine that tracks the active mode and swaps genre rules in the story machine.
const ModePolicyMachine = Behavon.createMachine({
  name: "story-mode-policy",
  initial: term("state", "free"),
  rules: [
    rl(
      "to-free-from-tragic",
      term("transition", "tragic", "free"),
      term(
        "done",
        "free",
        metaSeq(
          metaDelRule("story", "genre:tragic"),
          metaDelRule("story", "genre:tragic-single"),
        ),
      ),
    ),
    rl(
      "to-free-from-optimistic",
      term("transition", "optimistic", "free"),
      term(
        "done",
        "free",
        metaSeq(
          metaDelRule("story", "genre:optimistic"),
          metaDelRule("story", "genre:optimistic-single"),
        ),
      ),
    ),
    rl(
      "to-tragic-from-free",
      term("transition", "free", "tragic"),
      term(
        "done",
        "tragic",
        metaSeq(
          metaAddRule("story", q(tragicEndingRule)),
          metaAddRule("story", q(tragicEndingSingleRule)),
        ),
      ),
    ),
    rl(
      "to-tragic-from-optimistic",
      term("transition", "optimistic", "tragic"),
      term(
        "done",
        "tragic",
        metaSeq(
          metaDelRule("story", "genre:optimistic"),
          metaDelRule("story", "genre:optimistic-single"),
          metaAddRule("story", q(tragicEndingRule)),
          metaAddRule("story", q(tragicEndingSingleRule)),
        ),
      ),
    ),
    rl(
      "to-optimistic-from-free",
      term("transition", "free", "optimistic"),
      term(
        "done",
        "optimistic",
        metaSeq(
          metaAddRule("story", q(optimisticMethodRule)),
          metaAddRule("story", q(optimisticMethodSingleRule)),
        ),
      ),
    ),
    rl(
      "to-optimistic-from-tragic",
      term("transition", "tragic", "optimistic"),
      term(
        "done",
        "optimistic",
        metaSeq(
          metaDelRule("story", "genre:tragic"),
          metaDelRule("story", "genre:tragic-single"),
          metaAddRule("story", q(optimisticMethodRule)),
          metaAddRule("story", q(optimisticMethodSingleRule)),
        ),
      ),
    ),
    rl("finish-mode", term("done", v("Next"), v("Result")), term("state", v("Next"))),
  ],
});

function isCompound(node: Term): node is CompoundTerm {
  return typeof node === "object" && node !== null && "op" in node && "args" in node;
}

function isBag(node: Term): node is BagTerm {
  return typeof node === "object" && node !== null && "op" in node && node.op === "__bag__" && "items" in node;
}

export function readDomains(root: Term): Record<Field, readonly string[]> {
  const result: Record<Field, string[]> = {
    goal: [],
    method: [],
    ending: [],
  };
  if (!isBag(root)) return result;
  for (const entry of root.items) {
    if (!isCompound(entry) || entry.op !== "domain" || entry.args.length !== 2) continue;
    const [field, values] = entry.args;
    if (typeof field !== "string" || !(field in result) || !isBag(values)) continue;
    const allowed: readonly string[] = domains[field as Field];
    const present = new Set(values.items.filter((item): item is string => typeof item === "string"));
    result[field as Field] = allowed.filter((value) => present.has(value));
  }
  return result;
}

function readMode(meta: MachineMeta): DesignMode {
  const current = meta.term;
  if (isCompound(current) && current.op === "state" && typeof current.args[0] === "string") {
    return current.args[0] as DesignMode;
  }
  return "free";
}

function formatTrace(entries: readonly MachineTraceEntry[]): string[] {
  const lines: string[] = [];
  for (const entry of entries) {
    if (entry.kind === "transition") {
      lines.push(`apply: ${entry.ruleLabel}`);
    } else if (entry.kind === "rule-added" || entry.kind === "rule-removed") {
      lines.push(`${entry.kind}: ${entry.label}`);
    }
  }
  return lines;
}

export type FieldStatus = "open" | "selected" | "forced" | "conflict";

export interface FieldView {
  readonly available: readonly string[];
  readonly selected: string | undefined;
  readonly forced: string | undefined;
  readonly status: FieldStatus;
}

export interface StoryDesignerView {
  readonly mode: DesignMode;
  readonly fields: Readonly<Record<Field, FieldView>>;
  readonly conflict: boolean;
  readonly activeGenreRules: readonly string[];
  readonly trace: readonly string[];
}

export interface StoryDesignerPort {
  view: SnapshotRootId<StoryDesignerView>;
  select: Signal<readonly [field: Field, value: string]>;
  clear: Signal<readonly [field: Field]>;
  setSelection: Signal<readonly [selection: Selection]>;
  setMode: Signal<readonly [mode: DesignMode]>;
  reset: Signal;
}

const storyDesignerPort = Behavon.createPort<StoryDesignerPort>({
  view: Behavon.SnapshotType(),
  select: Behavon.SignalType(),
  clear: Behavon.SignalType(),
  setSelection: Behavon.SignalType(),
  setMode: Behavon.SignalType(),
  reset: Behavon.SignalType(),
});

function buildView(
  storyMeta: MachineMeta,
  modeMeta: MachineMeta,
  selected: Selection,
  traceEntries: readonly MachineTraceEntry[],
): StoryDesignerView {
  const currentDomains = readDomains(storyMeta.term);
  const fieldViews = {} as Record<Field, FieldView>;
  let conflict = false;

  for (const field of fields) {
    const available = currentDomains[field];
    const explicit = selected[field];
    const isEmpty = available.length === 0;
    if (isEmpty) conflict = true;
    const forced = explicit === undefined && available.length === 1 ? available[0] : undefined;
    const status: FieldStatus = isEmpty
      ? "conflict"
      : explicit !== undefined
        ? "selected"
        : forced !== undefined
          ? "forced"
          : "open";
    fieldViews[field] = { available, selected: explicit, forced, status };
  }

  return {
    mode: readMode(modeMeta),
    fields: fieldViews,
    conflict,
    activeGenreRules: storyMeta.rules
      .map((rule) => String(rule.args[0]))
      .filter((label) => label.startsWith("genre:")),
    trace: formatTrace(traceEntries),
  };
}

export const StoryDesigner: Model<undefined, undefined, StoryDesignerPort> = () => {
  const viewId = Behavon.useExport(storyDesignerPort, "view");
  const [selected, setSelected] = Behavon.useState<Selection>({});
  const selectedRef = Behavon.useMutable<Selection>({});

  const [storyMeta, storyMachine] = Behavon.useMachine(StoryMachine, undefined, {
    notify: "manual",
    trace: { limit: 200 },
  });
  const storyRef = Behavon.useMemo(() => [storyMachine.get, storyMachine] as const, [storyMachine]);
  const [modeMeta, modeMachine] = Behavon.useMachine(ModePolicyMachine, undefined, {
    modules: { story: storyRef },
  });

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(buildView(storyMeta, modeMeta, selected, storyMachine.trace.read()));
  }, [storyMeta, modeMeta, selected, storyMachine, publish]);

  const propagate = Behavon.useCallback(
    (nextSelection: Selection) => {
      const term = initialTerm(nextSelection);
      selectedRef.set(nextSelection);
      setSelected(nextSelection);
      storyMachine.replaceTerm(term);
      const result = storyMachine.rewrite(100);
      if (result.status !== "stuck") {
        throw new Error("Constraint propagation limit reached");
      }
      storyMachine.publish();
    },
    [selectedRef, setSelected, storyMachine],
  );

  const select = Behavon.useCallback(
    (field: Field, value: string) => {
      propagate({ ...selectedRef.get(), [field]: value });
    },
    [propagate, selectedRef],
  );
  Behavon.useSignal(storyDesignerPort, "select", select);
  Behavon.useExport(storyDesignerPort, "select");

  const clear = Behavon.useCallback(
    (field: Field) => {
      const next: Selection = { ...selectedRef.get() };
      delete next[field];
      propagate(next);
    },
    [propagate, selectedRef],
  );
  Behavon.useSignal(storyDesignerPort, "clear", clear);
  Behavon.useExport(storyDesignerPort, "clear");

  const setSelection = Behavon.useCallback(
    (selection: Selection) => {
      propagate({ ...selection });
    },
    [propagate],
  );
  Behavon.useSignal(storyDesignerPort, "setSelection", setSelection);
  Behavon.useExport(storyDesignerPort, "setSelection");

  const setMode = Behavon.useCallback(
    (nextMode: DesignMode) => {
      const currentMode = readMode(modeMachine.get());
      if (currentMode === nextMode) return;
      modeMachine.replaceTerm(term("transition", currentMode, nextMode));
      const result = modeMachine.rewrite(10);
      if (result.status !== "stuck") {
        throw new Error("Mode transition limit reached");
      }
      // Rule changes do not trigger rewriting automatically: re-propagate with current selections.
      propagate(selectedRef.get());
    },
    [modeMachine, propagate, selectedRef],
  );
  Behavon.useSignal(storyDesignerPort, "setMode", setMode);
  Behavon.useExport(storyDesignerPort, "setMode");

  const reset = Behavon.useCallback(() => {
    propagate({});
  }, [propagate]);
  Behavon.useSignal(storyDesignerPort, "reset", reset);
  Behavon.useExport(storyDesignerPort, "reset");

  return undefined;
};
