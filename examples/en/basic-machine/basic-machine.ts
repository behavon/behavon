import Behavon, {
  bag,
  crl,
  rl,
  term,
  v,
  type BagTerm,
  type CompoundTerm,
  type Model,
  type Signal,
  type SnapshotRootId,
  type Term,
} from "behavon";

function isCompound(value: Term): value is CompoundTerm {
  return typeof value === "object" && value !== null && "args" in value;
}

function isBag(value: Term): value is BagTerm {
  return typeof value === "object" && value !== null && "items" in value;
}

export function formatMachineTerm(value: Term): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value === null || value === undefined || typeof value === "symbol") return String(value);
  if ("var" in value) return `?${value.var}`;
  if ("native" in value) return "<condition>";
  if (isBag(value)) return `bag(${value.items.map(formatMachineTerm).join(", ")})`;
  if (isCompound(value)) return `${value.op}(${value.args.map(formatMachineTerm).join(", ")})`;
  return String(value);
}

const TicketGateMachine = Behavon.createMachine<number>({
  name: "TicketGate",
  initial: (initialCredits) =>
    bag(term("gate", "closed"), term("credits", initialCredits), term("passed", 0)),
  rules: [
    crl(
      "open-gate",
      bag(term("gate", "closed"), term("credits", v("C"))),
      bag(term("gate", "open"), term("credits", v("C"))),
      (bindings) => {
        const current = bindings.get("C");
        return typeof current === "number" && current >= 2;
      },
    ),
    crl(
      "pass",
      bag(term("gate", "open"), term("credits", v("C")), term("passed", 0)),
      bag(term("gate", "closed"), term("credits", 0), term("passed", 1)),
      (bindings) => typeof bindings.get("C") === "number",
    ),
    rl("add-credit-0", bag(term("credits", 0), term("passed", 0)), bag(term("credits", 1), term("passed", 0))),
    rl("add-credit-1", bag(term("credits", 1), term("passed", 0)), bag(term("credits", 2), term("passed", 0))),
  ],
});

export interface BasicMachineViewData {
  readonly formattedTerm: string;
  readonly gate: string;
  readonly credits: number;
  readonly passed: number;
  readonly lastCommand: string;
  readonly traceLines: readonly string[];
}

export interface BasicMachinePort {
  view: SnapshotRootId<BasicMachineViewData>;
  addCredit: Signal;
  applyOpenGate: Signal;
  applyPass: Signal;
  stepOnce: Signal;
  rewriteAll: Signal;
}

const basicMachinePort = Behavon.createPort<BasicMachinePort>({
  view: Behavon.SnapshotType(),
  addCredit: Behavon.SignalType(),
  applyOpenGate: Behavon.SignalType(),
  applyPass: Behavon.SignalType(),
  stepOnce: Behavon.SignalType(),
  rewriteAll: Behavon.SignalType(),
});

function extractSummary(root: Term): { gate: string; credits: number; passed: number } {
  let gate = "unknown";
  let credits = 0;
  let passed = 0;
  if (isBag(root)) {
    for (const item of root.items) {
      if (!isCompound(item)) continue;
      if (item.op === "gate" && typeof item.args[0] === "string") gate = item.args[0];
      if (item.op === "credits" && typeof item.args[0] === "number") credits = item.args[0];
      if (item.op === "passed" && typeof item.args[0] === "number") passed = item.args[0];
    }
  }
  return { gate, credits, passed };
}

export const BasicMachine: Model<number, Term, BasicMachinePort> = (initialCredits) => {
  const viewId = Behavon.useExport(basicMachinePort, "view");
  const [state, machine] = Behavon.useMachine(TicketGateMachine, initialCredits, { trace: true });
  const [lastCommand, setLastCommand] = Behavon.useState("idle");
  const [traceLines, setTraceLines] = Behavon.useState<readonly string[]>([]);

  Behavon.useEffect(() => {
    const entries = machine.trace.read();
    const lines: string[] = [];
    for (const entry of entries) {
      if (entry.kind === "transition") {
        lines.push(`transition:${entry.ruleLabel}`);
      } else if (entry.kind === "command-end") {
        lines.push(`end:${entry.command}(${entry.reason},steps=${entry.steps})`);
      }
    }
    setTraceLines(lines);
  }, [machine, setTraceLines, state]);

  const view = Behavon.useMemo<BasicMachineViewData>(() => {
    const summary = extractSummary(state.term);
    return {
      formattedTerm: formatMachineTerm(state.term),
      gate: summary.gate,
      credits: summary.credits,
      passed: summary.passed,
      lastCommand,
      traceLines,
    };
  }, [lastCommand, state.term, traceLines]);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [publish, view]);

  const addCredit = Behavon.useCallback(() => {
    const first = machine.apply("add-credit-0");
    if (first.status === "applied") {
      setLastCommand(`apply(add-credit-0):${first.status}`);
      return;
    }
    const second = machine.apply("add-credit-1");
    setLastCommand(`apply(add-credit-1):${second.status}`);
  }, [machine, setLastCommand]);
  Behavon.useSignal(basicMachinePort, "addCredit", addCredit);
  Behavon.useExport(basicMachinePort, "addCredit");

  const applyOpenGate = Behavon.useCallback(() => {
    const result = machine.apply("open-gate");
    setLastCommand(`apply(open-gate):${result.status}`);
  }, [machine, setLastCommand]);
  Behavon.useSignal(basicMachinePort, "applyOpenGate", applyOpenGate);
  Behavon.useExport(basicMachinePort, "applyOpenGate");

  const applyPass = Behavon.useCallback(() => {
    const result = machine.apply("pass");
    setLastCommand(`apply(pass):${result.status}`);
  }, [machine, setLastCommand]);
  Behavon.useSignal(basicMachinePort, "applyPass", applyPass);
  Behavon.useExport(basicMachinePort, "applyPass");

  const stepOnce = Behavon.useCallback(() => {
    const result = machine.step();
    setLastCommand(
      result.status === "applied" ? `step:${result.status}(${result.ruleLabel})` : `step:${result.status}`,
    );
  }, [machine, setLastCommand]);
  Behavon.useSignal(basicMachinePort, "stepOnce", stepOnce);
  Behavon.useExport(basicMachinePort, "stepOnce");

  const rewriteAll = Behavon.useCallback(() => {
    const result = machine.rewrite(10);
    setLastCommand(`rewrite(10):${result.status}(steps=${result.steps})`);
  }, [machine, setLastCommand]);
  Behavon.useSignal(basicMachinePort, "rewriteAll", rewriteAll);
  Behavon.useExport(basicMachinePort, "rewriteAll");

  return state.term;
};
