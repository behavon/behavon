import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { UnsafeBufferPort } from "./basic-array-unsafe";

export function BasicArrayUnsafeView({
  buffer,
}: {
  readonly buffer: TypedModelRef<UnsafeBufferPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(buffer.view),
    Behavon.getSnapshot(buffer.view),
  );
  if (view === undefined) return null;

  return (
    <section aria-label="In-place array mutation">
      <p>
        Buffer (<code>Float32Array</code>):{" "}
        <output data-field="samples">[{view.samples.join(", ")}]</output>
      </p>
      <p>
        Dirty indices (<code>dirty.indices()</code>):{" "}
        <output data-field="dirty-indices">[{view.dirtyIndices.join(", ")}]</output>
      </p>
      <p>
        Effect publish count: <output data-field="publish-count">{view.publishCount}</output>
      </p>
      <button type="button" onClick={() => buffer.addInPlace(1, 5)}>Slot 1 +5 (mark)</button>
      <button type="button" onClick={() => buffer.addInPlace(3, 10)}>Slot 3 +10 (mark)</button>
      <button type="button" onClick={() => buffer.markThenUnmark(1)}>
        Restore slot 1 &amp; unmark
      </button>
      <button type="button" onClick={() => buffer.resetBuffer()}>Reset buffer</button>
    </section>
  );
}
