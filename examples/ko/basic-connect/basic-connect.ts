import Behavon, {
  type Model,
  type Signal,
  type Slot,
  type SnapshotRootId,
  type TypedModelRef,
} from "behavon";

export interface PingSenderView {
  readonly sentCount: number;
}

export interface PingSenderPort {
  view: SnapshotRootId<PingSenderView>;
  ping: Signal<[message: string]>;
}

const senderPort = Behavon.createPort<PingSenderPort>({
  view: Behavon.SnapshotType(),
  ping: Behavon.SignalType(),
});

/** Emits `ping(message)` Signal and counts how many times `ping` was called. */
export const PingSender: Model<undefined, number, PingSenderPort> = () => {
  const viewId = Behavon.useExport(senderPort, "view");
  const [sentCount, setSentCount] = Behavon.useState(0);
  const [, publish] = Behavon.useSnapshot(viewId);

  const onPingCalled = Behavon.useCallback((_message: string) => {
    setSentCount((n) => n + 1);
  }, [setSentCount]);
  Behavon.useSignal(senderPort, "ping", onPingCalled);
  Behavon.useExport(senderPort, "ping");

  Behavon.useEffect(() => {
    publish({ sentCount });
  }, [publish, sentCount]);

  return sentCount;
};

export interface PingReceiverView {
  readonly received: readonly string[];
}

export interface PingReceiverPort {
  view: SnapshotRootId<PingReceiverView>;
  onPing: Slot<[message: string]>;
  clear: Signal;
}

const receiverPort = Behavon.createPort<PingReceiverPort>({
  view: Behavon.SnapshotType(),
  onPing: Behavon.SlotType(),
  clear: Behavon.SignalType(),
});

/** Declares an `onPing` Slot that cannot be called directly on its ref, only wired via `useConnect`. */
export const PingReceiver: Model<undefined, readonly string[], PingReceiverPort> = () => {
  const viewId = Behavon.useExport(receiverPort, "view");
  const [received, setReceived] = Behavon.useState<readonly string[]>([]);
  const [, publish] = Behavon.useSnapshot(viewId);

  const handlePing = Behavon.useCallback((message: string) => {
    setReceived((list) => [...list, message]);
  }, [setReceived]);
  Behavon.useSlot(receiverPort, "onPing", handlePing);

  const clear = Behavon.useCallback(() => setReceived([]), [setReceived]);
  Behavon.useSignal(receiverPort, "clear", clear);
  Behavon.useExport(receiverPort, "clear");

  Behavon.useEffect(() => {
    publish({ received });
  }, [publish, received]);

  return received;
};

export interface PingWiringInput {
  readonly sender: TypedModelRef<PingSenderPort>;
  readonly receiver: TypedModelRef<PingReceiverPort>;
}

export interface PingWiringView {
  readonly connected: boolean;
  readonly listenerCount: number;
  readonly senderEndpoints: readonly string[];
  readonly receiverEndpoints: readonly string[];
}

export interface PingWiringPort {
  view: SnapshotRootId<PingWiringView>;
  sever: Signal;
}

const wiringPort = Behavon.createPort<PingWiringPort>({
  view: Behavon.SnapshotType(),
  sever: Behavon.SignalType(),
});

function formatEndpoints(target: TypedModelRef<object>): readonly string[] {
  return Behavon.getInterface(target).endpoints.map(
    (ep) => `${ep.name}(signal:${ep.signalRegistrations},slot:${ep.slotRegistrations})`,
  );
}

/** Connects `sender.ping` to `receiver.onPing` via `usePort` + `useConnect` and exposes `sever` (`disconnect()`). */
export const PingWiring: Model<PingWiringInput, boolean, PingWiringPort> = (input) => {
  const viewId = Behavon.useExport(wiringPort, "view");
  const src = Behavon.usePort(input.sender);
  const dst = Behavon.usePort(input.receiver);
  const disconnect = Behavon.useConnect(src.ping, dst.onPing);
  const [listenerCount, setListenerCount] = Behavon.useState(0);
  const countPing = Behavon.useCallback(() => {
    setListenerCount(count => count + 1);
  }, [setListenerCount]);
  Behavon.useListen(src.ping, countPing);
  const [connected, setConnected] = Behavon.useState(true);
  const [, publish] = Behavon.useSnapshot(viewId);

  const sever = Behavon.useCallback(() => {
    if (!connected) return;
    disconnect();
    setConnected(false);
  }, [connected, disconnect, setConnected]);
  Behavon.useSignal(wiringPort, "sever", sever);
  Behavon.useExport(wiringPort, "sever");

  Behavon.useEffect(() => {
    publish({
      connected,
      listenerCount,
      senderEndpoints: formatEndpoints(input.sender),
      receiverEndpoints: formatEndpoints(input.receiver),
    });
  }, [connected, listenerCount, input.receiver, input.sender, publish]);

  return connected;
};

/** Creates `PingSender`, `PingReceiver`, and `PingWiring` and disposes all three cleanly. */
export function createConnectedPair() {
  const sender = Behavon.createModel(PingSender, undefined);
  const receiver = Behavon.createModel(PingReceiver, undefined);
  const wiring = Behavon.createModel(PingWiring, { sender, receiver });
  return {
    sender,
    receiver,
    wiring,
    dispose() {
      wiring.dispose();
      sender.dispose();
      receiver.dispose();
    },
  };
}
