import Behavon from "behavon";
import type { ModelInstance, Signal, Slot } from "behavon";

interface SourceEndpoints {
  readonly fire: Signal;
}
interface DestEndpoints {
  readonly receive: Slot;
}

export function UntypedNestedMutationAndConnectModel(input: {
  readonly src: ModelInstance<unknown, unknown, SourceEndpoints>;
  readonly dst: ModelInstance<unknown, unknown, DestEndpoints>;
}): number {
  const [state] = Behavon.useState({
    items: [1, 2],
    map: new Map<string, number>(),
    tags: new Set<string>(),
  });
  const [lazy] = Behavon.useState(() => ({ list: [1] }));
  const memo = Behavon.useMemo(() => ({ list: [1] }), []);
  const [grid] = Behavon.useArrayState([{ map: new Map<string, number>() }]);

  state.items.push(3);
  state.map.set("a", 1);
  state.tags.add("x");
  lazy.list.pop();
  memo.list.splice(0, 1);
  grid[0].map.set("k", 1);

  Behavon.useEffect(() => {
    state.items.push(4);
  }, [state]);

  const srcPort = Behavon.usePort(input.src);
  const dstPort = Behavon.usePort(input.dst);
  const disconnect = Behavon.useConnect(srcPort.fire, dstPort.receive);
  disconnect();
  const disconnect2 = Behavon.useConnect(srcPort.fire, dstPort.receive);
  const ops = { d: disconnect2 };
  ops.d();

  return state.items.length + lazy.list.length + memo.list.length + grid.length;
}
