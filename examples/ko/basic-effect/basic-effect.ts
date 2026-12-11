import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export interface ChannelEffectInput {
  readonly initialChannel: string;
  readonly log: string[];
}

export interface ChannelEffectView {
  readonly channelName: string;
  readonly localCount: number;
  readonly events: readonly string[];
}

export interface ChannelEffectPort {
  view: SnapshotRootId<ChannelEffectView>;
  switchChannel: Signal<[nextChannel: string]>;
  incrementLocal: Signal;
}

const channelEffectPort = Behavon.createPort<ChannelEffectPort>({
  view: Behavon.SnapshotType(),
  switchChannel: Behavon.SignalType(),
  incrementLocal: Behavon.SignalType(),
});

/** Demonstrates `useEffect(setup, deps)` setup, dependency-driven cleanup, skipped re-runs, and dispose cleanup. */
export const ChannelEffect: Model<ChannelEffectInput, string, ChannelEffectPort> = (input) => {
  const { initialChannel, log } = input;
  const viewId = Behavon.useExport(channelEffectPort, "view");
  const [channelName, setChannelName] = Behavon.useState(initialChannel);
  const [localCount, setLocalCount] = Behavon.useState(0);
  const [, publish] = Behavon.useSnapshot(viewId);

  // Runs only after commit when `channelName` (or `log`) changes, NOT when `localCount` changes.
  Behavon.useEffect(() => {
    log.push(`connect:${channelName}`);
    return () => {
      log.push(`disconnect:${channelName}`);
    };
  }, [channelName, log]);

  // Declared after the channel effect so `log.slice()` already reflects `connect` / `disconnect`.
  Behavon.useEffect(() => {
    publish({
      channelName,
      localCount,
      events: log.slice(),
    });
  }, [channelName, localCount, log, publish]);

  const switchChannel = Behavon.useCallback((nextChannel: string) => {
    setChannelName(nextChannel);
  }, [setChannelName]);
  Behavon.useSignal(channelEffectPort, "switchChannel", switchChannel);
  Behavon.useExport(channelEffectPort, "switchChannel");

  const incrementLocal = Behavon.useCallback(() => {
    setLocalCount((n) => n + 1);
  }, [setLocalCount]);
  Behavon.useSignal(channelEffectPort, "incrementLocal", incrementLocal);
  Behavon.useExport(channelEffectPort, "incrementLocal");

  return channelName;
};
