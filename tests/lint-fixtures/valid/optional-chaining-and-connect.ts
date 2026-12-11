import Behavon from "behavon";
import type { ModelInstance, Signal, Slot } from "behavon";

interface SourceEndpoints {
  readonly fire: Signal;
}
interface DestEndpoints {
  readonly receive: Slot;
}

export function ValidOptionalChainingAndConnectModel(input: {
  readonly user?: {
    readonly id: string;
    readonly format?: () => string;
  };
  readonly src: ModelInstance<unknown, unknown, SourceEndpoints>;
  readonly dst: ModelInstance<unknown, unknown, DestEndpoints>;
}): readonly [string | undefined, string | undefined, string | undefined, string | undefined, number] {
  const byExact = Behavon.useMemo(() => input.user?.id, [input.user?.id]);
  const byParentOptional = Behavon.useMemo(() => input.user?.id, [input.user]);
  const byRoot = Behavon.useMemo(() => input.user?.id, [input]);
  const byMethodReceiver = Behavon.useMemo(() => input.user?.format?.(), [input.user]);

  const local = { items: [1], map: new Map<string, number>() };
  local.items.push(2);
  local.map.set("k", 3);

  const srcPort = Behavon.usePort(input.src);
  const dstPort = Behavon.usePort(input.dst);
  const disconnect = Behavon.useConnect(srcPort.fire, dstPort.receive);
  Behavon.useEffect(() => {
    return () => disconnect();
  }, [disconnect]);

  return [byExact, byParentOptional, byRoot, byMethodReceiver, local.items.length] as const;
}
