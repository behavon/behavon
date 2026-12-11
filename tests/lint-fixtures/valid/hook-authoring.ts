import Behavon, { useArrayState, useEffect, useReducer, useState } from "behavon";
import type { SnapshotRootId, StateSetter } from "behavon";

export type BehavonFacadeType = typeof Behavon;

function useCounter(): readonly [number, StateSetter<number>] {
  const state = Behavon.useState(0);
  return state;
}

export function CounterModel(): number {
  const [count] = useCounter();
  const doubled = Behavon.useMemo(() => count * 2, [count]) satisfies number;
  useEffect(() => undefined, []) satisfies unknown;
  return doubled;
}

export function NamedHookModel(): number {
  const [value] = useState(1);
  const exported = Behavon.useExport(namedHookPort, "identity");
  return exported === undefined ? 0 : value;
}

export function ReducerModel(): number {
  const [value] = useReducer((state: number, action: number) => state + action, 0);
  return value;
}

export function ArrayStateAuthoringModel(): number {
  const [grid, setAt, dirty] = useArrayState(() => [[1, 2], [3, 4]]);
  const [namedGrid] = Behavon.useArrayState([0]);
  const changedCount = Behavon.useMemo(
    () => (dirty.has() ? dirty.indices().length : 0) + (dirty.lengthChanged(0) ? 1 : 0),
    [dirty],
  );
  const bump = Behavon.useCallback(() => {
    setAt([0, 1], (n) => n + 1);
  }, []);
  Behavon.useEffect(() => {
    for (const row of dirty.indices()) {
      void grid[row];
    }
    bump();
  }, [bump, dirty, grid]);
  return changedCount + namedGrid.length + (dirty.isInitial ? 1 : 0);
}

export function ArrayStateUnsafeAuthoringModel(flag: boolean): number {
  const [grid, setAt, dirty] = Behavon.useArrayState<number[][]>(() => [[0, 0], [0, 0]]);
  const write = Behavon.useCallback(() => {
    setAt.unsafe(({ array, dirty: marks }) => {
      array[1][0] = 5;
      array[0].fill(1);
      marks.mark(1, 0);
      return { array, dirty: marks };
    });
  }, [setAt]);
  if (flag && grid[0][1] !== 9) {
    setAt.unsafe(({ array, dirty: marks }) => {
      array[0][1] = 9;
      marks.mark(0, 1);
      return { array, dirty: marks };
    });
  }
  Behavon.useEffect(() => {
    write();
  }, [write]);
  return grid.length + (dirty.isEmpty ? 0 : 1);
}

export function StableExportDependencyModel(): number {
  const exported = Behavon.useExport(stableExportDependencyPort, "value");
  Behavon.useEffect(() => {
    void exported;
  }, []);
  return 1;
}

export function RegistrationOnlyExportModel(): undefined {
  Behavon.useExport(registrationOnlyExportPort, "identity");
  return undefined;
}

export function runNonHookUtility(Behavon: { useful: () => void }): void {
  try {
    Behavon.useful();
  } catch {
    // A non-Hook member is not part of the Behavon Hook authoring contract.
  }
}

export function readDirectNonHookMember(): string {
  return typeof Behavon.createModel;
}

export function callBindinglessComputedMember(): number {
  const key = "useState";
  const Behavon = { useState: (value: number) => value };
  return Behavon[key](0);
}

declare function expectThrow(probe: () => unknown): void;
expectThrow(() => Behavon.useState(0));
const namedHookPort = Behavon.createPort<{ identity: SnapshotRootId<string> }>({ identity: Behavon.SnapshotType() });
const stableExportDependencyPort = Behavon.createPort<{ value: SnapshotRootId<number> }>({ value: Behavon.SnapshotType() });
const registrationOnlyExportPort = Behavon.createPort<{ identity: SnapshotRootId<string> }>({ identity: Behavon.SnapshotType() });
