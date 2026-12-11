import Behavon, {
  type CompoundTerm,
  type MachineMeta,
  type MachineTraceEntry,
  type Model,
  type RuleTerm,
  type Signal,
  type SnapshotRootId,
  type Term,
  rl,
  term,
  v,
} from "behavon";
import { NIL, arrayFromList, listFromArray } from "../rule-compiler/encoding";

export const INITIAL_STAGES = ["order", "pay", "ship"] as const;

/**
 * Pure `rl` workflow policy & rule-plan compiler.
 * State tag: `wf(cmd, k)` (root-only).
 * Validates stage insertion/removal against the current stages list and the active stage,
 * then compiles the resulting list of edge transition descriptors `edge(from, to)`.
 */
export const workflowCompilerRules: readonly RuleTerm[] = [
  // --- Equality helper (root-only ordered match) ---
  rl(
    "wf-eq-same",
    term("wf", term("eq", v("A"), v("A")), v("K")),
    term("wf", term("bool", true), v("K")),
  ),
  rl(
    "wf-eq-diff",
    term("wf", term("eq", v("A"), v("B")), v("K")),
    term("wf", term("bool", false), v("K")),
  ),

  // --- List membership ---
  rl(
    "wf-mem-nil",
    term("wf", term("mem", v("X"), NIL), v("K")),
    term("wf", term("bool", false), v("K")),
  ),
  rl(
    "wf-mem-cons",
    term("wf", term("mem", v("X"), term("cons", v("H"), v("T"))), v("K")),
    term("wf", term("eq", v("X"), v("H")), term("k-mem", v("X"), v("T"), v("K"))),
  ),
  rl(
    "wf-mem-hit",
    term("wf", term("bool", true), term("k-mem", v("X"), v("T"), v("K"))),
    term("wf", term("bool", true), v("K")),
  ),
  rl(
    "wf-mem-miss",
    term("wf", term("bool", false), term("k-mem", v("X"), v("T"), v("K"))),
    term("wf", term("mem", v("X"), v("T")), v("K")),
  ),

  // --- List reverse-append ---
  rl(
    "wf-rev-nil",
    term("wf", term("revApp", NIL, v("Acc")), v("K")),
    term("wf", term("list", v("Acc")), v("K")),
  ),
  rl(
    "wf-rev-cons",
    term("wf", term("revApp", term("cons", v("H"), v("T")), v("Acc")), v("K")),
    term("wf", term("revApp", v("T"), term("cons", v("H"), v("Acc"))), v("K")),
  ),

  // --- Suffix strictly after active stage: afterActive(Active, Stages) ---
  rl(
    "wf-after-nil",
    term("wf", term("afterActive", v("Active"), NIL), v("K")),
    term("wf", term("list", NIL), v("K")),
  ),
  rl(
    "wf-after-cons",
    term("wf", term("afterActive", v("Active"), term("cons", v("H"), v("T"))), v("K")),
    term("wf", term("eq", v("Active"), v("H")), term("k-after", v("Active"), v("T"), v("K"))),
  ),
  rl(
    "wf-after-hit",
    term("wf", term("bool", true), term("k-after", v("Active"), v("T"), v("K"))),
    term("wf", term("list", v("T")), v("K")),
  ),
  rl(
    "wf-after-miss",
    term("wf", term("bool", false), term("k-after", v("Active"), v("T"), v("K"))),
    term("wf", term("afterActive", v("Active"), v("T")), v("K")),
  ),

  // --- Compile adjacent edges from stage list: compileEdges(Stages) -> list(edges) ---
  rl(
    "wf-edges-nil",
    term("wf", term("compileEdges", NIL), v("K")),
    term("wf", term("list", NIL), v("K")),
  ),
  rl(
    "wf-edges-single",
    term("wf", term("compileEdges", term("cons", v("Only"), NIL)), v("K")),
    term("wf", term("list", NIL), v("K")),
  ),
  rl(
    "wf-edges-pair",
    term("wf", term("compileEdges", term("cons", v("A"), term("cons", v("B"), v("Rest")))), v("K")),
    term(
      "wf",
      term("compileEdges", term("cons", v("B"), v("Rest"))),
      term("k-edge-cons", term("edge", v("A"), v("B")), v("K")),
    ),
  ),
  rl(
    "wf-edges-join",
    term("wf", term("list", v("Tail")), term("k-edge-cons", v("Edge"), v("K"))),
    term("wf", term("list", term("cons", v("Edge"), v("Tail"))), v("K")),
  ),

  // --- insertBefore(Target, NewStage, Stages, Active) ---
  rl(
    "wf-insert-start",
    term("wf", term("insertBefore", v("Target"), v("NewStage"), v("Stages"), v("Active")), NIL),
    term("wf", term("mem", v("NewStage"), v("Stages")), term("k-ins-dup", v("Target"), v("NewStage"), v("Stages"), v("Active"))),
  ),
  rl(
    "wf-insert-dup",
    term("wf", term("bool", true), term("k-ins-dup", v("Target"), v("NewStage"), v("Stages"), v("Active"))),
    term("rejected", "duplicate-stage"),
  ),
  rl(
    "wf-insert-not-dup",
    term("wf", term("bool", false), term("k-ins-dup", v("Target"), v("NewStage"), v("Stages"), v("Active"))),
    term("wf", term("mem", v("Target"), v("Stages")), term("k-ins-exists", v("Target"), v("NewStage"), v("Stages"), v("Active"))),
  ),
  rl(
    "wf-insert-target-missing",
    term("wf", term("bool", false), term("k-ins-exists", v("Target"), v("NewStage"), v("Stages"), v("Active"))),
    term("rejected", "target-not-found"),
  ),
  rl(
    "wf-insert-target-exists",
    term("wf", term("bool", true), term("k-ins-exists", v("Target"), v("NewStage"), v("Stages"), v("Active"))),
    term("wf", term("afterActive", v("Active"), v("Stages")), term("k-ins-future", v("Target"), v("NewStage"), v("Stages"))),
  ),
  rl(
    "wf-insert-check-future",
    term("wf", term("list", v("Future")), term("k-ins-future", v("Target"), v("NewStage"), v("Stages"))),
    term("wf", term("mem", v("Target"), v("Future")), term("k-ins-future-res", v("Target"), v("NewStage"), v("Stages"))),
  ),
  rl(
    "wf-insert-passed",
    term("wf", term("bool", false), term("k-ins-future-res", v("Target"), v("NewStage"), v("Stages"))),
    term("rejected", "target-already-passed"),
  ),
  rl(
    "wf-insert-allowed",
    term("wf", term("bool", true), term("k-ins-future-res", v("Target"), v("NewStage"), v("Stages"))),
    term("wf", term("insertInto", v("Target"), v("NewStage"), v("Stages"), NIL), term("k-plan-stages")),
  ),
  rl(
    "wf-insert-into-cons",
    term("wf", term("insertInto", v("Target"), v("NewStage"), term("cons", v("H"), v("T")), v("AccRev")), v("K")),
    term("wf", term("eq", v("Target"), v("H")), term("k-ins-into", v("Target"), v("NewStage"), v("H"), v("T"), v("AccRev"), v("K"))),
  ),
  rl(
    "wf-insert-into-hit",
    term("wf", term("bool", true), term("k-ins-into", v("Target"), v("NewStage"), v("H"), v("T"), v("AccRev"), v("K"))),
    term("wf", term("revApp", v("AccRev"), term("cons", v("NewStage"), term("cons", v("H"), v("T")))), v("K")),
  ),
  rl(
    "wf-insert-into-miss",
    term("wf", term("bool", false), term("k-ins-into", v("Target"), v("NewStage"), v("H"), v("T"), v("AccRev"), v("K"))),
    term("wf", term("insertInto", v("Target"), v("NewStage"), v("T"), term("cons", v("H"), v("AccRev"))), v("K")),
  ),

  // --- removeStage(Target, Stages, Active) ---
  rl(
    "wf-remove-start",
    term("wf", term("removeStage", v("Target"), v("Stages"), v("Active")), NIL),
    term("wf", term("mem", v("Target"), v("Stages")), term("k-rem-exists", v("Target"), v("Stages"), v("Active"))),
  ),
  rl(
    "wf-remove-missing",
    term("wf", term("bool", false), term("k-rem-exists", v("Target"), v("Stages"), v("Active"))),
    term("rejected", "stage-not-found"),
  ),
  rl(
    "wf-remove-exists",
    term("wf", term("bool", true), term("k-rem-exists", v("Target"), v("Stages"), v("Active"))),
    term("wf", term("afterActive", v("Active"), v("Stages")), term("k-rem-future", v("Target"), v("Stages"))),
  ),
  rl(
    "wf-remove-check-future",
    term("wf", term("list", v("Future")), term("k-rem-future", v("Target"), v("Stages"))),
    term("wf", term("mem", v("Target"), v("Future")), term("k-rem-future-res", v("Target"), v("Stages"))),
  ),
  rl(
    "wf-remove-active-or-passed",
    term("wf", term("bool", false), term("k-rem-future-res", v("Target"), v("Stages"))),
    term("rejected", "cannot-remove-active-or-passed"),
  ),
  rl(
    "wf-remove-check-last",
    term("wf", term("bool", true), term("k-rem-future-res", v("Target"), v("Stages"))),
    term("wf", term("removeFrom", v("Target"), v("Stages"), NIL), term("k-plan-stages")),
  ),
  rl(
    "wf-remove-from-last",
    term("wf", term("removeFrom", v("Target"), term("cons", v("H"), NIL), v("AccRev")), v("K")),
    term("wf", term("eq", v("Target"), v("H")), term("k-rem-last", v("H"), v("AccRev"), v("K"))),
  ),
  rl(
    "wf-remove-last-hit",
    term("wf", term("bool", true), term("k-rem-last", v("H"), v("AccRev"), v("K"))),
    term("rejected", "cannot-remove-final-stage"),
  ),
  rl(
    "wf-remove-from-cons",
    term("wf", term("removeFrom", v("Target"), term("cons", v("H"), v("T")), v("AccRev")), v("K")),
    term("wf", term("eq", v("Target"), v("H")), term("k-rem-into", v("Target"), v("H"), v("T"), v("AccRev"), v("K"))),
  ),
  rl(
    "wf-remove-into-hit",
    term("wf", term("bool", true), term("k-rem-into", v("Target"), v("H"), v("T"), v("AccRev"), v("K"))),
    term("wf", term("revApp", v("AccRev"), v("T")), v("K")),
  ),
  rl(
    "wf-remove-into-miss",
    term("wf", term("bool", false), term("k-rem-into", v("Target"), v("H"), v("T"), v("AccRev"), v("K"))),
    term("wf", term("removeFrom", v("Target"), v("T"), term("cons", v("H"), v("AccRev"))), v("K")),
  ),

  // --- Finish planning: compile edges for new stages ---
  rl(
    "wf-plan-stages",
    term("wf", term("list", v("NewStages")), term("k-plan-stages")),
    term("wf", term("compileEdges", v("NewStages")), term("k-plan-done", v("NewStages"))),
  ),
  rl(
    "wf-plan-done",
    term("wf", term("list", v("Edges")), term("k-plan-done", v("NewStages"))),
    term("planned", v("NewStages"), v("Edges")),
  ),
];

function edgeRule(from: string, to: string): RuleTerm {
  return rl(`to-${to}`, term("order", from, v("Id")), term("order", to, v("Id")));
}

function initialRules(): RuleTerm[] {
  const rules: RuleTerm[] = [];
  for (let i = 0; i < INITIAL_STAGES.length - 1; i += 1) {
    rules.push(edgeRule(INITIAL_STAGES[i], INITIAL_STAGES[i + 1]));
  }
  return rules;
}

const WorkflowCompilerMachine = Behavon.createMachine({
  name: "workflow-compiler",
  initial: term("idle"),
  rules: workflowCompilerRules,
});

const WorkflowMachine = Behavon.createMachine<string>({
  name: "reflective-workflow",
  initial: (orderId) => term("order", INITIAL_STAGES[0], orderId),
  rules: initialRules(),
});

function isCompound(node: Term): node is CompoundTerm {
  return typeof node === "object" && node !== null && "op" in node && "args" in node;
}

function activeStageOf(meta: MachineMeta): string {
  const t = meta.term;
  if (isCompound(t) && t.op === "order" && typeof t.args[0] === "string") {
    return t.args[0];
  }
  return "unknown";
}

function formatTrace(entries: readonly MachineTraceEntry[]): string[] {
  const lines: string[] = [];
  for (const entry of entries) {
    if (entry.kind === "transition") {
      lines.push(`transition: ${entry.ruleLabel}`);
    } else if (entry.kind === "rule-added" || entry.kind === "rule-removed") {
      lines.push(`${entry.kind}: ${entry.label}`);
    }
  }
  return lines;
}

export interface WorkflowView {
  readonly orderId: string;
  readonly activeStage: string;
  readonly stages: readonly string[];
  readonly rules: readonly string[];
  readonly lastRejection: string | undefined;
  readonly broken: boolean;
  readonly trace: readonly string[];
}

export interface ReflectiveWorkflowPort {
  view: SnapshotRootId<WorkflowView>;
  advance: Signal<readonly [targetStage: string]>;
  insertBefore: Signal<readonly [targetStage: string, newStage: string]>;
  removeStage: Signal<readonly [stage: string]>;
}

const workflowPort = Behavon.createPort<ReflectiveWorkflowPort>({
  view: Behavon.SnapshotType(),
  advance: Behavon.SignalType(),
  insertBefore: Behavon.SignalType(),
  removeStage: Behavon.SignalType(),
});

export const ReflectiveWorkflow: Model<string, undefined, ReflectiveWorkflowPort> = (orderId) => {
  const viewId = Behavon.useExport(workflowPort, "view");
  const [, compiler] = Behavon.useMachine(WorkflowCompilerMachine, undefined, { notify: "manual" });
  const [wfMeta, wfMachine] = Behavon.useMachine(WorkflowMachine, orderId, {
    notify: "manual",
    trace: { limit: 200 },
  });

  const [stages, setStages] = Behavon.useState<readonly string[]>(INITIAL_STAGES);
  const stagesRef = Behavon.useMutable<readonly string[]>(INITIAL_STAGES);
  const [lastRejection, setLastRejection] = Behavon.useState<string | undefined>(undefined);
  const [broken, setBroken] = Behavon.useState(false);
  const brokenRef = Behavon.useMutable(false);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      orderId,
      activeStage: activeStageOf(wfMeta),
      stages,
      rules: wfMeta.rules.map((r) => String(r.args[0])),
      lastRejection,
      broken,
      trace: formatTrace(wfMachine.trace.read()),
    });
  }, [orderId, wfMeta, stages, lastRejection, broken, wfMachine, publish]);

  const applyPlan = Behavon.useCallback(
    (command: Term) => {
      if (brokenRef.get()) {
        setLastRejection("workflow-broken-restart-required");
        return;
      }
      compiler.replaceTerm(term("wf", command, NIL));
      const res = compiler.rewrite(500);
      if (res.status !== "stuck") {
        setLastRejection("compiler-step-limit");
        return;
      }
      const out = res.term;
      if (isCompound(out) && out.op === "rejected" && typeof out.args[0] === "string") {
        setLastRejection(out.args[0]);
        return;
      }
      if (!isCompound(out) || out.op !== "planned" || out.args.length !== 2) {
        setLastRejection("unexpected-compiler-output");
        return;
      }

      const nextStages = arrayFromList(out.args[0]).map(String);
      const nextRules = arrayFromList(out.args[1]).map((edge) => {
        if (!isCompound(edge) || edge.op !== "edge") throw new Error("Expected edge term");
        return edgeRule(String(edge.args[0]), String(edge.args[1]));
      });

      // Install compiled rules while publication is held (notify: "manual").
      try {
        for (const existing of wfMachine.get().rules) {
          wfMachine.delRule(String(existing.args[0]));
        }
        for (const nextRule of nextRules) {
          wfMachine.addRule(nextRule);
        }
        stagesRef.set(nextStages);
        setStages(nextStages);
        setLastRejection(undefined);
        wfMachine.publish();
      } catch {
        brokenRef.set(true);
        setBroken(true);
        setLastRejection("partial-installation-error");
        wfMachine.publish();
      }
    },
    [compiler, wfMachine, stagesRef, setStages, setLastRejection, brokenRef, setBroken],
  );

  const insertBefore = Behavon.useCallback(
    (targetStage: string, newStage: string) => {
      const currentActive = activeStageOf(wfMachine.get());
      applyPlan(term("insertBefore", targetStage, newStage, listFromArray(stagesRef.get()), currentActive));
    },
    [applyPlan, wfMachine, stagesRef],
  );
  Behavon.useSignal(workflowPort, "insertBefore", insertBefore);
  Behavon.useExport(workflowPort, "insertBefore");

  const removeStage = Behavon.useCallback(
    (stage: string) => {
      const currentActive = activeStageOf(wfMachine.get());
      applyPlan(term("removeStage", stage, listFromArray(stagesRef.get()), currentActive));
    },
    [applyPlan, wfMachine, stagesRef],
  );
  Behavon.useSignal(workflowPort, "removeStage", removeStage);
  Behavon.useExport(workflowPort, "removeStage");

  const advance = Behavon.useCallback(
    (targetStage: string) => {
      if (brokenRef.get()) return;
      const result = wfMachine.apply(`to-${targetStage}`);
      if (result.status === "applied") {
        setLastRejection(undefined);
        wfMachine.publish();
      }
    },
    [wfMachine, brokenRef, setLastRejection],
  );
  Behavon.useSignal(workflowPort, "advance", advance);
  Behavon.useExport(workflowPort, "advance");

  return undefined;
};
