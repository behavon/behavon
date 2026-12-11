import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";
import {
  FAMILY_SIZE,
  compareFamily,
  compareWithOracle,
  familyQuery,
  formatQueryTerm,
  type FamilyReport,
  type OracleComparison,
} from "../lolli-interpreter/first-order-family";
import { LOLLI_PROPERTIES, checkLolliProperty, type LolliPropertyId, type PropertyCheckResult } from "../lolli-interpreter/properties";
import { DEFAULT_PROPERTY_SEED, createRng, type Rng } from "../lolli-interpreter/property-generators";
import { contextExamples, type ContextExample } from "./context-explanation";

/** A seed is usable only if every property's generator seed (seed + offset) is still a safe integer. */
const MAX_PROPERTY_OFFSET = Math.max(...LOLLI_PROPERTIES.map((property) => property.offset));

/**
 * Runs the Lolli interpreter's verification on demand: the stage C comparison with the independent oracle
 * (one query drawn from the first-order family, or the whole family) and the plan 10.2 property checks.
 * The same functions back the tests in ../lolli-interpreter; with the default seed this Model checks the
 * same cases as `properties.test.ts`.
 */

/** Cases per property check, as in `properties.test.ts`. */
export const PROPERTY_CASES = 40;

export interface ComparedQueryView extends OracleComparison {
  readonly index: number;
  readonly label: string;
  readonly gamma: readonly string[];
  readonly delta: readonly string[];
  readonly goal: string;
}

/** How many times something has been run since the seed was set, and how long the last run took. */
export interface RunInfo {
  readonly run: number;
  /** Wall-clock time of the last run in milliseconds. */
  readonly elapsedMs: number;
}

export interface PropertyView {
  readonly id: LolliPropertyId;
  /** The last check of this property, or undefined before the first. */
  readonly result?: PropertyCheckResult;
  /** Checks of this property since the seed was set, by its own button or by "check all". */
  readonly runInfo?: RunInfo;
}

export interface FamilyRunView extends FamilyReport {
  /** How many times the whole family has been compared, this run included. */
  readonly run: number;
  /** Wall-clock time of this run in milliseconds. */
  readonly elapsedMs: number;
}

export interface VerificationView {
  readonly seed: number;
  readonly familySize: number;
  /** Generated cases per property check. */
  readonly propertyCases: number;
  /** How many queries have been drawn since the seed was set. */
  readonly drawn: number;
  readonly lastQuery?: ComparedQueryView;
  readonly family?: FamilyRunView;
  readonly properties: readonly PropertyView[];
  /** Runs of "check all properties" since the seed was set. */
  readonly allProperties?: RunInfo;
  /** The examples of the context explanation, run on the interpreter and the oracle. */
  readonly contextExamples: readonly ContextExample[];
}

export interface LolliVerificationPort {
  view: SnapshotRootId<VerificationView>;
  setSeed: Signal<readonly [seed: number]>;
  compareNext: Signal;
  compareAll: Signal;
  checkProperty: Signal<readonly [id: LolliPropertyId]>;
  checkAllProperties: Signal;
}

const verificationPort = Behavon.createPort<LolliVerificationPort>({
  view: Behavon.SnapshotType(),
  setSeed: Behavon.SignalType(),
  compareNext: Behavon.SignalType(),
  compareAll: Behavon.SignalType(),
  checkProperty: Behavon.SignalType(),
  checkAllProperties: Behavon.SignalType(),
});

interface PropertyRun extends RunInfo {
  readonly result: PropertyCheckResult;
}
type PropertyResults = Readonly<Partial<Record<LolliPropertyId, PropertyRun>>>;

function timedCheck(id: LolliPropertyId, seed: number, previous: PropertyRun | undefined): PropertyRun {
  const property = LOLLI_PROPERTIES.find((candidate) => candidate.id === id);
  if (property === undefined) throw new Error(`Unknown property ${id}`);
  const started = performance.now();
  const result = checkLolliProperty(property, seed, PROPERTY_CASES);
  return { result, run: (previous?.run ?? 0) + 1, elapsedMs: performance.now() - started };
}

export const LolliVerificationDemo: Model<undefined, undefined, LolliVerificationPort> = () => {
  const viewId = Behavon.useExport(verificationPort, "view");
  const [seed, setSeedState] = Behavon.useState(DEFAULT_PROPERTY_SEED);
  const seedRef = Behavon.useMutable(DEFAULT_PROPERTY_SEED);
  // Draws query positions; restarted from the seed whenever the seed changes.
  const rngRef = Behavon.useMutable<Rng>(createRng(DEFAULT_PROPERTY_SEED));
  const [drawn, setDrawn] = Behavon.useState(0);
  const [lastQuery, setLastQuery] = Behavon.useState<ComparedQueryView | undefined>(undefined);
  const [family, setFamily] = Behavon.useState<FamilyRunView | undefined>(undefined);
  const [results, setResultsState] = Behavon.useState<PropertyResults>({});
  // The checks run outside state updaters, so they read the latest results here.
  const resultsRef = Behavon.useMutable<PropertyResults>({});
  const setResults = Behavon.useCallback(
    (next: PropertyResults) => {
      resultsRef.set(next);
      setResultsState(next);
    },
    [resultsRef, setResultsState],
  );
  const [allProperties, setAllProperties] = Behavon.useState<RunInfo | undefined>(undefined);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      seed,
      familySize: FAMILY_SIZE,
      propertyCases: PROPERTY_CASES,
      drawn,
      lastQuery,
      family,
      properties: LOLLI_PROPERTIES.map((property) => {
        const last = results[property.id];
        return last === undefined
          ? { id: property.id }
          : { id: property.id, result: last.result, runInfo: { run: last.run, elapsedMs: last.elapsedMs } };
      }),
      allProperties,
      contextExamples: contextExamples(),
    });
  }, [seed, drawn, lastQuery, family, results, allProperties, publish]);

  const setSeed = Behavon.useCallback(
    (next: number) => {
      if (!Number.isSafeInteger(next) || !Number.isSafeInteger(next + MAX_PROPERTY_OFFSET)) return;
      seedRef.set(next);
      rngRef.set(createRng(next));
      setSeedState(next);
      setDrawn(0);
      setLastQuery(undefined);
      // Property results, and their run counts, belong to the seed they were checked with.
      setResults({});
      setAllProperties(undefined);
    },
    [seedRef, rngRef, setSeedState, setDrawn, setLastQuery, setResults, setAllProperties],
  );
  Behavon.useSignal(verificationPort, "setSeed", setSeed);
  Behavon.useExport(verificationPort, "setSeed");

  const compareNext = Behavon.useCallback(() => {
    const query = familyQuery(rngRef.get().int(FAMILY_SIZE));
    const comparison = compareWithOracle(query.goal, query.gamma, query.delta);
    setLastQuery({
      ...comparison,
      index: query.index,
      label: query.label,
      gamma: query.gamma.map(formatQueryTerm),
      delta: query.delta.map(formatQueryTerm),
      goal: formatQueryTerm(query.goal),
    });
    setDrawn((count) => count + 1);
  }, [rngRef, setLastQuery, setDrawn]);
  Behavon.useSignal(verificationPort, "compareNext", compareNext);
  Behavon.useExport(verificationPort, "compareNext");

  const compareAll = Behavon.useCallback(() => {
    const started = performance.now();
    const report = compareFamily();
    const elapsedMs = performance.now() - started;
    setFamily((previous) => ({ ...report, run: (previous?.run ?? 0) + 1, elapsedMs }));
  }, [setFamily]);
  Behavon.useSignal(verificationPort, "compareAll", compareAll);
  Behavon.useExport(verificationPort, "compareAll");

  const checkProperty = Behavon.useCallback(
    (id: LolliPropertyId) => {
      if (!LOLLI_PROPERTIES.some((candidate) => candidate.id === id)) return;
      const current = resultsRef.get();
      setResults({ ...current, [id]: timedCheck(id, seedRef.get(), current[id]) });
    },
    [seedRef, resultsRef, setResults],
  );
  Behavon.useSignal(verificationPort, "checkProperty", checkProperty);
  Behavon.useExport(verificationPort, "checkProperty");

  const checkAllProperties = Behavon.useCallback(() => {
    const started = performance.now();
    const current = resultsRef.get();
    const next: Partial<Record<LolliPropertyId, PropertyRun>> = {};
    for (const property of LOLLI_PROPERTIES) next[property.id] = timedCheck(property.id, seedRef.get(), current[property.id]);
    const elapsedMs = performance.now() - started;
    setResults(next);
    setAllProperties((previous) => ({ run: (previous?.run ?? 0) + 1, elapsedMs }));
  }, [seedRef, resultsRef, setResults, setAllProperties]);
  Behavon.useSignal(verificationPort, "checkAllProperties", checkAllProperties);
  Behavon.useExport(verificationPort, "checkAllProperties");

  return undefined;
};
