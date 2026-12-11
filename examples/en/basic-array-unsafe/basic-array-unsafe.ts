import Behavon, {
  type Model,
  type ReadonlyArrays,
  type Signal,
  type SnapshotRootId,
} from "behavon";

export interface UnsafeBufferView {
  readonly samples: readonly number[];
  readonly dirtyIndices: readonly number[];
  readonly publishCount: number;
}

export interface UnsafeBufferPort {
  view: SnapshotRootId<UnsafeBufferView>;
  addInPlace: Signal<[index: number, delta: number]>;
  markThenUnmark: Signal<[index: number]>;
  resetBuffer: Signal;
}

const unsafeBufferPort = Behavon.createPort<UnsafeBufferPort>({
  view: Behavon.SnapshotType(),
  addInPlace: Behavon.SignalType(),
  markThenUnmark: Behavon.SignalType(),
  resetBuffer: Behavon.SignalType(),
});

const INITIAL_VALUES = [10, 20, 30, 40] as const;

/** Mutates a `Float32Array` in place via `setAt.unsafe` and reacts through `[dirty, values]`. */
export const UnsafeFloatBuffer: Model<
  undefined,
  ReadonlyArrays<Float32Array>,
  UnsafeBufferPort
> = () => {
  const viewId = Behavon.useExport(unsafeBufferPort, "view");
  const [values, setAt, dirty] = Behavon.useArrayState<Float32Array>(
    () => new Float32Array(INITIAL_VALUES),
  );
  const publishSeq = Behavon.useMutable(0);
  const [, publish] = Behavon.useSnapshot(viewId);

  // Because `setAt.unsafe` keeps the same `Float32Array` reference, `dirty` must be in deps.
  Behavon.useEffect(() => {
    const nextCount = publishSeq.get() + 1;
    publishSeq.set(nextCount);
    publish({
      samples: Array.from(values),
      dirtyIndices: dirty.indices(),
      publishCount: nextCount,
    });
  }, [dirty, publish, publishSeq, values]);

  const addInPlace = Behavon.useCallback((index: number, delta: number) => {
    setAt.unsafe(({ array, dirty }) => {
      array[index] += delta;
      dirty.mark(index);
      return { array, dirty };
    });
  }, [setAt]);
  Behavon.useSignal(unsafeBufferPort, "addInPlace", addInPlace);
  Behavon.useExport(unsafeBufferPort, "addInPlace");

  const markThenUnmark = Behavon.useCallback((index: number) => {
    setAt.unsafe(({ array, dirty }) => {
      const saved = array[index];
      array[index] = saved + 99;
      dirty.mark(index);
      array[index] = saved;
      dirty.unmark(index);
      return { array, dirty };
    });
  }, [setAt]);
  Behavon.useSignal(unsafeBufferPort, "markThenUnmark", markThenUnmark);
  Behavon.useExport(unsafeBufferPort, "markThenUnmark");

  const resetBuffer = Behavon.useCallback(() => {
    setAt.unsafe(({ array, dirty }) => {
      for (let i = 0; i < INITIAL_VALUES.length; i += 1) {
        if (array[i] !== INITIAL_VALUES[i]) {
          array[i] = INITIAL_VALUES[i];
          dirty.mark(i);
        }
      }
      return { array, dirty };
    });
  }, [setAt]);
  Behavon.useSignal(unsafeBufferPort, "resetBuffer", resetBuffer);
  Behavon.useExport(unsafeBufferPort, "resetBuffer");

  return values;
};
