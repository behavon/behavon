import Behavon, { type AggregateResult, type Model, type Signal, type SnapshotRootId } from "behavon";

type Row = { group: string; value: number };
export type Backend = "js" | "wasm" | "webgpu" | "auto";
export type Options = { moved: boolean; onlyB: boolean; visibleTotal: boolean; backend: Backend };
type Frame = { backend: AggregateResult<string>["backend"]; reason?: string; a: number; b: number; total: number; denominator: number };
export interface TotalsPort {
  frame: SnapshotRootId<Frame | { error: string } | null>;
  run: Signal<[Options]>;
}

const port = Behavon.createPort<TotalsPort>({
  frame: Behavon.SnapshotType(),
  run: Behavon.SignalType(),
});

export const SelectionTotals: Model<undefined, undefined, TotalsPort> = () => {
  const frame = Behavon.useExport(port, "frame");
  const [, publish] = Behavon.useSnapshot(frame);
  const tool = Behavon.useSelection<Row>();
  const lifetime = Behavon.useMemo(() => {
    let revision = 0;
    let disposed = false;
    return {
      next: () => ++revision,
      active: (current: number) => !disposed && current === revision,
      disposed: () => disposed,
      dispose: () => { disposed = true; },
    };
  }, []);

  const run = Behavon.useCallback(async ({ moved, onlyB, visibleTotal, backend }: Options) => {
    if (lifetime.disposed()) return;
    const current = lifetime.next();
    publish(null);
    try {
      const data = [
        { group: "A", value: 10 },
        { group: moved ? "B" : "A", value: 20 },
        { group: "B", value: 30 },
      ];
      const rows = tool.select(data);
      const group = tool.dimension(r => r.group);
      const amount = tool.measure(r => r.value);
      const result = await tool.aggregate(rows, group, amount, { backend, precision: "f32" });
      if (!lifetime.active(current)) return;
      const a = result.groups.get("A") ?? 0;
      const b = result.groups.get("B") ?? 0;
      const total = a + b;
      publish({ a, b, total, denominator: onlyB && visibleTotal ? b : total,
        backend: result.backend, reason: result.reason });
    } catch (error) {
      if (lifetime.active(current)) publish({ error: String(error) });
    }
  }, [tool, lifetime, publish]);

  Behavon.useSignal(port, "run", run);
  Behavon.useExport(port, "run");
  Behavon.useEffect(() => {
    void run({ moved: false, onlyB: false, visibleTotal: false, backend: "auto" });
    return () => { lifetime.dispose(); };
  }, [run, lifetime]);
  return undefined;
};
