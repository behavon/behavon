import Behavon from "behavon";

const external = new Set<number>();
const snapshot = Behavon.createId(Behavon.SnapshotType<number>());

export function ArrayStateDiagnosticsModel(enabled: boolean): number {
  const [, publish] = Behavon.useSnapshot(snapshot);
  if (enabled) Behavon.useArrayState([0]);
  const [grid, setAt, dirty] = Behavon.useArrayState<number[][]>(() => {
    external.add(1);
    publish(1);
    Behavon.useState(0);
    return [[1, 2]];
  });
  // @ts-expect-error ReadonlyArrays rejects root array mutation at compile time.
  grid.push([3, 4]);
  // @ts-expect-error ReadonlyArrays rejects nested subarray mutation at compile time.
  grid[0].push(5);
  // @ts-expect-error ReadonlyArrays rejects nested element index assignment at compile time.
  grid[0][0] = 9;
  Object.assign(dirty, { isEmpty: true });
  const sum = Behavon.useMemo(() => (dirty.has(0) ? grid[0][0] : 0), []);
  Behavon.useEffect(() => {
    setAt([0, 0], grid[0][0] + dirty.indices().length);
  }, []);
  return sum;
}
