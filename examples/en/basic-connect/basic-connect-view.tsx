import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { PingReceiverPort, PingSenderPort, PingWiringPort } from "./basic-connect";

export function BasicConnectView({
  sender,
  receiver,
  wiring,
}: {
  readonly sender: TypedModelRef<PingSenderPort>;
  readonly receiver: TypedModelRef<PingReceiverPort>;
  readonly wiring: TypedModelRef<PingWiringPort>;
}) {
  const senderView = useSyncExternalStore(
    Behavon.subscribe(sender.view),
    Behavon.getSnapshot(sender.view),
  );
  const receiverView = useSyncExternalStore(
    Behavon.subscribe(receiver.view),
    Behavon.getSnapshot(receiver.view),
  );
  const wiringView = useSyncExternalStore(
    Behavon.subscribe(wiring.view),
    Behavon.getSnapshot(wiring.view),
  );
  if (senderView === undefined || receiverView === undefined || wiringView === undefined) {
    return null;
  }

  return (
    <section aria-label="Signal and Slot wiring">
      <p>Private receipts (useListen) <output data-field="listener-count">{wiringView.listenerCount}</output></p>
      <p>
        Connection:{" "}
        <output data-field="connection">{wiringView.connected ? "connected" : "severed"}</output>
      </p>
      <p>
        Sent count: <output data-field="sent-count">{senderView.sentCount}</output>
      </p>
      <p>
        Received list:{" "}
        <output data-field="received">
          {receiverView.received.length === 0 ? "none" : receiverView.received.join(", ")}
        </output>
      </p>
      <p>
        Interface (<code>getInterface</code>): sender [
        <output data-field="sender-endpoints">{wiringView.senderEndpoints.join(", ")}</output>], receiver [
        <output data-field="receiver-endpoints">{wiringView.receiverEndpoints.join(", ")}</output>]
      </p>
      <button
        type="button"
        onClick={() => sender.ping(`ping-${senderView.sentCount + 1}`)}
      >
        Send ping
      </button>
      <button type="button" disabled={!wiringView.connected} onClick={() => wiring.sever()}>
        Sever connection
      </button>
      <button type="button" onClick={() => receiver.clear()}>Clear received</button>
    </section>
  );
}
