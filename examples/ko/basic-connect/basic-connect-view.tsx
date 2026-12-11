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
    <section aria-label="Signal과 Slot 배선">
      <p>비공개 수신 (useListen) <output data-field="listener-count">{wiringView.listenerCount}</output></p>
      <p>
        연결 상태:{" "}
        <output data-field="connection">{wiringView.connected ? "연결됨" : "끊김"}</output>
      </p>
      <p>
        발신 횟수: <output data-field="sent-count">{senderView.sentCount}</output>
      </p>
      <p>
        수신 목록:{" "}
        <output data-field="received">
          {receiverView.received.length === 0 ? "없음" : receiverView.received.join(", ")}
        </output>
      </p>
      <p>
        인터페이스(<code>getInterface</code>): 발신 [
        <output data-field="sender-endpoints">{wiringView.senderEndpoints.join(", ")}</output>], 수신 [
        <output data-field="receiver-endpoints">{wiringView.receiverEndpoints.join(", ")}</output>]
      </p>
      <button
        type="button"
        onClick={() => sender.ping(`ping-${senderView.sentCount + 1}`)}
      >
        핑 보내기
      </button>
      <button type="button" disabled={!wiringView.connected} onClick={() => wiring.sever()}>
        연결 끊기
      </button>
      <button type="button" onClick={() => receiver.clear()}>수신 비우기</button>
    </section>
  );
}
