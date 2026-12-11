import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export interface BasicMemoView {
  readonly query: string;
  readonly matches: readonly string[];
  readonly noteCount: number;
  readonly listRevisions: number;
}

export interface BasicMemoPort {
  view: SnapshotRootId<BasicMemoView>;
  setQuery: Signal<[nextQuery: string]>;
  bumpNote: Signal;
  reset: Signal;
}

const basicMemoPort = Behavon.createPort<BasicMemoPort>({
  view: Behavon.SnapshotType(),
  setQuery: Behavon.SignalType(),
  bumpNote: Behavon.SignalType(),
  reset: Behavon.SignalType(),
});

/** Demonstrates `useMemo` and `useCallback` preserving derived references when unrelated state changes. */
export const BasicMemo: Model<readonly string[], readonly string[], BasicMemoPort> = (catalog) => {
  const viewId = Behavon.useExport(basicMemoPort, "view");
  const [query, setQueryState] = Behavon.useState("");
  const [noteCount, setNoteCount] = Behavon.useState(0);
  const [listRevisions, setListRevisions] = Behavon.useState(0);
  const [, publish] = Behavon.useSnapshot(viewId);

  const matches = Behavon.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized === "") return [...catalog];
    return catalog.filter((item) => item.toLowerCase().includes(normalized));
  }, [catalog, query]);

  Behavon.useEffect(() => {
    setListRevisions((n) => n + 1);
  }, [matches, setListRevisions]);

  Behavon.useEffect(() => {
    publish({ query, matches, noteCount, listRevisions });
  }, [listRevisions, matches, noteCount, publish, query]);

  const setQuery = Behavon.useCallback((nextQuery: string) => {
    setQueryState(nextQuery);
  }, [setQueryState]);
  Behavon.useSignal(basicMemoPort, "setQuery", setQuery);
  Behavon.useExport(basicMemoPort, "setQuery");

  const bumpNote = Behavon.useCallback(() => {
    setNoteCount((n) => n + 1);
  }, [setNoteCount]);
  Behavon.useSignal(basicMemoPort, "bumpNote", bumpNote);
  Behavon.useExport(basicMemoPort, "bumpNote");

  const reset = Behavon.useCallback(() => {
    setQueryState("");
    setNoteCount(0);
  }, [setNoteCount, setQueryState]);
  Behavon.useSignal(basicMemoPort, "reset", reset);
  Behavon.useExport(basicMemoPort, "reset");

  return matches;
};
