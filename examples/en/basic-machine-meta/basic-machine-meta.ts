import Behavon, {
  down,
  metaAddRule,
  metaApply,
  metaDelRule,
  metaReplaceRule,
  metaReplaceTerm,
  metaSeq,
  metaStep,
  q,
  rl,
  term,
  unquote,
  up,
  type CompoundTerm,
  type MachineRef,
  type Model,
  type ModelInstance,
  type RuleTerm,
  type Signal,
  type SnapshotRootId,
  type Term,
} from "behavon";

function isCompound(value: Term): value is CompoundTerm {
  return typeof value === "object" && value !== null && "args" in value;
}

export function formatMetaTerm(value: Term): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value === null || value === undefined || typeof value === "symbol") return String(value);
  if ("var" in value) return `?${value.var}`;
  if ("native" in value) return "<condition>";
  if ("items" in value) return `bag(${value.items.map(formatMetaTerm).join(", ")})`;
  if (isCompound(value)) return `${value.op}(${value.args.map(formatMetaTerm).join(", ")})`;
  return String(value);
}

function ruleLabels(rules: readonly RuleTerm[]): readonly string[] {
  return rules.map((rule) => String(rule.args[0]));
}

const GreetingMachine = Behavon.createMachine({
  name: "GreetingMachine",
  initial: "draft",
  rules: [rl("approve", "draft", "ready")],
});

export interface GreetingTargetOutput {
  readonly term: Term;
  readonly rules: readonly string[];
  readonly ref: MachineRef;
}

export interface GreetingTargetPort {
  directAddBonusRule: Signal;
  directRemoveBonusRule: Signal;
  directReplaceApproveStandard: Signal;
  directResetDraft: Signal;
}

const greetingTargetPort = Behavon.createPort<GreetingTargetPort>({
  directAddBonusRule: Behavon.SignalType(),
  directRemoveBonusRule: Behavon.SignalType(),
  directReplaceApproveStandard: Behavon.SignalType(),
  directResetDraft: Behavon.SignalType(),
});

const bonusRule = rl("archive", "ready", "archived");
const standardApproveRule = rl("approve", "draft", "ready");
const vipApproveRule = rl("approve", "draft", "vip-ready");

export const GreetingTarget: Model<undefined, GreetingTargetOutput, GreetingTargetPort> = () => {
  const [state, machine] = Behavon.useMachine(GreetingMachine, undefined, { notify: "on-commit" });
  const ref = Behavon.useMemo<MachineRef>(() => [machine.get, machine], [machine]);

  const directAddBonusRule = Behavon.useCallback(() => {
    const exists = machine.get().rules.some((rule) => rule.args[0] === "archive");
    if (!exists) machine.addRule(bonusRule);
  }, [machine]);
  Behavon.useSignal(greetingTargetPort, "directAddBonusRule", directAddBonusRule);
  Behavon.useExport(greetingTargetPort, "directAddBonusRule");

  const directRemoveBonusRule = Behavon.useCallback(() => {
    machine.delRule("archive");
  }, [machine]);
  Behavon.useSignal(greetingTargetPort, "directRemoveBonusRule", directRemoveBonusRule);
  Behavon.useExport(greetingTargetPort, "directRemoveBonusRule");

  const directReplaceApproveStandard = Behavon.useCallback(() => {
    machine.replaceRule("approve", standardApproveRule);
  }, [machine]);
  Behavon.useSignal(greetingTargetPort, "directReplaceApproveStandard", directReplaceApproveStandard);
  Behavon.useExport(greetingTargetPort, "directReplaceApproveStandard");

  const directResetDraft = Behavon.useCallback(() => {
    machine.replaceTerm("draft");
    machine.publish();
  }, [machine]);
  Behavon.useSignal(greetingTargetPort, "directResetDraft", directResetDraft);
  Behavon.useExport(greetingTargetPort, "directResetDraft");

  const labels = Behavon.useMemo(() => ruleLabels(state.rules), [state.rules]);
  return { term: state.term, rules: labels, ref };
};

const MetaSupervisorMachine = Behavon.createMachine({
  name: "MetaSupervisor",
  initial: "idle",
  rules: [
    rl("upgrade-vip", "idle", metaReplaceRule("target", "approve", q(vipApproveRule))),
    rl("add-archive", "idle", metaAddRule("target", q(bonusRule))),
    rl("del-archive", "idle", metaDelRule("target", "archive")),
    rl("apply-approve", "idle", metaApply("target", "approve")),
    rl("reset-and-step", "idle", metaSeq(metaReplaceTerm("target", "draft"), metaStep("target"))),
  ],
});

export interface ReflectionRoundtripSummary {
  readonly quotedOp: string;
  readonly unquotedFormatted: string;
  readonly liftedFormatted: string;
  readonly loweredFormatted: string;
}

export function inspectReflectionRoundtrip(): ReflectionRoundtripSummary {
  const sample = term("greeting", "vip-ready");
  const quoted = q(sample);
  const unquoted = unquote(quoted);
  const lifted = up(sample);
  const lowered = down(lifted);
  return {
    quotedOp: quoted.op,
    unquotedFormatted: formatMetaTerm(unquoted),
    liftedFormatted: formatMetaTerm(lifted),
    loweredFormatted: formatMetaTerm(lowered),
  };
}

export interface BasicMachineMetaViewData {
  readonly targetTerm: string;
  readonly targetRules: readonly string[];
  readonly supervisorResult: string;
  readonly reflection: ReflectionRoundtripSummary;
}

export interface BasicMachineMetaPort {
  view: SnapshotRootId<BasicMachineMetaViewData>;
  metaUpgradeVip: Signal;
  metaAddArchive: Signal;
  metaDelArchive: Signal;
  metaApplyApprove: Signal;
  metaResetAndStep: Signal;
  controllerResetStandard: Signal;
}

const metaSupervisorPort = Behavon.createPort<BasicMachineMetaPort>({
  view: Behavon.SnapshotType(),
  metaUpgradeVip: Behavon.SignalType(),
  metaAddArchive: Behavon.SignalType(),
  metaDelArchive: Behavon.SignalType(),
  metaApplyApprove: Behavon.SignalType(),
  metaResetAndStep: Behavon.SignalType(),
  controllerResetStandard: Behavon.SignalType(),
});

export type GreetingTargetInstance = ModelInstance<undefined, GreetingTargetOutput, GreetingTargetPort>;

export const MetaSupervisor: Model<GreetingTargetInstance, Term, BasicMachineMetaPort> = (targetModel) => {
  const viewId = Behavon.useExport(metaSupervisorPort, "view");
  const [target] = Behavon.useModel(targetModel);
  const targetPort = Behavon.usePort(targetModel);
  const [supervisorState, supervisor] = Behavon.useMachine(MetaSupervisorMachine, undefined, {
    modules: { target: target.ref },
    notify: "on-commit",
  });

  const reflection = Behavon.useMemo(() => inspectReflectionRoundtrip(), []);
  const view = Behavon.useMemo<BasicMachineMetaViewData>(
    () => ({
      targetTerm: formatMetaTerm(target.term),
      targetRules: target.rules,
      supervisorResult: formatMetaTerm(supervisorState.term),
      reflection,
    }),
    [reflection, supervisorState.term, target.rules, target.term],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [publish, view]);

  const runSupervisorRule = Behavon.useCallback(
    (label: string) => {
      supervisor.replaceTerm("idle");
      supervisor.apply(label);
    },
    [supervisor],
  );

  const metaUpgradeVip = Behavon.useCallback(() => runSupervisorRule("upgrade-vip"), [runSupervisorRule]);
  Behavon.useSignal(metaSupervisorPort, "metaUpgradeVip", metaUpgradeVip);
  Behavon.useExport(metaSupervisorPort, "metaUpgradeVip");

  const metaAddArchive = Behavon.useCallback(() => runSupervisorRule("add-archive"), [runSupervisorRule]);
  Behavon.useSignal(metaSupervisorPort, "metaAddArchive", metaAddArchive);
  Behavon.useExport(metaSupervisorPort, "metaAddArchive");

  const metaDelArchive = Behavon.useCallback(() => runSupervisorRule("del-archive"), [runSupervisorRule]);
  Behavon.useSignal(metaSupervisorPort, "metaDelArchive", metaDelArchive);
  Behavon.useExport(metaSupervisorPort, "metaDelArchive");

  const metaApplyApprove = Behavon.useCallback(() => runSupervisorRule("apply-approve"), [runSupervisorRule]);
  Behavon.useSignal(metaSupervisorPort, "metaApplyApprove", metaApplyApprove);
  Behavon.useExport(metaSupervisorPort, "metaApplyApprove");

  const metaResetAndStep = Behavon.useCallback(() => runSupervisorRule("reset-and-step"), [runSupervisorRule]);
  Behavon.useSignal(metaSupervisorPort, "metaResetAndStep", metaResetAndStep);
  Behavon.useExport(metaSupervisorPort, "metaResetAndStep");

  const controllerResetStandard = Behavon.useCallback(() => {
    targetPort.directReplaceApproveStandard();
    targetPort.directRemoveBonusRule();
    targetPort.directResetDraft();
  }, [targetPort]);
  Behavon.useSignal(metaSupervisorPort, "controllerResetStandard", controllerResetStandard);
  Behavon.useExport(metaSupervisorPort, "controllerResetStandard");

  return supervisorState.term;
};
