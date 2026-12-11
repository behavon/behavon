import { describe, expect, it } from "vitest";
import Behavon, {
  type Model,
  type ModelInstance,
  type ReadonlyArrays,
} from "behavon";
import { UnsafeFloatBuffer, type UnsafeBufferPort } from "./basic-array-unsafe";

const settle = () => Promise.resolve();

interface ProbeInput {
  readonly target: ModelInstance<undefined, ReadonlyArrays<Float32Array>, UnsafeBufferPort>;
  readonly seen: ReadonlyArrays<Float32Array>[];
}

const ReferenceProbe: Model<ProbeInput, undefined> = (input) => {
  const { target, seen } = input;
  const [arr] = Behavon.useModel(target);
  Behavon.useEffect(() => {
    seen.push(arr);
  }, [arr, seen]);
  return undefined;
};

describe("basic-array-unsafe", () => {
  it("mutates Float32Array in place without changing its reference and publishes marked indices", async () => {
    const buffer = Behavon.createModel(UnsafeFloatBuffer, undefined);
    const seen: ReadonlyArrays<Float32Array>[] = [];
    const probe = Behavon.createModel(ReferenceProbe, { target: buffer, seen });
    const read = Behavon.getSnapshot(buffer.view);

    expect(seen).toHaveLength(1);
    expect(read()).toEqual({
      samples: [10, 20, 30, 40],
      dirtyIndices: [0, 1, 2, 3],
      publishCount: 1,
    });

    buffer.addInPlace(1, 5);
    await settle();
    expect(read()).toEqual({
      samples: [10, 25, 30, 40],
      dirtyIndices: [1],
      publishCount: 2,
    });
    // Same Float32Array instance was mutated in place, so `[arr, seen]` did not see a new reference!
    expect(seen).toHaveLength(1);
    expect(seen[0]?.[1]).toBe(25);

    // Restoring the value and calling dirty.unmark(1) leaves no marked paths, so no commit or Effect runs!
    buffer.markThenUnmark(1);
    await settle();
    expect(read()).toEqual({
      samples: [10, 25, 30, 40],
      dirtyIndices: [1],
      publishCount: 2,
    });

    buffer.resetBuffer();
    await settle();
    expect(read()).toEqual({
      samples: [10, 20, 30, 40],
      dirtyIndices: [1],
      publishCount: 3,
    });

    probe.dispose();
    buffer.dispose();
  });
});
