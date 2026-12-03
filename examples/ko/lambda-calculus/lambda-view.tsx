import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { LambdaPort } from "./lambda";

// "limit" means the asked number of steps was applied. Whether more is left is not known until the next step.
const statusText = {
  ready: "시작 전",
  stuck: "더 줄일 것이 없습니다",
  limit: "여기까지 줄였습니다. 더 있을 수 있습니다",
};

export function LambdaView({ lambda }: { readonly lambda: TypedModelRef<LambdaPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(lambda.view), Behavon.getSnapshot(lambda.view));
  if (view === undefined) return null;
  const finished = view.status === "stuck";
  return (
    <section>
      <output>{view.term}</output>
      <p>{statusText[view.status]}</p>
      <p>규칙 적용 {view.steps}번</p>
      <button type="button" disabled={finished} onClick={() => lambda.reduce(1)}>한 단계</button>
      <button type="button" disabled={finished} onClick={() => lambda.reduce(50)}>50단계</button>
    </section>
  );
}
