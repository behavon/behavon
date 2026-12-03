import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { ElevatorPort } from "./elevator";

export function ElevatorView({ elevator }: { readonly elevator: TypedModelRef<ElevatorPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(elevator.view), Behavon.getSnapshot(elevator.view));
  if (view === undefined) return null;
  return (
    <section>
      <p>Current floor: <output>{view.floor}</output></p>
      <p>{view.calls.length === 0 ? "No calls" : `Calls: ${view.calls.join(", ")}`}</p>
      {[1, 2, 3, 4].map((floor) => (
        <button key={floor} type="button" onClick={() => elevator.call(floor)}>{`Call floor ${floor}`}</button>
      ))}
      {/* Without a call no rule matches, so there is nothing to move toward. */}
      <button type="button" disabled={view.calls.length === 0} onClick={() => elevator.move()}>Move one step</button>
    </section>
  );
}
