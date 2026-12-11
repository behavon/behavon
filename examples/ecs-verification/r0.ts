// R0: the baseline without Behavon. Plain typed columns, changed in place.
import { restoreFull, saveFull } from "./save";
import { adoptWorld, createWorld, tick, type Column, type Params, type TickHooks, type World } from "./world";

export interface R0 {
  readonly world: World;
  readonly stores: readonly Column[];
  readonly stockRow: ReadonlyMap<number, number>;
  tick(hooks?: TickHooks): void;
  save(): Uint8Array;
}

function wrap(world: World): R0 {
  return {
    world,
    stores: world.s,
    stockRow: world.stockRow,
    tick: (hooks) => tick(world, hooks),
    save: () => saveFull(world.params, world.s, world.stockRow),
  };
}

export function createR0(params: Params): R0 {
  return wrap(createWorld(params));
}

export function restoreR0(bytes: Uint8Array): R0 {
  const restored = restoreFull(bytes);
  return wrap(adoptWorld(restored.params, restored.stores, restored.stockRow));
}
