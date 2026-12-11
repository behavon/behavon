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
    <section aria-label="Effect 생명주기">
      <p>
        현재 채널: <output data-field="channel">{view.channelName}</output>
      </p>
      <p>
        무관한 로컬 카운터: <output data-field="local-count">{view.localCount}</output>
      </p>
      <p>
        생명주기 기록:{" "}
        <output data-field="events">{JSON.stringify(view.events)}</output>
      </p>
      <button type="button" onClick={() => channel.switchChannel("general")}>
        general 채널
      </button>
      <button type="button" onClick={() => channel.switchChannel("alerts")}>
        alerts 채널
      </button>
      <button type="button" onClick={() => channel.switchChannel("ops")}>
        ops 채널
      </button>
      <button type="button" onClick={() => channel.incrementLocal()}>
        로컬 카운터 +1
      </button>
    </section>
  );
}
