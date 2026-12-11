import { collectSampleStats } from "../../inspector-stats";
import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";
import {
  INSPECTION_SESSION_SCHEMA_VERSION,
  createInspectionCollector,
  createOfflineInspectionCollector,
  diffInspectionValues,
  executeInspectionQuery,
  lookupInspectionPath,
  recordExternalEvent,
  runtimeInspector,
  withExternalCause,
  withInspectionReason,
  type ExportedInspectionSession,
  type InspectionCollector,
} from "behavon/inspector";
import { behavonHooksPlugin, behavonPublicHookNames } from "behavon/eslint";

export interface SubjectOutput {
  readonly count: number;
  readonly tag: string;
}

export interface SubjectCounterPort {
  bump: Signal<[step: number, tag: string]>;
}

const subjectCounterPort = Behavon.createPort<SubjectCounterPort>({
  bump: Behavon.SignalType(),
});

export const SubjectCounter: Model<number, SubjectOutput, SubjectCounterPort> = (initial) => {
  const [count, setCount] = Behavon.useState(initial);
  const [tag, setTag] = Behavon.useState("init");

  const bump = Behavon.useCallback(
    (step: number, nextTag: string) => {
      setCount((prev) => prev + step);
      setTag(nextTag);
    },
    [setCount, setTag],
  );
  Behavon.useSignal(subjectCounterPort, "bump", bump);
  Behavon.useExport(subjectCounterPort, "bump");

  return { count, tag };
};

export function createSampleOfflineSession(): ExportedInspectionSession {
  return {
    schemaVersion: INSPECTION_SESSION_SCHEMA_VERSION,
    runtimeId: "offline-sample-runtime",
    exportedAt: 1_000,
    models: [
      {
        id: 1,
        name: "SubjectCounter",
        status: "active",
        createdAt: 100,
        evaluationCount: 2,
        commitCount: 2,
        scheduled: false,
        evaluating: false,
        hasTerminalError: false,
        discoveredBeforeAttach: false,
      },
    ],
    relations: [],
    events: [
      {
        type: "model-created",
        sequence: 1,
        timestamp: 100,
        runtimeId: "offline-sample-runtime",
        modelId: 1,
        modelName: "SubjectCounter",
        initialInput: 0,
        operationId: 1,
        causes: [{ kind: "initial", operationId: 1 }],
      },
      {
        type: "evaluation-started",
        sequence: 2,
        timestamp: 200,
        runtimeId: "offline-sample-runtime",
        modelId: 1,
        modelName: "SubjectCounter",
        attempt: 1,
        input: 0,
        operationId: 2,
        causes: [{ kind: "state-update", operationId: 2, modelId: 1, hookIndex: 0, hookKind: "state", reason: "user-click" }],
      },
      {
        type: "evaluation-completed",
        sequence: 3,
        timestamp: 201,
        runtimeId: "offline-sample-runtime",
        modelId: 1,
        modelName: "SubjectCounter",
        attempt: 1,
        outcome: "commit",
        durationMs: 1,
        output: { count: 1, tag: "clicked" },
        operationId: 2,
        causes: [{ kind: "state-update", operationId: 2, modelId: 1, hookIndex: 0, hookKind: "state", reason: "user-click" }],
      },
      {
        type: "model-committed",
        sequence: 4,
        timestamp: 202,
        runtimeId: "offline-sample-runtime",
        modelId: 1,
        modelName: "SubjectCounter",
        evaluationOperationId: 2,
        input: 0,
        previousOutput: { count: 0, tag: "init" },
        output: { count: 1, tag: "clicked" },
        outputChanged: true,
        operationId: 2,
        causes: [{ kind: "evaluation", operationId: 2, modelId: 1, attempt: 1, reason: "user-click" }],
      },
    ],
    drops: [],
    modelInspections: {
      "1": {
        id: 1,
        name: "SubjectCounter",
        status: "active",
        createdAt: 100,
        evaluationCount: 2,
        commitCount: 2,
        scheduled: false,
        evaluating: false,
        hasTerminalError: false,
        input: 0,
        queuedInputCount: 0,
        output: { count: 1, tag: "clicked" },
        hooks: [],
        ports: { endpoints: [], snapshots: [] },
        observerModelIds: [],
      },
    },
  };
}

export interface InspectorAnalysisSummary {
  readonly inspectorEnabled: boolean;
  readonly evaluationCount: number;
  readonly latestReasons: readonly string[];
  readonly externalEventCount: number;
  readonly diffEntries: readonly string[];
  readonly lookedUpCount: unknown;
  readonly offlineModelCount: number;
  readonly publicHookCount: number;
  readonly eslintRuleNames: readonly string[];
}

export function getEslintPluginMetadata(): {
  readonly publicHookNames: readonly string[];
  readonly eslintRuleNames: readonly string[];
} {
  const rules = behavonHooksPlugin.rules ? Object.keys(behavonHooksPlugin.rules).sort() : [];
  return {
    publicHookNames: behavonPublicHookNames,
    eslintRuleNames: rules,
  };
}

export function summarizeCollector(liveCollector: InspectionCollector): InspectorAnalysisSummary {
  const { publicHookNames, eslintRuleNames } = getEslintPluginMetadata();
  const activeSession = runtimeInspector.enabled
    ? liveCollector.exportSession()
    : createSampleOfflineSession();
  const offlineCollector = createOfflineInspectionCollector(activeSession);
  const evaluations = offlineCollector.getEvaluationHistory();
  // The last record is the evaluation that is computing this summary; it has no output yet.
  const latest = evaluations.findLast(
    (evaluation) => evaluation.modelName === SubjectCounter.name && evaluation.output !== undefined,
  );
  const reasons: string[] = [];
  for (const evaluation of evaluations) {
    for (const cause of evaluation.causes) {
      if (cause.reason !== undefined && !reasons.includes(cause.reason)) reasons.push(cause.reason);
    }
  }
  const beforeValue = latest?.previousOutput ?? { count: 0, tag: "init" };
  const afterValue = latest?.output ?? { count: 0, tag: "init" };
  const diff = diffInspectionValues(beforeValue, afterValue);
  const diffEntries = diff.entries.map(
    (entry) => `${entry.path || "<root>"}:${entry.kind}(${JSON.stringify(entry.before)}->${JSON.stringify(entry.after)})`,
  );
  const lookup = lookupInspectionPath({ output: afterValue }, "output.count");
  const queryResult = executeInspectionQuery(offlineCollector, "listModels", { includeDisposed: true }) as {
    readonly totalCount: number;
  };
  const externalEventCount = offlineCollector.getEvents((event) => event.type === "external-operation").length;

  return {
    inspectorEnabled: runtimeInspector.enabled,
    evaluationCount: evaluations.length,
    latestReasons: reasons,
    externalEventCount,
    diffEntries,
    lookedUpCount: lookup.pathFound ? lookup.value : undefined,
    offlineModelCount: queryResult.totalCount,
    publicHookCount: publicHookNames.length,
    eslintRuleNames,
  };
}

export type SubjectCounterInstance = ReturnType<typeof createSubjectModel>;

function createSubjectModel() {
  return Behavon.createModel(SubjectCounter, 0);
}

export interface InspectorDriver {
  readonly collector: InspectionCollector;
  readonly subjectModel: SubjectCounterInstance;
  dispose(): void;
}

export function createInspectorDriver(): InspectorDriver {
  const collector = createInspectionCollector({ autoConnect: true });
  const subjectModel = createSubjectModel();
  return {
    collector,
    subjectModel,
    dispose() {
      subjectModel.dispose();
      collector.disconnect();
    },
  };
}

export interface BasicInspectorViewData {
  readonly stats: ReturnType<typeof collectSampleStats> | undefined;
  readonly subject: SubjectOutput;
  readonly summary: InspectorAnalysisSummary;
}

export interface BasicInspectorPort {
  view: SnapshotRootId<BasicInspectorViewData>;
  clickWithReason: Signal;
  syncExternalCause: Signal;
  mergeStats: Signal;
  refreshReport: Signal;
}

const basicInspectorPort = Behavon.createPort<BasicInspectorPort>({
  view: Behavon.SnapshotType(),
  clickWithReason: Behavon.SignalType(),
  syncExternalCause: Behavon.SignalType(),
  mergeStats: Behavon.SignalType(),
  refreshReport: Behavon.SignalType(),
});

export const BasicInspector: Model<InspectorDriver, SubjectOutput, BasicInspectorPort> = (driver) => {
  const viewId = Behavon.useExport(basicInspectorPort, "view");
  const [subject] = Behavon.useModel(driver.subjectModel);
  const subjectPort = Behavon.usePort(driver.subjectModel);
  const [stats, setStats] = Behavon.useState<BasicInspectorViewData["stats"]>(undefined);
  const [reportTick, setReportTick] = Behavon.useState(0);
  const seq = Behavon.useMutable(1);

  const summary = Behavon.useMemo(
    () => {
      void subject;
      void reportTick;
      return summarizeCollector(driver.collector);
    },
    [driver.collector, reportTick, subject],
  );

  const view = Behavon.useMemo<BasicInspectorViewData>(
    () => ({ subject, summary, stats }),
    [subject, summary, stats],
  );
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [publish, view]);

  const clickWithReason = Behavon.useCallback(() => {
    withInspectionReason("user-click", () => {
      subjectPort.bump(1, "clicked");
    });
  }, [subjectPort]);
  Behavon.useSignal(basicInspectorPort, "clickWithReason", clickWithReason);
  Behavon.useExport(basicInspectorPort, "clickWithReason");

  const syncExternalCause = Behavon.useCallback(() => {
    const id = seq.get();
    seq.set(id + 1);
    recordExternalEvent({
      source: "demo-sync",
      externalId: `sync-${id}`,
      eventKind: "push",
      label: `External push #${id}`,
      status: "completed",
      reason: "external-sync",
    });
    withExternalCause(
      { source: "demo-sync", externalId: `sync-${id}`, label: `External push #${id}` },
      () => {
        withInspectionReason("external-sync", () => {
          subjectPort.bump(5, `sync-${id}`);
        });
      },
    );
  }, [seq, subjectPort]);
  Behavon.useSignal(basicInspectorPort, "syncExternalCause", syncExternalCause);
  Behavon.useExport(basicInspectorPort, "syncExternalCause");

  const refreshReport = Behavon.useCallback(() => {
    setReportTick((prev) => prev + 1);
  }, [setReportTick]);
  Behavon.useSignal(basicInspectorPort, "refreshReport", refreshReport);
  Behavon.useExport(basicInspectorPort, "refreshReport");

  const mergeStats = Behavon.useCallback(() => {
    if (runtimeInspector.enabled) setStats(collectSampleStats());
  }, [setStats]);
  Behavon.useSignal(basicInspectorPort, "mergeStats", mergeStats);
  Behavon.useExport(basicInspectorPort, "mergeStats");

  return subject;
};
