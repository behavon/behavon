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
    <section aria-label="제자리 배열 갱신">
      <p>
        버퍼(<code>Float32Array</code>):{" "}
        <output data-field="samples">[{view.samples.join(", ")}]</output>
      </p>
      <p>
        이번 확정 변경 인덱스(<code>dirty.indices()</code>):{" "}
        <output data-field="dirty-indices">[{view.dirtyIndices.join(", ")}]</output>
      </p>
      <p>
        Effect 발행 횟수: <output data-field="publish-count">{view.publishCount}</output>
      </p>
      <button type="button" onClick={() => buffer.addInPlace(1, 5)}>1번 칸 +5 (mark)</button>
      <button type="button" onClick={() => buffer.addInPlace(3, 10)}>3번 칸 +10 (mark)</button>
      <button type="button" onClick={() => buffer.markThenUnmark(1)}>
        1번 칸 복원 후 unmark
      </button>
      <button type="button" onClick={() => buffer.resetBuffer()}>버퍼 초기화</button>
    </section>
  );
}
