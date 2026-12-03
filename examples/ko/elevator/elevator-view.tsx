import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { ElevatorPort } from "./elevator";

export function ElevatorView({ elevator }: { readonly elevator: TypedModelRef<ElevatorPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(elevator.view), Behavon.getSnapshot(elevator.view));
  if (view === undefined) return null;
  return (
    <section>
      <p>지금 층: <output>{view.floor}</output></p>
      <p>{view.calls.length === 0 ? "호출 없음" : `호출: ${view.calls.join(", ")}`}</p>
      {[1, 2, 3, 4].map((floor) => (
        <button key={floor} type="button" onClick={() => elevator.call(floor)}>{`${floor}층 호출`}</button>
      ))}
      {/* Without a call no rule matches, so there is nothing to move toward. */}
      <button type="button" disabled={view.calls.length === 0} onClick={() => elevator.move()}>한 단계 진행</button>
    </section>
  );
}
