import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { ChannelEffectPort } from "./basic-effect";

export function BasicEffectView({
  channel,
}: {
  readonly channel: TypedModelRef<ChannelEffectPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(channel.view),
    Behavon.getSnapshot(channel.view),
  );
  if (view === undefined) return null;

  return (
    <section aria-label="Effect lifecycle">
      <p>
        Active channel: <output data-field="channel">{view.channelName}</output>
      </p>
      <p>
        Unrelated local count: <output data-field="local-count">{view.localCount}</output>
      </p>
      <p>
        Lifecycle log:{" "}
        <output data-field="events">{JSON.stringify(view.events)}</output>
      </p>
      <button type="button" onClick={() => channel.switchChannel("general")}>
        Channel: general
      </button>
      <button type="button" onClick={() => channel.switchChannel("alerts")}>
        Channel: alerts
      </button>
      <button type="button" onClick={() => channel.switchChannel("ops")}>
        Channel: ops
      </button>
      <button type="button" onClick={() => channel.incrementLocal()}>
        Local count +1
      </button>
    </section>
  );
}
