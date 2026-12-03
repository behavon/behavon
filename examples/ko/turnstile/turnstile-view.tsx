import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { TurnstilePort } from "./turnstile";

// What each rule of the turnstile did with the input, by the rule's label.
const outcomes: Readonly<Record<string, string>> = {
  unlock: "동전을 받아 열렸습니다",
  pass: "한 사람이 지나가고 다시 잠겼습니다",
  blocked: "잠겨 있어 지나가지 못했습니다",
  "extra-coin": "이미 열려 있어 동전을 돌려주었습니다",
};

export function TurnstileView({ turnstile }: { readonly turnstile: TypedModelRef<TurnstilePort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(turnstile.view), Behavon.getSnapshot(turnstile.view));
  if (view === undefined) return null;
  return (
    <section>
      <output>{view.locked ? "잠김" : "열림"}</output>
      <p>통과 {view.passed}명, 돌려준 동전 {view.refunds}개</p>
      <button type="button" onClick={() => turnstile.coin()}>동전 넣기</button>
      <button type="button" onClick={() => turnstile.push()}>밀기</button>
      {view.last !== undefined && (
        <p role="status">{view.inputs}번째 입력: {outcomes[view.last] ?? view.last}</p>
      )}
    </section>
  );
}
