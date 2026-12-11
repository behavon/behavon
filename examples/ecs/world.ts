import Behavon, { type ArrayStateDirty, type Model, type Signal } from "behavon";
import {
  EcsWorldModel,
  columnsFromRows,
  createEcsRowCache,
  createLazyEcsFrame,
  hasMaterializedRows,
  initEcsColumns,
  isLiveColumnSlot,
  materializeSlot,
  queryColumnEntities,
  readFrameColumns,
  readFrameDirty,
  recordRowFrameDirty,
  slotGeneration,
  type EcsColumnName,
  type EcsColumnSnapshot,
  type FrameDirtyReport,
} from "./ecs-world";
import { init, isLiveEntity, rowCount, scenes, step, type Entity, type Input, type Scene } from "./scenes";

export {
  hasMaterializedRows,
  readFrameColumns,
  readFrameDirty,
  type EcsColumnName,
  type EcsColumnSnapshot,
  type FrameDirtyReport,
};

export const strategies = ["plain", "array", "batch", "ecs"] as const;
export type Strategy = typeof strategies[number];

export interface Frame {
  readonly tick: number;
  readonly rows: readonly Entity[];
}

interface World {
  tick(input?: Input): Promise<Frame>;
  read(): Frame;
  ref(slot: number): EntityRef | undefined;
  resolve(ref: EntityRef): Entity | undefined;
  /** Iterates the entities in the frame committed when query is called. */
  query(components: ComponentQuery): IterableIterator<Entity>;
  dispose(): void;
}

const refWorld = Symbol("ECS reference world");

export interface EntityRef {
  readonly slot: number;
  readonly generation: number;
  readonly [refWorld]: symbol;
}

export type Component = Exclude<keyof Entity, "id" | "generation" | "kind" | "stateMode">;

export interface ComponentQuery {
  readonly all?: readonly Component[];
  readonly none?: readonly Component[];
  readonly any?: readonly Component[];
}

function hasComponent(entity: Entity, component: Component): boolean {
  // Numeric data can be zero. Boolean tags are present when enabled.
  const value = entity[component];
  return value !== undefined && value !== false;
}

function* queryEntities(
  rows: readonly Entity[],
  { all = [], none = [], any = [] }: ComponentQuery,
): IterableIterator<Entity> {
  for (const entity of rows) {
    if (isLiveEntity(entity)
      && all.every((component) => hasComponent(entity, component))
      && !none.some((component) => hasComponent(entity, component))
      && (any.length === 0 || any.some((component) => hasComponent(entity, component)))) {
      yield entity;
    }
  }
}

interface TickPort {
  advance: Signal<[tick: number, input: Input | undefined]>;
}

const tickPort = Behavon.createPort<TickPort>({ advance: Behavon.SignalType() });

interface ModelInput {
  scene: Scene;
  initial: Frame;
  commit(frame: Frame): void;
  stopped(): void;
}

function advanceRows(
  scene: Scene,
  rows: readonly Entity[],
  tick: number,
  input: Input | undefined,
): readonly Entity[] {
  let changed: Entity[] | undefined;
  step(scene, rows, tick, input, (index, value) => {
    changed ??= rows.slice();
    changed[index] = value;
  });
  return changed ?? rows;
}

function useTickCompletion(
  rows: readonly Entity[],
  dirty: ArrayStateDirty,
  tick: number,
  commit: ModelInput["commit"],
  stopped: ModelInput["stopped"],
): void {
  Behavon.useEffect(() => () => stopped(), [stopped]);
  Behavon.useEffect(() => {
    const frame: Frame = { tick, rows };
    recordRowFrameDirty(frame, dirty);
    commit(frame);
  }, [commit, dirty, rows, tick]);
}

const ArrayWorldModel: Model<ModelInput, undefined, TickPort> = ({ scene, initial, commit, stopped }) => {
  const [rows, setAt, dirty] = Behavon.useArrayState(initial.rows);
  const [tick, setTick] = Behavon.useState(initial.tick);
  const advance = Behavon.useCallback((nextTick: number, input: Input | undefined) => {
    step(scene, rows, nextTick, input, (index, row) => setAt([index], row));
    setTick(nextTick);
  }, [rows, scene, setAt, setTick]);
  Behavon.useSignal(tickPort, "advance", advance);
  Behavon.useExport(tickPort, "advance");
  useTickCompletion(rows, dirty, tick, commit, stopped);
  return undefined;
};

const BatchWorldModel: Model<ModelInput, undefined, TickPort> = ({ scene, initial, commit, stopped }) => {
  const [rows, setAt, dirty] = Behavon.useArrayState(initial.rows);
  const [tick, setTick] = Behavon.useState(initial.tick);
  const advance = Behavon.useCallback((nextTick: number, input: Input | undefined) => {
    const next = advanceRows(scene, rows, nextTick, input);
    if (next !== rows) setAt([], next);
    setTick(nextTick);
  }, [rows, scene, setAt, setTick]);
  Behavon.useSignal(tickPort, "advance", advance);
  Behavon.useExport(tickPort, "advance");
  useTickCompletion(rows, dirty, tick, commit, stopped);
  return undefined;
};

interface PendingTick {
  tick: number;
  resolve(frame: Frame): void;
  reject(reason: unknown): void;
}

export function createWorld(scene: Scene, n: number, strategy: Strategy, initial?: Frame): World {
  if (!strategies.includes(strategy)) {
    throw new RangeError(`Unknown ECS strategy: ${String(strategy)}`);
  }
  if (!scenes.includes(scene)) throw new RangeError(`Unknown ECS scene: ${scene}`);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new RangeError("ECS size must produce a valid nonempty array");
  }
  const size = rowCount(scene, n);
  if (size > 0xffff_ffff) throw new RangeError("ECS size exceeds the array length limit");
  if (initial !== undefined && (
    initial === null || !Number.isSafeInteger(initial.tick) || initial.tick < 0
    || !Array.isArray(initial.rows) || initial.rows.length !== size
  )) {
    throw new RangeError("The ECS frame must have a nonnegative tick and match the scene size");
  }

  let disposed = false;
  const identity = Symbol("ECS world");

  if (strategy === "ecs") {
    const initialColumns = initial ? columnsFromRows(initial.rows) : initEcsColumns(scene, n);
    const rowCache = createEcsRowCache(initial?.rows);
    let frame = createLazyEcsFrame(
      initial?.tick ?? 0,
      initialColumns,
      undefined,
      rowCache,
      initial?.rows,
    );
    let pending: PendingTick | undefined;

    const ecsStopped = () => {
      disposed = true;
      const interrupted = pending;
      pending = undefined;
      interrupted?.reject(new Error(`The ECS world stopped during tick ${interrupted.tick}`));
    };

    const model = Behavon.createModel(EcsWorldModel, {
      scene,
      initialTick: frame.tick,
      initialColumns,
      commit(nextTick, nextColumns, rawDirty) {
        if (pending?.tick !== nextTick) return;
        const completed = pending;
        pending = undefined;
        frame = createLazyEcsFrame(nextTick, nextColumns, rawDirty, rowCache);
        completed.resolve(frame);
      },
      stopped: ecsStopped,
    });

    return {
      read: () => frame,
      ref(slot: number): EntityRef | undefined {
        if (disposed) return undefined;
        const cols = readFrameColumns(frame);
        if (!cols || !isLiveColumnSlot(cols, slot)) return undefined;
        return { slot, generation: slotGeneration(cols, slot), [refWorld]: identity };
      },
      resolve(ref: EntityRef): Entity | undefined {
        if (disposed || ref[refWorld] !== identity) return undefined;
        const cols = readFrameColumns(frame);
        if (!cols || !isLiveColumnSlot(cols, ref.slot)) return undefined;
        if (slotGeneration(cols, ref.slot) !== ref.generation) return undefined;
        return materializeSlot(cols, ref.slot);
      },
      query(components: ComponentQuery): IterableIterator<Entity> {
        return queryColumnEntities(disposed ? undefined : readFrameColumns(frame), components);
      },
      tick(input) {
        if (disposed) return Promise.reject(new Error("The ECS world is disposed"));
        if (pending) return Promise.reject(new Error(`ECS tick ${pending.tick} is still in progress`));
        if (frame.tick === Number.MAX_SAFE_INTEGER) {
          return Promise.reject(new RangeError("The ECS tick limit was reached"));
        }
        const tick = frame.tick + 1;
        return new Promise<Frame>((resolve, reject) => {
          pending = { tick, resolve, reject };
          try {
            model.advance(tick, input);
          } catch (error) {
            pending = undefined;
            disposed = true;
            reject(error);
            model.dispose();
          }
        });
      },
      dispose() {
        if (disposed) return;
        ecsStopped();
        model.dispose();
      },
    };
  }

  let frame: Frame = initial ?? { tick: 0, rows: init(scene, n) };

  function liveEntity(slot: number): Entity | undefined {
    if (disposed || !Number.isSafeInteger(slot) || slot < 0) return undefined;
    const entity = frame.rows[slot];
    return entity?.id === slot && isLiveEntity(entity) ? entity : undefined;
  }

  const observations = {
    read: () => frame,
    ref(slot: number): EntityRef | undefined {
      const entity = liveEntity(slot);
      if (entity) return { slot, generation: entity.generation ?? 0, [refWorld]: identity };
    },
    resolve(ref: EntityRef): Entity | undefined {
      if (ref[refWorld] !== identity) return undefined;
      const entity = liveEntity(ref.slot);
      if (entity && (entity.generation ?? 0) === ref.generation) return entity;
    },
    query(components: ComponentQuery): IterableIterator<Entity> {
      return queryEntities(disposed ? [] : frame.rows, components);
    },
  };

  if (strategy === "plain") {
    return {
      ...observations,
      async tick(input) {
        if (disposed) throw new Error("The ECS world is disposed");
        if (frame.tick === Number.MAX_SAFE_INTEGER) throw new RangeError("The ECS tick limit was reached");
        // The calculation and frame assignment finish in the call, before the Promise settles.
        const tick = frame.tick + 1;
        frame = { tick, rows: advanceRows(scene, frame.rows, tick, input) };
        return frame;
      },
      dispose: () => { disposed = true; },
    };
  }

  let pending: PendingTick | undefined;
  const modelInput: ModelInput = {
    scene,
    initial: frame,
    commit(next) {
      if (pending?.tick !== next.tick) return;
      const completed = pending;
      pending = undefined;
      frame = next;
      completed.resolve(next);
    },
    stopped() {
      disposed = true;
      const interrupted = pending;
      pending = undefined;
      interrupted?.reject(new Error(`The ECS world stopped during tick ${interrupted.tick}`));
    },
  };

  let model;
  switch (strategy) {
    case "array":
      model = Behavon.createModel(ArrayWorldModel, modelInput);
      break;
    case "batch":
      model = Behavon.createModel(BatchWorldModel, modelInput);
      break;
    default: {
      const unreachable: never = strategy;
      throw new RangeError(`Unknown ECS strategy: ${String(unreachable)}`);
    }
  }

  return {
    ...observations,
    tick(input) {
      if (disposed) return Promise.reject(new Error("The ECS world is disposed"));
      if (pending) return Promise.reject(new Error(`ECS tick ${pending.tick} is still in progress`));
      if (frame.tick === Number.MAX_SAFE_INTEGER) {
        return Promise.reject(new RangeError("The ECS tick limit was reached"));
      }
      const tick = frame.tick + 1;
      return new Promise<Frame>((resolve, reject) => {
        pending = { tick, resolve, reject };
        try {
          model.advance(tick, input);
        } catch (error) {
          pending = undefined;
          disposed = true;
          reject(error);
          model.dispose();
        }
      });
    },
    dispose() {
      if (disposed) return;
      modelInput.stopped();
      model.dispose();
    },
  };
}
