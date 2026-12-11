import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export interface BasicMutableView {
  readonly flushTick: number;
  readonly visibleEntries: readonly string[];
}

export interface BasicMutablePort {
  view: SnapshotRootId<BasicMutableView>;
  recordDraft: Signal<[label: string]>;
  flush: Signal;
  clear: Signal;
}

const basicMutablePort = Behavon.createPort<BasicMutablePort>({
  view: Behavon.SnapshotType(),
  recordDraft: Behavon.SignalType(),
  flush: Behavon.SignalType(),
  clear: Behavon.SignalType(),
});

/** Demonstrates `useMutable` storing buffered items without re-evaluating the Model until flushed. */
export const BasicMutable: Model<undefined, readonly string[], BasicMutablePort> = () => {
  const viewId = Behavon.useExport(basicMutablePort, "view");
  const draftLog = Behavon.useMutable<readonly string[]>([]);
  const nextSeq = Behavon.useMutable(1);
  const [flushTick, setFlushTick] = Behavon.useState(0);
  const [, publish] = Behavon.useSnapshot(viewId);

  const visibleEntries = draftLog.get();

  Behavon.useEffect(() => {
    publish({ flushTick, visibleEntries });
  }, [flushTick, publish, visibleEntries]);

  const recordDraft = Behavon.useCallback((label: string) => {
    const id = nextSeq.get();
    nextSeq.set(id + 1);
    draftLog.set((items) => [...items, `#${id}:${label}`]);
  }, [draftLog, nextSeq]);
  Behavon.useSignal(basicMutablePort, "recordDraft", recordDraft);
  Behavon.useExport(basicMutablePort, "recordDraft");

  const flush = Behavon.useCallback(() => {
    setFlushTick((n) => n + 1);
  }, [setFlushTick]);
  Behavon.useSignal(basicMutablePort, "flush", flush);
  Behavon.useExport(basicMutablePort, "flush");

  const clear = Behavon.useCallback(() => {
    draftLog.set([]);
    nextSeq.set(1);
    setFlushTick(0);
  }, [draftLog, nextSeq, setFlushTick]);
  Behavon.useSignal(basicMutablePort, "clear", clear);
  Behavon.useExport(basicMutablePort, "clear");

  return visibleEntries;
};
