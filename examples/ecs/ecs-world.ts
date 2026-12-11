import Behavon, {
  type ArrayStateDirty,
  type Model,
  type ReadonlyArrays,
  type Signal,
} from "behavon";
import {
  enabledFlockSystems,
  flockSystems,
  rowCount,
  type Entity,
  type FlockSystem,
  type Input,
  type Scene,
} from "./scenes";
import type { Component, ComponentQuery, Frame } from "./world";

export const HAS_ACTIVE = 1 << 0;
export const HAS_ANGLE = 1 << 1;
export const HAS_GENERATION = 1 << 2;
export const HAS_VX = 1 << 3;
export const HAS_VY = 1 << 4;
export const HAS_TTL = 1 << 5;
export const HAS_COUNT = 1 << 6;
export const HAS_ENERGY = 1 << 7;
export const HAS_ROTATING = 1 << 8;
export const HAS_SPEED = 1 << 9;
export const HAS_STATE_MODE = 1 << 10;

type StateMode = NonNullable<Entity["stateMode"]>;

const STATE_MODES: readonly (StateMode | undefined)[] = [
  undefined,
  "activation",
  "attachment",
  "value",
];

function encodeStateMode(mode: StateMode | undefined): number {
  return mode === "activation" ? 1 : mode === "attachment" ? 2 : mode === "value" ? 3 : 0;
}

const KNOWN_KINDS = [
  "stationary",
  "rotating",
  "player",
  "ball",
  "food",
  "boid",
  "signal",
  "vehicle",
  "producer",
  "consumer",
  "cargo",
  "particle",
  "cell",
  "pedestrian",
  "arrived",
] as const;

const KIND_STATIONARY = 0;
const KIND_ROTATING = 1;
const KIND_PLAYER = 2;
const KIND_BALL = 3;
const KIND_FOOD = 4;
const KIND_BOID = 5;
const KIND_SIGNAL = 6;
const KIND_VEHICLE = 7;
const KIND_PRODUCER = 8;
const KIND_CONSUMER = 9;
const KIND_CARGO = 10;
const KIND_PARTICLE = 11;
const KIND_CELL = 12;
const KIND_PEDESTRIAN = 13;
const KIND_ARRIVED = 14;

export const ecsColumnNames = [
  "x",
  "y",
  "kind",
  "mask",
  "active",
  "angle",
  "generation",
  "vx",
  "vy",
  "ttl",
  "count",
  "energy",
  "rotating",
  "speed",
  "stateMode",
] as const;

export type EcsColumnName = typeof ecsColumnNames[number];

export interface EcsColumnSnapshot {
  readonly size: number;
  readonly kindTable: readonly string[];
  readonly id: ReadonlyArrays<Float64Array>;
  readonly x: ReadonlyArrays<Float64Array>;
  readonly y: ReadonlyArrays<Float64Array>;
  readonly kind: ReadonlyArrays<Uint8Array>;
  readonly mask: ReadonlyArrays<Uint16Array>;
  readonly active: ReadonlyArrays<Uint8Array>;
  readonly angle: ReadonlyArrays<Float64Array>;
  readonly generation: ReadonlyArrays<Uint32Array>;
  readonly vx: ReadonlyArrays<Float64Array>;
  readonly vy: ReadonlyArrays<Float64Array>;
  readonly ttl: ReadonlyArrays<Float64Array>;
  readonly count: ReadonlyArrays<Float64Array>;
  readonly energy: ReadonlyArrays<Float64Array>;
  readonly rotating: ReadonlyArrays<Uint8Array>;
  readonly speed: ReadonlyArrays<Float64Array>;
  readonly stateMode: ReadonlyArrays<Uint8Array>;
}

export interface FrameDirtyReport {
  readonly slots: readonly number[];
  readonly columns?: Readonly<Partial<Record<EcsColumnName, readonly number[]>>>;
}

export type RawColumnDirtyEntries = readonly (readonly [EcsColumnName, ArrayStateDirty])[];

export interface EcsRowCache {
  slots: (Entity | undefined)[] | undefined;
}

export function createEcsRowCache(seededRows?: readonly Entity[]): EcsRowCache {
  return {
    slots: seededRows ? [...seededRows] : undefined,
  };
}

interface EcsFrameRecord {
  readonly tick: number;
  readonly columns: EcsColumnSnapshot;
  readonly rawDirty: RawColumnDirtyEntries | undefined;
  readonly rowCache: EcsRowCache;
  cachedDirty: FrameDirtyReport | undefined;
  cachedRows: readonly Entity[] | undefined;
}

interface RowFrameDirtyRecord {
  readonly rawDirty: ArrayStateDirty;
  cachedDirty: FrameDirtyReport | undefined;
}

const ecsFrameRecords = new WeakMap<Frame, EcsFrameRecord>();
const rowFrameDirtyRecords = new WeakMap<Frame, RowFrameDirtyRecord>();

export function recordRowFrameDirty(frame: Frame, dirty: ArrayStateDirty): void {
  rowFrameDirtyRecords.set(frame, { rawDirty: dirty, cachedDirty: undefined });
}

export function readFrameColumns(frame: Frame): EcsColumnSnapshot | undefined {
  return ecsFrameRecords.get(frame)?.columns;
}

function collectDirtyReport(
  size: number,
  entries: RawColumnDirtyEntries,
): FrameDirtyReport {
  const columns: Partial<Record<EcsColumnName, readonly number[]>> = {};
  let hasAny = false;
  let bits: Uint32Array | undefined;
  for (const [name, dirty] of entries) {
    if (dirty.isInitial || dirty.isEmpty) continue;
    const indices = dirty.indices();
    if (indices.length === 0) continue;
    columns[name] = indices;
    hasAny = true;
    bits ??= new Uint32Array((size + 31) >>> 5);
    for (const slot of indices) {
      bits[slot >>> 5]! |= 1 << (slot & 31);
    }
  }
  if (!hasAny || !bits) return { slots: [], columns: {} };
  const slots: number[] = [];
  for (let wordIndex = 0; wordIndex < bits.length; wordIndex++) {
    let word = bits[wordIndex]!;
    while (word !== 0) {
      const tz = 31 - Math.clz32(word & -word);
      slots.push((wordIndex << 5) + tz);
      word &= word - 1;
    }
  }
  return { slots, columns };
}

export function readFrameDirty(frame: Frame): FrameDirtyReport | undefined {
  const ecsRecord = ecsFrameRecords.get(frame);
  if (ecsRecord) {
    ecsRecord.cachedDirty ??= ecsRecord.rawDirty
      ? collectDirtyReport(ecsRecord.columns.size, ecsRecord.rawDirty)
      : { slots: [], columns: {} };
    return ecsRecord.cachedDirty;
  }
  const rowRecord = rowFrameDirtyRecords.get(frame);
  if (rowRecord) {
    rowRecord.cachedDirty ??= {
      slots: rowRecord.rawDirty.isInitial ? [] : rowRecord.rawDirty.indices(),
    };
    return rowRecord.cachedDirty;
  }
  return undefined;
}

export function hasMaterializedRows(frame: Frame): boolean {
  const record = ecsFrameRecords.get(frame);
  return record ? record.cachedRows !== undefined : true;
}

export function materializeSlot(columns: EcsColumnSnapshot, slot: number): Entity {
  const m = columns.mask[slot]!;
  const entity: Entity = {
    id: columns.id[slot]!,
    x: columns.x[slot]!,
    y: columns.y[slot]!,
    kind: columns.kindTable[columns.kind[slot]!] ?? "stationary",
  };
  if (m & HAS_ACTIVE) entity.active = columns.active[slot] === 1;
  if (m & HAS_ANGLE) entity.angle = columns.angle[slot];
  if (m & HAS_GENERATION) entity.generation = columns.generation[slot];
  if (m & HAS_VX) entity.vx = columns.vx[slot];
  if (m & HAS_VY) entity.vy = columns.vy[slot];
  if (m & HAS_TTL) entity.ttl = columns.ttl[slot];
  if (m & HAS_COUNT) entity.count = columns.count[slot];
  if (m & HAS_ENERGY) entity.energy = columns.energy[slot];
  if (m & HAS_ROTATING) entity.rotating = columns.rotating[slot] === 1;
  if (m & HAS_SPEED) entity.speed = columns.speed[slot];
  if (m & HAS_STATE_MODE) entity.stateMode = STATE_MODES[columns.stateMode[slot]!];
  return entity;
}

function slotMatchesEntity(columns: EcsColumnSnapshot, slot: number, entity: Entity): boolean {
  if (
    !Object.is(entity.id, columns.id[slot])
    || !Object.is(entity.x, columns.x[slot])
    || !Object.is(entity.y, columns.y[slot])
    || entity.kind !== (columns.kindTable[columns.kind[slot]!] ?? "stationary")
  ) {
    return false;
  }
  const m = columns.mask[slot]!;
  if (((m & HAS_ACTIVE) !== 0 ? columns.active[slot] === 1 : undefined) !== entity.active) return false;
  if (((m & HAS_ANGLE) !== 0) !== ("angle" in entity)) return false;
  if ((m & HAS_ANGLE) !== 0 && !Object.is(entity.angle, columns.angle[slot])) return false;
  if (((m & HAS_GENERATION) !== 0) !== ("generation" in entity)) return false;
  if ((m & HAS_GENERATION) !== 0 && entity.generation !== columns.generation[slot]) return false;
  if (((m & HAS_VX) !== 0) !== ("vx" in entity)) return false;
  if ((m & HAS_VX) !== 0 && !Object.is(entity.vx, columns.vx[slot])) return false;
  if (((m & HAS_VY) !== 0) !== ("vy" in entity)) return false;
  if ((m & HAS_VY) !== 0 && !Object.is(entity.vy, columns.vy[slot])) return false;
  if (((m & HAS_TTL) !== 0) !== ("ttl" in entity)) return false;
  if ((m & HAS_TTL) !== 0 && !Object.is(entity.ttl, columns.ttl[slot])) return false;
  if (((m & HAS_COUNT) !== 0) !== ("count" in entity)) return false;
  if ((m & HAS_COUNT) !== 0 && !Object.is(entity.count, columns.count[slot])) return false;
  if (((m & HAS_ENERGY) !== 0) !== ("energy" in entity)) return false;
  if ((m & HAS_ENERGY) !== 0 && !Object.is(entity.energy, columns.energy[slot])) return false;
  if (((m & HAS_ROTATING) !== 0 ? columns.rotating[slot] === 1 : undefined) !== entity.rotating) return false;
  if (((m & HAS_ROTATING) !== 0) !== ("rotating" in entity)) return false;
  if (((m & HAS_SPEED) !== 0) !== ("speed" in entity)) return false;
  if ((m & HAS_SPEED) !== 0 && !Object.is(entity.speed, columns.speed[slot])) return false;
  const expectedMode = (m & HAS_STATE_MODE) !== 0 ? STATE_MODES[columns.stateMode[slot]!] : undefined;
  if (((m & HAS_STATE_MODE) !== 0) !== ("stateMode" in entity) || entity.stateMode !== expectedMode) return false;
  return true;
}

function materializeRecordRows(record: EcsFrameRecord): readonly Entity[] {
  if (record.cachedRows !== undefined) return record.cachedRows;
  const { size } = record.columns;
  const cache = (record.rowCache.slots ??= new Array<Entity | undefined>(size));
  const rows = new Array<Entity>(size);
  for (let slot = 0; slot < size; slot++) {
    const existing = cache[slot];
    if (existing !== undefined && slotMatchesEntity(record.columns, slot, existing)) {
      rows[slot] = existing;
    } else {
      const created = materializeSlot(record.columns, slot);
      cache[slot] = created;
      rows[slot] = created;
    }
  }
  record.cachedRows = rows;
  return rows;
}

export function createLazyEcsFrame(
  tick: number,
  columns: EcsColumnSnapshot,
  rawDirty: RawColumnDirtyEntries | undefined,
  rowCache: EcsRowCache,
  seededRows?: readonly Entity[],
): Frame {
  const record: EcsFrameRecord = {
    tick,
    columns,
    rawDirty,
    rowCache,
    cachedDirty: rawDirty === undefined ? { slots: [], columns: {} } : undefined,
    cachedRows: seededRows,
  };
  const frame: Frame = {
    tick,
    get rows(): readonly Entity[] {
      return materializeRecordRows(record);
    },
  };
  ecsFrameRecords.set(frame, record);
  return frame;
}

export function isLiveColumnSlot(columns: EcsColumnSnapshot, slot: number): boolean {
  if (!Number.isSafeInteger(slot) || slot < 0 || slot >= columns.size) return false;
  if (columns.id[slot] !== slot) return false;
  const m = columns.mask[slot]!;
  const explicitlyInactive = (m & HAS_ACTIVE) !== 0 && columns.active[slot] === 0;
  if (!explicitlyInactive) return true;
  const k = columns.kind[slot]!;
  return k !== KIND_BALL && k !== KIND_BOID && k !== KIND_CARGO && k !== KIND_PARTICLE;
}

export function slotGeneration(columns: EcsColumnSnapshot, slot: number): number {
  return (columns.mask[slot]! & HAS_GENERATION) !== 0 ? columns.generation[slot]! : 0;
}

function hasColumnComponent(columns: EcsColumnSnapshot, slot: number, component: Component): boolean {
  if (component === "x" || component === "y") return true;
  const m = columns.mask[slot]!;
  switch (component) {
    case "active": return (m & HAS_ACTIVE) !== 0 && columns.active[slot] === 1;
    case "rotating": return (m & HAS_ROTATING) !== 0 && columns.rotating[slot] === 1;
    case "angle": return (m & HAS_ANGLE) !== 0;
    case "vx": return (m & HAS_VX) !== 0;
    case "vy": return (m & HAS_VY) !== 0;
    case "ttl": return (m & HAS_TTL) !== 0;
    case "count": return (m & HAS_COUNT) !== 0;
    case "energy": return (m & HAS_ENERGY) !== 0;
    case "speed": return (m & HAS_SPEED) !== 0;
  }
}

export function* queryColumnEntities(
  columns: EcsColumnSnapshot | undefined,
  { all = [], none = [], any = [] }: ComponentQuery,
): IterableIterator<Entity> {
  if (!columns) return;
  for (let slot = 0; slot < columns.size; slot++) {
    if (
      isLiveColumnSlot(columns, slot)
      && all.every((component) => hasColumnComponent(columns, slot, component))
      && !none.some((component) => hasColumnComponent(columns, slot, component))
      && (any.length === 0 || any.some((component) => hasColumnComponent(columns, slot, component)))
    ) {
      yield materializeSlot(columns, slot);
    }
  }
}

interface MutableColumns {
  size: number;
  kindTable: string[];
  id: Float64Array;
  x: Float64Array;
  y: Float64Array;
  kind: Uint8Array;
  mask: Uint16Array;
  active: Uint8Array;
  angle: Float64Array;
  generation: Uint32Array;
  vx: Float64Array;
  vy: Float64Array;
  ttl: Float64Array;
  count: Float64Array;
  energy: Float64Array;
  rotating: Uint8Array;
  speed: Float64Array;
  stateMode: Uint8Array;
}

function allocateColumns(size: number): MutableColumns {
  return {
    size,
    kindTable: [...KNOWN_KINDS],
    id: new Float64Array(size),
    x: new Float64Array(size),
    y: new Float64Array(size),
    kind: new Uint8Array(size),
    mask: new Uint16Array(size),
    active: new Uint8Array(size),
    angle: new Float64Array(size),
    generation: new Uint32Array(size),
    vx: new Float64Array(size),
    vy: new Float64Array(size),
    ttl: new Float64Array(size),
    count: new Float64Array(size),
    energy: new Float64Array(size),
    rotating: new Uint8Array(size),
    speed: new Float64Array(size),
    stateMode: new Uint8Array(size),
  };
}

export function initEcsColumns(scene: Scene, n: number): MutableColumns {
  const count = rowCount(scene, n);
  const side = Math.sqrt(count);
  const cols = allocateColumns(count);
  for (let slot = 0; slot < count; slot++) {
    cols.id[slot] = slot;
    switch (scene) {
      case "state":
        cols.x[slot] = slot < 2 ? slot : slot + 1;
        cols.y[slot] = 0;
        cols.kind[slot] = KIND_STATIONARY;
        cols.mask[slot] = HAS_ACTIVE | HAS_ANGLE;
        cols.active[slot] = 0;
        cols.angle[slot] = 0;
        break;
      case "kick":
        cols.x[slot] = slot === 0 ? 1 : 2;
        cols.y[slot] = 5;
        cols.kind[slot] = slot === 0 ? KIND_PLAYER : KIND_BALL;
        cols.mask[slot] = HAS_ACTIVE | HAS_GENERATION | HAS_VX | HAS_VY | HAS_TTL;
        cols.active[slot] = Number(slot <= 1);
        cols.generation[slot] = 0;
        cols.vx[slot] = 0;
        cols.vy[slot] = 0;
        cols.ttl[slot] = 0;
        break;
      case "boids": {
        const group = Math.floor(slot / 4);
        const member = slot % 4;
        const x = 1 + (group % 5) * 1.6;
        const y = 1 + (group % 7);
        if (member === 0) {
          cols.x[slot] = x + 0.25;
          cols.y[slot] = y;
          cols.kind[slot] = KIND_FOOD;
          cols.mask[slot] = HAS_ACTIVE | HAS_TTL;
          cols.active[slot] = 1;
          cols.ttl[slot] = 0;
        } else {
          cols.x[slot] = x + (member - 1) * 0.5;
          cols.y[slot] = y + (member - 1) * 0.25;
          cols.kind[slot] = KIND_BOID;
          cols.mask[slot] = HAS_ACTIVE | HAS_GENERATION | HAS_VX | HAS_VY | HAS_ENERGY | HAS_ROTATING | HAS_ANGLE;
          cols.active[slot] = Number(member !== 3);
          cols.generation[slot] = 0;
          cols.vx[slot] = member === 1 ? 0.35 : -0.15;
          cols.vy[slot] = member === 1 ? 0 : 0.25;
          cols.energy[slot] = member === 1 ? 6 : 2;
          cols.rotating[slot] = 1;
          cols.angle[slot] = 0;
        }
        break;
      }
      case "traffic":
        if (slot === 0) {
          cols.x[slot] = 5;
          cols.y[slot] = 5;
          cols.kind[slot] = KIND_SIGNAL;
          cols.mask[slot] = HAS_ACTIVE | HAS_COUNT;
          cols.active[slot] = 0;
          cols.count[slot] = 0;
        } else {
          cols.x[slot] = 4 - (Math.ceil(slot / 2) - 1);
          cols.y[slot] = slot % 2 ? 4 : 6;
          cols.kind[slot] = KIND_VEHICLE;
          cols.mask[slot] = HAS_ACTIVE;
          cols.active[slot] = 1;
        }
        break;
      case "factory":
        cols.x[slot] = slot === 0 ? 0 : slot === count - 1 ? 10 : 1;
        cols.y[slot] = 5;
        cols.kind[slot] = slot === 0 ? KIND_PRODUCER : slot === count - 1 ? KIND_CONSUMER : KIND_CARGO;
        cols.mask[slot] = HAS_ACTIVE | HAS_COUNT | HAS_GENERATION;
        cols.active[slot] = Number(slot === 0 || slot === count - 1);
        cols.count[slot] = 0;
        cols.generation[slot] = 0;
        break;
      case "particles":
        cols.x[slot] = 5;
        cols.y[slot] = 5;
        cols.kind[slot] = KIND_PARTICLE;
        cols.mask[slot] = HAS_ACTIVE | HAS_GENERATION | HAS_TTL;
        cols.active[slot] = 0;
        cols.generation[slot] = 0;
        cols.ttl[slot] = 0;
        break;
      case "life": {
        const x = slot % side;
        const y = Math.floor(slot / side);
        const block = x <= 1 && y <= 1;
        const blinker = x >= 3 && x <= 5 && y === 4;
        cols.x[slot] = x;
        cols.y[slot] = y;
        cols.kind[slot] = KIND_CELL;
        cols.mask[slot] = HAS_ACTIVE;
        cols.active[slot] = Number(block || blinker);
        break;
      }
      case "crowd":
        cols.x[slot] = 4 - Math.floor(slot / 5);
        cols.y[slot] = 3 + (slot % 5);
        cols.kind[slot] = KIND_PEDESTRIAN;
        cols.mask[slot] = HAS_ACTIVE;
        cols.active[slot] = 1;
        break;
    }
  }
  Object.freeze(cols.kindTable);
  return cols;
}

export function columnsFromRows(rows: readonly Entity[]): MutableColumns {
  const cols = allocateColumns(rows.length);
  for (let slot = 0; slot < rows.length; slot++) {
    const row = rows[slot]!;
    cols.id[slot] = row.id;
    cols.x[slot] = row.x;
    cols.y[slot] = row.y;
    let kindIndex = cols.kindTable.indexOf(row.kind);
    if (kindIndex === -1) {
      kindIndex = cols.kindTable.length;
      cols.kindTable.push(row.kind);
    }
    cols.kind[slot] = kindIndex;
    let m = 0;
    if (row.active !== undefined) {
      m |= HAS_ACTIVE;
      cols.active[slot] = Number(row.active);
    }
    if (row.angle !== undefined) {
      m |= HAS_ANGLE;
      cols.angle[slot] = row.angle;
    }
    if (row.generation !== undefined) {
      m |= HAS_GENERATION;
      cols.generation[slot] = row.generation;
    }
    if (row.vx !== undefined) {
      m |= HAS_VX;
      cols.vx[slot] = row.vx;
    }
    if (row.vy !== undefined) {
      m |= HAS_VY;
      cols.vy[slot] = row.vy;
    }
    if (row.ttl !== undefined) {
      m |= HAS_TTL;
      cols.ttl[slot] = row.ttl;
    }
    if (row.count !== undefined) {
      m |= HAS_COUNT;
      cols.count[slot] = row.count;
    }
    if (row.energy !== undefined) {
      m |= HAS_ENERGY;
      cols.energy[slot] = row.energy;
    }
    if (row.rotating !== undefined) {
      m |= HAS_ROTATING;
      cols.rotating[slot] = Number(row.rotating);
    }
    if (row.speed !== undefined) {
      m |= HAS_SPEED;
      cols.speed[slot] = row.speed;
    }
    if (row.stateMode !== undefined) {
      m |= HAS_STATE_MODE;
      cols.stateMode[slot] = encodeStateMode(row.stateMode);
    }
    cols.mask[slot] = m;
  }
  Object.freeze(cols.kindTable);
  return cols;
}

export class EcsTickWork {
  readonly base: EcsColumnSnapshot;
  readonly tick: number;
  readonly input: Input | undefined;

  x: ReadonlyArrays<Float64Array>;
  y: ReadonlyArrays<Float64Array>;
  kind: ReadonlyArrays<Uint8Array>;
  mask: ReadonlyArrays<Uint16Array>;
  active: ReadonlyArrays<Uint8Array>;
  angle: ReadonlyArrays<Float64Array>;
  generation: ReadonlyArrays<Uint32Array>;
  vx: ReadonlyArrays<Float64Array>;
  vy: ReadonlyArrays<Float64Array>;
  ttl: ReadonlyArrays<Float64Array>;
  count: ReadonlyArrays<Float64Array>;
  energy: ReadonlyArrays<Float64Array>;
  rotating: ReadonlyArrays<Uint8Array>;
  speed: ReadonlyArrays<Float64Array>;
  stateMode: ReadonlyArrays<Uint8Array>;

  xDirty = false;
  yDirty = false;
  kindDirty = false;
  maskDirty = false;
  activeDirty = false;
  angleDirty = false;
  generationDirty = false;
  vxDirty = false;
  vyDirty = false;
  ttlDirty = false;
  countDirty = false;
  energyDirty = false;
  rotatingDirty = false;
  speedDirty = false;
  stateModeDirty = false;

  // Same-tick inter-system working scratch passed explicitly through EcsTickWork
  stateTouchedSlots: number[] = [];
  kickSpawnedSlot = -1;
  boidMovingSlots: number[] = [];
  boidVelX: Float64Array | undefined;
  boidVelY: Float64Array | undefined;
  boidNeighborCount: Uint32Array | undefined;
  boidSepX: Float64Array | undefined;
  boidSepY: Float64Array | undefined;
  boidAlignX: Float64Array | undefined;
  boidAlignY: Float64Array | undefined;
  boidCohX: Float64Array | undefined;
  boidCohY: Float64Array | undefined;
  trafficGreen = false;
  trafficSignalX = 5;
  factoryStock = 0;
  factoryConsumed = 0;

  constructor(base: EcsColumnSnapshot, tick: number, input: Input | undefined) {
    this.base = base;
    this.tick = tick;
    this.input = input;
    this.x = base.x;
    this.y = base.y;
    this.kind = base.kind;
    this.mask = base.mask;
    this.active = base.active;
    this.angle = base.angle;
    this.generation = base.generation;
    this.vx = base.vx;
    this.vy = base.vy;
    this.ttl = base.ttl;
    this.count = base.count;
    this.energy = base.energy;
    this.rotating = base.rotating;
    this.speed = base.speed;
    this.stateMode = base.stateMode;
  }

  private ensureMask(): Uint16Array {
    if (!this.maskDirty) {
      this.mask = this.base.mask.slice();
      this.maskDirty = true;
    }
    return this.mask as Uint16Array;
  }

  private addMaskBit(slot: number, bit: number): void {
    const current = this.mask[slot]!;
    if ((current & bit) === 0) {
      this.ensureMask()[slot] = current | bit;
    }
  }

  private clearMaskBit(slot: number, bit: number): boolean {
    const current = this.mask[slot]!;
    if ((current & bit) !== 0) {
      this.ensureMask()[slot] = current & ~bit;
      return true;
    }
    return false;
  }

  setX(slot: number, value: number): void {
    if (Object.is(this.x[slot], value)) return;
    if (!this.xDirty) {
      this.x = this.base.x.slice();
      this.xDirty = true;
    }
    (this.x as Float64Array)[slot] = value;
  }

  setY(slot: number, value: number): void {
    if (Object.is(this.y[slot], value)) return;
    if (!this.yDirty) {
      this.y = this.base.y.slice();
      this.yDirty = true;
    }
    (this.y as Float64Array)[slot] = value;
  }

  setKind(slot: number, code: number): void {
    if (this.kind[slot] === code) return;
    if (!this.kindDirty) {
      this.kind = this.base.kind.slice();
      this.kindDirty = true;
    }
    (this.kind as Uint8Array)[slot] = code;
  }

  setActive(slot: number, value: boolean): void {
    this.addMaskBit(slot, HAS_ACTIVE);
    const encoded = Number(value);
    if (this.active[slot] === encoded) return;
    if (!this.activeDirty) {
      this.active = this.base.active.slice();
      this.activeDirty = true;
    }
    (this.active as Uint8Array)[slot] = encoded;
  }

  setAngle(slot: number, value: number): void {
    this.addMaskBit(slot, HAS_ANGLE);
    if (Object.is(this.angle[slot], value)) return;
    if (!this.angleDirty) {
      this.angle = this.base.angle.slice();
      this.angleDirty = true;
    }
    (this.angle as Float64Array)[slot] = value;
  }

  bumpGeneration(slot: number): number {
    const prev = (this.mask[slot]! & HAS_GENERATION) !== 0 ? this.generation[slot]! : 0;
    const next = prev + 1;
    this.addMaskBit(slot, HAS_GENERATION);
    if (this.generation[slot] !== next) {
      if (!this.generationDirty) {
        this.generation = this.base.generation.slice();
        this.generationDirty = true;
      }
      (this.generation as Uint32Array)[slot] = next;
    }
    return next;
  }

  setVx(slot: number, value: number): void {
    this.addMaskBit(slot, HAS_VX);
    if (Object.is(this.vx[slot], value)) return;
    if (!this.vxDirty) {
      this.vx = this.base.vx.slice();
      this.vxDirty = true;
    }
    (this.vx as Float64Array)[slot] = value;
  }

  setVy(slot: number, value: number): void {
    this.addMaskBit(slot, HAS_VY);
    if (Object.is(this.vy[slot], value)) return;
    if (!this.vyDirty) {
      this.vy = this.base.vy.slice();
      this.vyDirty = true;
    }
    (this.vy as Float64Array)[slot] = value;
  }

  setTtl(slot: number, value: number): void {
    this.addMaskBit(slot, HAS_TTL);
    if (Object.is(this.ttl[slot], value)) return;
    if (!this.ttlDirty) {
      this.ttl = this.base.ttl.slice();
      this.ttlDirty = true;
    }
    (this.ttl as Float64Array)[slot] = value;
  }

  setCount(slot: number, value: number): void {
    this.addMaskBit(slot, HAS_COUNT);
    if (Object.is(this.count[slot], value)) return;
    if (!this.countDirty) {
      this.count = this.base.count.slice();
      this.countDirty = true;
    }
    (this.count as Float64Array)[slot] = value;
  }

  setEnergy(slot: number, value: number): void {
    this.addMaskBit(slot, HAS_ENERGY);
    if (Object.is(this.energy[slot], value)) return;
    if (!this.energyDirty) {
      this.energy = this.base.energy.slice();
      this.energyDirty = true;
    }
    (this.energy as Float64Array)[slot] = value;
  }

  setRotating(slot: number, attached: boolean): void {
    if (attached) {
      this.addMaskBit(slot, HAS_ROTATING);
      if (this.rotating[slot] !== 1) {
        if (!this.rotatingDirty) {
          this.rotating = this.base.rotating.slice();
          this.rotatingDirty = true;
        }
        (this.rotating as Uint8Array)[slot] = 1;
      }
    } else if (this.clearMaskBit(slot, HAS_ROTATING) && this.rotating[slot] !== 0) {
      if (!this.rotatingDirty) {
        this.rotating = this.base.rotating.slice();
        this.rotatingDirty = true;
      }
      (this.rotating as Uint8Array)[slot] = 0;
    }
  }

  setSpeed(slot: number, value: number | undefined): void {
    if (value !== undefined) {
      this.addMaskBit(slot, HAS_SPEED);
      if (!Object.is(this.speed[slot], value)) {
        if (!this.speedDirty) {
          this.speed = this.base.speed.slice();
          this.speedDirty = true;
        }
        (this.speed as Float64Array)[slot] = value;
      }
    } else if (this.clearMaskBit(slot, HAS_SPEED) && !Object.is(this.speed[slot], 0)) {
      if (!this.speedDirty) {
        this.speed = this.base.speed.slice();
        this.speedDirty = true;
      }
      (this.speed as Float64Array)[slot] = 0;
    }
  }

  setStateMode(slot: number, mode: StateMode | undefined): void {
    if (mode === undefined) return;
    this.addMaskBit(slot, HAS_STATE_MODE);
    const code = encodeStateMode(mode);
    if (this.stateMode[slot] === code) return;
    if (!this.stateModeDirty) {
      this.stateMode = this.base.stateMode.slice();
      this.stateModeDirty = true;
    }
    (this.stateMode as Uint8Array)[slot] = code;
  }
}

export type EcsSystemFn = (work: EcsTickWork) => void;

const bounded = (value: number, max = 10) => Math.min(max, Math.max(0, value));

function runStateToggle(work: EcsTickWork): void {
  const { base, input } = work;
  const hasCenter = input?.center !== undefined;
  const center = input?.center ?? 0;
  const radius = input?.radius ?? 0;
  const inputMode = input?.stateMode;
  for (let slot = 0; slot < base.size; slot++) {
    const m = base.mask[slot]!;
    const prevActive = (m & HAS_ACTIVE) !== 0 && base.active[slot] === 1;
    const prevMode = (m & HAS_STATE_MODE) !== 0 ? STATE_MODES[base.stateMode[slot]!] : undefined;
    const toggled = hasCenter && Math.abs(base.x[slot]! - center) <= radius;
    const mode = inputMode ?? prevMode;
    const active = toggled ? !prevActive : prevActive;
    if (!active && !toggled && mode === prevMode) continue;

    work.stateTouchedSlots.push(slot);
    work.setActive(slot, active);
    work.setKind(slot, active ? KIND_ROTATING : KIND_STATIONARY);
    if (mode !== undefined) work.setStateMode(slot, mode);
    work.setRotating(slot, mode === "attachment" && active);
    work.setSpeed(slot, mode === "value" ? Number(active) : undefined);
  }
}

function runStateRotate(work: EcsTickWork): void {
  for (const slot of work.stateTouchedSlots) {
    const m = work.mask[slot]!;
    const mode = (m & HAS_STATE_MODE) !== 0 ? STATE_MODES[work.stateMode[slot]!] : undefined;
    const rotation = mode === "attachment"
      ? Number((m & HAS_ROTATING) !== 0)
      : mode === "value"
        ? ((m & HAS_SPEED) !== 0 ? work.speed[slot]! : 0)
        : Number(work.active[slot] === 1);
    const prevAngle = (m & HAS_ANGLE) !== 0 ? work.angle[slot]! : 0;
    work.setAngle(slot, prevAngle + rotation);
  }
}

function runKickPlayer(work: EcsTickWork): void {
  const { base, input } = work;
  if (base.size < 1) return;
  const action = input?.action;
  const dx = Number(action === "right") - Number(action === "left");
  const dy = Number(action === "down") - Number(action === "up");
  if (!dx && !dy) return;
  const px = base.x[0]!;
  const py = base.y[0]!;
  const nx = bounded(px + dx);
  const ny = bounded(py + dy);
  if ((nx !== px || ny !== py) && (nx !== 5 || ny < 3 || ny > 7)) {
    work.setX(0, nx);
    work.setY(0, ny);
  }
}

function runKickSpawn(work: EcsTickWork): void {
  const { base, input } = work;
  if (base.size < 2 || input?.action !== "spawn") return;
  const px = base.x[0]!;
  const py = base.y[0]!;
  for (let slot = 1; slot < base.size; slot++) {
    const active = (base.mask[slot]! & HAS_ACTIVE) !== 0 && base.active[slot] === 1;
    if (active) continue;
    const right = px < 10 && !(px === 4 && py >= 3 && py <= 7);
    work.setActive(slot, true);
    work.bumpGeneration(slot);
    work.setTtl(slot, 0);
    work.setX(slot, bounded(px + (right ? 1 : -1)));
    work.setY(slot, py);
    work.setVx(slot, 0);
    work.setVy(slot, 0);
    work.kickSpawnedSlot = slot;
    return;
  }
}

function runKickPhysics(work: EcsTickWork): void {
  const { base, input } = work;
  if (base.size < 2) return;
  const px = base.x[0]!;
  const py = base.y[0]!;
  const isKick = input?.action === "kick";
  for (let slot = 1; slot < base.size; slot++) {
    if (slot === work.kickSpawnedSlot) continue;
    const m = base.mask[slot]!;
    if ((m & HAS_ACTIVE) === 0 || base.active[slot] !== 1) continue;
    const bx = base.x[slot]!;
    const by = base.y[slot]!;
    const offsetX = bx - px;
    const offsetY = by - py;
    const distance = Math.hypot(offsetX, offsetY);
    const kicked = isKick && distance <= 1.25;
    const ttl = kicked ? 8 : ((m & HAS_TTL) !== 0 ? base.ttl[slot]! : 0);
    if (ttl <= 0) continue;

    let vx = kicked ? (distance ? (2 * offsetX) / distance : 2) : ((m & HAS_VX) !== 0 ? base.vx[slot]! : 0);
    let vy = kicked ? (distance ? (2 * offsetY) / distance : 0) : ((m & HAS_VY) !== 0 ? base.vy[slot]! : 0);
    let x = bx + vx;
    let y = by + vy;
    if ((bx < 5 && x >= 5) || (bx > 5 && x <= 5)) {
      const hitY = by + (vy * (5 - bx)) / vx;
      if (hitY >= 3 && hitY <= 7) {
        x = 10 - x;
        vx = -vx;
      }
    }
    if (x < 0 || x > 10) {
      x = x < 0 ? -x : 20 - x;
      vx = -vx;
    }
    if (y < 0 || y > 10) {
      y = y < 0 ? -y : 20 - y;
      vy = -vy;
    }
    work.setX(slot, x);
    work.setY(slot, y);
    work.setVx(slot, vx * 0.75);
    work.setVy(slot, vy * 0.75);
    work.setTtl(slot, ttl - 1);
    work.setActive(slot, ttl > 1);
  }
}

function runBoidsLifecycle(work: EcsTickWork): void {
  const { base, input } = work;
  const action = input?.action;
  const { size } = base;
  const velX = new Float64Array(size);
  const velY = new Float64Array(size);
  const neighborCount = new Uint32Array(size);
  const sepX = new Float64Array(size);
  const sepY = new Float64Array(size);
  const alignX = new Float64Array(size);
  const alignY = new Float64Array(size);
  const cohX = new Float64Array(size);
  const cohY = new Float64Array(size);
  work.boidVelX = velX;
  work.boidVelY = velY;
  work.boidNeighborCount = neighborCount;
  work.boidSepX = sepX;
  work.boidSepY = sepY;
  work.boidAlignX = alignX;
  work.boidAlignY = alignY;
  work.boidCohX = cohX;
  work.boidCohY = cohY;

  const isBaseActive = (idx: number) =>
    idx < size && (base.mask[idx]! & HAS_ACTIVE) !== 0 && base.active[idx] === 1;

  let edited = false;
  for (let slot = 0; slot < size; slot++) {
    const member = slot % 4;
    const foodIdx = slot - member;
    const foragerIdx = foodIdx + 1;
    const hasForager = foragerIdx < size;
    const foodActive = isBaseActive(foodIdx);
    const foragerActive = isBaseActive(foragerIdx);
    const feeding = foodActive && foragerActive
      && Math.hypot(base.x[foodIdx]! - base.x[foragerIdx]!, base.y[foodIdx]! - base.y[foragerIdx]!) <= 0.45;

    if (member === 0) {
      if (feeding) {
        work.setActive(slot, false);
        work.setTtl(slot, 10);
      } else if (!foodActive) {
        const prevTtl = (base.mask[slot]! & HAS_TTL) !== 0 ? base.ttl[slot]! : 1;
        const ttl = prevTtl - 1;
        work.setActive(slot, ttl === 0);
        work.setTtl(slot, ttl);
      }
      continue;
    }

    const foragerBaseEnergy = hasForager && (base.mask[foragerIdx]! & HAS_ENERGY) !== 0
      ? base.energy[foragerIdx]!
      : 0;
    const parentEnergy = foragerBaseEnergy + (feeding ? 4 : 0) - 0.25;
    const childIdx = foodIdx + 3;
    const breeding = foragerActive
      && parentEnergy >= 8
      && childIdx < size
      && !isBaseActive(childIdx)
      && action !== "despawn";

    const slotActive = isBaseActive(slot);
    if (!slotActive) {
      if ((member === 3 && breeding) || (action === "spawn" && !edited)) {
        const refX = hasForager ? base.x[foragerIdx]! : base.x[slot]!;
        const refY = hasForager ? base.y[foragerIdx]! : base.y[slot]!;
        work.setActive(slot, true);
        work.setRotating(slot, true);
        work.bumpGeneration(slot);
        work.setEnergy(slot, 4);
        work.setX(slot, bounded(refX + 0.5));
        work.setY(slot, refY);
        work.setVx(slot, 0.1);
        work.setVy(slot, 0);
        work.setAngle(slot, 0);
        if (action === "spawn") edited = true;
      }
      continue;
    }

    if (!edited && action === "despawn") {
      work.setActive(slot, false);
      edited = true;
      continue;
    }

    const m = base.mask[slot]!;
    let rotating = (m & HAS_ROTATING) !== 0 && base.rotating[slot] === 1;
    let rotatingEdited = false;
    if (!edited && ((action === "detach" && rotating) || (action === "attach" && !rotating))) {
      rotating = action === "attach";
      rotatingEdited = true;
      edited = true;
    }

    const prevEnergy = (m & HAS_ENERGY) !== 0 ? base.energy[slot]! : 0;
    const energy = member === 1 ? parentEnergy - (breeding ? 4 : 0) : prevEnergy - 0.25;
    if (energy <= 0) {
      work.setActive(slot, false);
      work.setEnergy(slot, 0);
      continue;
    }

    // The attach/detach edit is recorded only on a row that survives the tick, as the shared simulation does.
    if (rotatingEdited) work.setRotating(slot, rotating);
    work.setEnergy(slot, energy);
    if (!rotating) {
      work.setRotating(slot, false);
      continue;
    }

    velX[slot] = (m & HAS_VX) !== 0 ? base.vx[slot]! : 0;
    velY[slot] = (m & HAS_VY) !== 0 ? base.vy[slot]! : 0;
    work.boidMovingSlots.push(slot);

    // Precompute fixed neighbor aggregates from tick-start snapshot so steering order comparison isolates rule composition
    const rx = base.x[slot]!;
    const ry = base.y[slot]!;
    let count = 0;
    let sx = 0;
    let sy = 0;
    let ax = 0;
    let ay = 0;
    let cx = 0;
    let cy = 0;
    for (let other = 0; other < size; other++) {
      if (other === slot || !isBaseActive(other) || base.kind[other] !== KIND_BOID) continue;
      const dx = base.x[other]! - rx;
      const dy = base.y[other]! - ry;
      const sq = dx * dx + dy * dy;
      if (sq > 4) continue;
      count++;
      if (sq < 1) {
        sx += dx;
        sy += dy;
      }
      const om = base.mask[other]!;
      ax += (om & HAS_VX) !== 0 ? base.vx[other]! : 0;
      ay += (om & HAS_VY) !== 0 ? base.vy[other]! : 0;
      cx += dx;
      cy += dy;
    }
    neighborCount[slot] = count;
    if (count > 0) {
      sepX[slot] = sx;
      sepY[slot] = sy;
      alignX[slot] = ax;
      alignY[slot] = ay;
      cohX[slot] = cx;
      cohY[slot] = cy;
    }
  }
}

function runBoidsSeparation(work: EcsTickWork): void {
  if (work.input?.separation === false) return;
  const { boidMovingSlots, boidVelX, boidVelY, boidNeighborCount, boidSepX, boidSepY } = work;
  if (!boidVelX || !boidVelY || !boidNeighborCount || !boidSepX || !boidSepY) return;
  for (const slot of boidMovingSlots) {
    const count = boidNeighborCount[slot]!;
    if (!count) continue;
    const avgX = boidSepX[slot]! / count;
    const avgY = boidSepY[slot]! / count;
    boidVelX[slot] -= avgX * 0.18;
    boidVelY[slot] -= avgY * 0.18;
  }
}

function runBoidsAlignment(work: EcsTickWork): void {
  if (work.input?.alignment === false) return;
  const { boidMovingSlots, boidVelX, boidVelY, boidNeighborCount, boidAlignX, boidAlignY } = work;
  if (!boidVelX || !boidVelY || !boidNeighborCount || !boidAlignX || !boidAlignY) return;
  for (const slot of boidMovingSlots) {
    const count = boidNeighborCount[slot]!;
    if (!count) continue;
    const avgX = boidAlignX[slot]! / count;
    const avgY = boidAlignY[slot]! / count;
    boidVelX[slot] += (avgX - boidVelX[slot]!) * 0.2;
    boidVelY[slot] += (avgY - boidVelY[slot]!) * 0.2;
  }
}

function runBoidsCohesion(work: EcsTickWork): void {
  if (work.input?.cohesion === false) return;
  const { boidMovingSlots, boidVelX, boidVelY, boidNeighborCount, boidCohX, boidCohY } = work;
  if (!boidVelX || !boidVelY || !boidNeighborCount || !boidCohX || !boidCohY) return;
  for (const slot of boidMovingSlots) {
    const count = boidNeighborCount[slot]!;
    if (!count) continue;
    const avgX = boidCohX[slot]! / count;
    const avgY = boidCohY[slot]! / count;
    boidVelX[slot] += avgX * 0.06;
    boidVelY[slot] += avgY * 0.06;
  }
}

function runBoidsIntegrate(work: EcsTickWork): void {
  const { base, boidMovingSlots, boidVelX, boidVelY } = work;
  if (!boidVelX || !boidVelY) return;
  for (const slot of boidMovingSlots) {
    const rawVx = boidVelX[slot]!;
    const rawVy = boidVelY[slot]!;
    const speed = Math.max(1, Math.hypot(rawVx, rawVy) / 0.55);
    const vx = rawVx / speed;
    const vy = rawVy / speed;
    work.setX(slot, (base.x[slot]! + vx + 10) % 10);
    work.setY(slot, (base.y[slot]! + vy + 10) % 10);
    work.setVx(slot, vx);
    work.setVy(slot, vy);
    work.setAngle(slot, Math.atan2(vy, vx));
  }
}

function runTrafficSignal(work: EcsTickWork): void {
  const { base, tick, input } = work;
  if (base.size < 1) return;
  const m = base.mask[0]!;
  const prevCount = (m & HAS_COUNT) !== 0 ? base.count[0]! : 0;
  const prevActive = (m & HAS_ACTIVE) !== 0 && base.active[0] === 1;
  const offset = prevCount + (input?.action === "signal" ? 3 : 0);
  const green = Math.floor((tick - 1 + offset) / 3) % 2 === 1;
  work.trafficGreen = green;
  work.trafficSignalX = base.x[0]!;
  if (green !== prevActive || offset !== prevCount) {
    work.setActive(0, green);
    work.setCount(0, offset);
  }
}

function runTrafficVehicles(work: EcsTickWork): void {
  const { base, trafficGreen, trafficSignalX } = work;
  let upper = Number.POSITIVE_INFINITY;
  let lower = Number.POSITIVE_INFINITY;
  for (let slot = 1; slot < base.size; slot++) {
    if ((base.mask[slot]! & HAS_ACTIVE) === 0 || base.active[slot] !== 1) continue;
    const carX = base.x[slot]!;
    const carY = base.y[slot]!;
    const leader = carY === 4 ? upper : lower;
    const limit = carX <= trafficSignalX && !trafficGreen ? trafficSignalX : 10;
    const x = Math.min(carX + 1, limit, leader - 1);
    if (x !== carX) {
      work.setX(slot, x);
      work.setActive(slot, x < 10);
    }
    if (x === 10) continue;
    if (carY === 4) upper = x;
    else lower = x;
  }
}

function runFactoryTransport(work: EcsTickWork): void {
  const { base, input } = work;
  if (base.size < 3) return;
  const end = base.size - 1;
  const capacity = input?.action === "bottleneck" ? 0 : 1;
  const producerPrev = (base.mask[0]! & HAS_COUNT) !== 0 ? base.count[0]! : 0;
  let stock = producerPrev + 1;
  let consumed = 0;
  let launched = false;

  for (let slot = 1; slot < end; slot++) {
    const active = (base.mask[slot]! & HAS_ACTIVE) !== 0 && base.active[slot] === 1;
    if (!active) {
      if (launched) continue;
      work.setX(slot, 1);
      work.setActive(slot, true);
      work.bumpGeneration(slot);
      work.setCount(slot, 1);
      stock--;
      launched = true;
    } else if (base.x[slot]! >= 9) {
      if (consumed >= capacity) continue;
      work.setX(slot, 10);
      work.setActive(slot, false);
      work.setCount(slot, 0);
      consumed++;
    } else {
      work.setX(slot, base.x[slot]! + 2);
    }
  }
  work.factoryStock = stock;
  work.factoryConsumed = consumed;
}

function runFactoryLedger(work: EcsTickWork): void {
  const { base, factoryStock, factoryConsumed } = work;
  if (base.size < 3) return;
  const end = base.size - 1;
  const producerPrev = (base.mask[0]! & HAS_COUNT) !== 0 ? base.count[0]! : 0;
  if (factoryStock !== producerPrev) work.setCount(0, factoryStock);
  if (factoryConsumed > 0) {
    const consumerPrev = (base.mask[end]! & HAS_COUNT) !== 0 ? base.count[end]! : 0;
    work.setCount(end, consumerPrev + factoryConsumed);
  }
}

function runParticlesMove(work: EcsTickWork): void {
  const { base } = work;
  for (let slot = 0; slot < base.size; slot++) {
    const m = base.mask[slot]!;
    if ((m & HAS_ACTIVE) === 0 || base.active[slot] !== 1) continue;
    const ttl = ((m & HAS_TTL) !== 0 ? base.ttl[slot]! : 1) - 1;
    const vx = (m & HAS_VX) !== 0 ? base.vx[slot]! : 0;
    const vy = (m & HAS_VY) !== 0 ? base.vy[slot]! : 0;
    work.setX(slot, base.x[slot]! + vx);
    work.setY(slot, base.y[slot]! + vy);
    work.setTtl(slot, ttl);
    work.setActive(slot, ttl > 0);
  }
}

function runParticlesEmit(work: EcsTickWork): void {
  const { base, tick, input } = work;
  let remaining = input?.action === "burst" ? Math.max(0, Math.floor(input.burstCount ?? 4)) : 0;
  if (remaining <= 0) return;
  for (let slot = 0; slot < base.size && remaining > 0; slot++) {
    const wasActive = (base.mask[slot]! & HAS_ACTIVE) !== 0 && base.active[slot] === 1;
    if (wasActive) continue;
    const angle = ((base.id[slot]! + tick) % 8) * (Math.PI / 4);
    work.setX(slot, 5);
    work.setY(slot, 5);
    work.setAngle(slot, angle);
    work.setVx(slot, Math.cos(angle));
    work.setVy(slot, Math.sin(angle));
    work.setTtl(slot, 3);
    work.setActive(slot, true);
    work.bumpGeneration(slot);
    remaining--;
  }
}

function runLifeGeneration(work: EcsTickWork): void {
  const { base } = work;
  const side = Math.sqrt(base.size);
  for (let slot = 0; slot < base.size; slot++) {
    const cx = base.x[slot]!;
    const cy = base.y[slot]!;
    let neighbors = 0;
    const minY = Math.max(0, cy - 1);
    const maxY = Math.min(side - 1, cy + 1);
    const minX = Math.max(0, cx - 1);
    const maxX = Math.min(side - 1, cx + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const neighbor = y * side + x;
        if (neighbor !== slot && (base.mask[neighbor]! & HAS_ACTIVE) !== 0 && base.active[neighbor] === 1) {
          neighbors++;
        }
      }
    }
    const hadActiveBit = (base.mask[slot]! & HAS_ACTIVE) !== 0;
    const prevActive = hadActiveBit && base.active[slot] === 1;
    const nextActive = neighbors === 3 || (neighbors === 2 && prevActive);
    if (!hadActiveBit || nextActive !== prevActive) {
      work.setActive(slot, nextActive);
    }
  }
}

function runCrowdNavigate(work: EcsTickWork): void {
  const { base } = work;
  let crossed = false;
  for (let slot = 0; slot < base.size; slot++) {
    if ((base.mask[slot]! & HAS_ACTIVE) === 0 || base.active[slot] !== 1) continue;
    let x = base.x[slot]!;
    let y = base.y[slot]!;
    if (x >= 5) x++;
    else if (x < 4) x++;
    else if (y !== 5) y += Math.sign(5 - y);
    else if (!crossed) {
      x++;
      crossed = true;
    }
    if (x !== base.x[slot] || y !== base.y[slot]) {
      work.setX(slot, x);
      work.setY(slot, y);
      work.setActive(slot, x < 10);
      if (x === 10) work.setKind(slot, KIND_ARRIVED);
    }
  }
}

export const defaultSystemRegistry: Readonly<Record<string, EcsSystemFn>> = Object.freeze({
  "state:toggle": runStateToggle,
  "state:rotate": runStateRotate,
  "kick:player": runKickPlayer,
  "kick:spawn": runKickSpawn,
  "kick:physics": runKickPhysics,
  "boids:lifecycle": runBoidsLifecycle,
  "boids:separation": runBoidsSeparation,
  "boids:alignment": runBoidsAlignment,
  "boids:cohesion": runBoidsCohesion,
  "boids:integrate": runBoidsIntegrate,
  "traffic:signal": runTrafficSignal,
  "traffic:vehicles": runTrafficVehicles,
  "factory:transport": runFactoryTransport,
  "factory:ledger": runFactoryLedger,
  "particles:move": runParticlesMove,
  "particles:emit": runParticlesEmit,
  "life:generation": runLifeGeneration,
  "crowd:navigate": runCrowdNavigate,
});

const boidRuleSystemIds: Readonly<Record<FlockSystem, string>> = {
  separation: "boids:separation",
  alignment: "boids:alignment",
  cohesion: "boids:cohesion",
};

const boidSteeringIdSet = new Set<string>(Object.values(boidRuleSystemIds));

export function sceneSystemIds(scene: Scene): readonly string[] {
  switch (scene) {
    case "state": return ["state:toggle", "state:rotate"];
    case "kick": return ["kick:player", "kick:spawn", "kick:physics"];
    case "boids": return [
      "boids:lifecycle",
      "boids:separation",
      "boids:alignment",
      "boids:cohesion",
      "boids:integrate",
    ];
    case "traffic": return ["traffic:signal", "traffic:vehicles"];
    case "factory": return ["factory:transport", "factory:ledger"];
    case "particles": return ["particles:move", "particles:emit"];
    case "life": return ["life:generation"];
    case "crowd": return ["crowd:navigate"];
  }
}

export interface EcsTickPort {
  advance: Signal<[tick: number, input: Input | undefined]>;
  replaceSystems: Signal<[systemIds: readonly string[]]>;
}

export const ecsTickPort = Behavon.createPort<EcsTickPort>({
  advance: Behavon.SignalType(),
  replaceSystems: Behavon.SignalType(),
});

export interface EcsModelInput {
  readonly scene: Scene;
  readonly initialTick: number;
  readonly initialColumns: EcsColumnSnapshot;
  readonly initialSystemIds?: readonly string[];
  readonly registry?: Readonly<Record<string, EcsSystemFn>>;
  commit(tick: number, columns: EcsColumnSnapshot, rawDirty: RawColumnDirtyEntries, systemIds: readonly string[]): void;
  stopped(): void;
}

export const EcsWorldModel: Model<EcsModelInput, undefined, EcsTickPort> = ({
  scene,
  initialTick,
  initialColumns,
  initialSystemIds,
  registry = defaultSystemRegistry,
  commit,
  stopped,
}) => {
  // C module: separate Structure-of-Arrays component columns with independent copy-on-write and dirty tracking
  const [x, setX, xDirty] = Behavon.useArrayState(initialColumns.x);
  const [y, setY, yDirty] = Behavon.useArrayState(initialColumns.y);
  const [kind, setKind, kindDirty] = Behavon.useArrayState(initialColumns.kind);
  const [mask, setMask, maskDirty] = Behavon.useArrayState(initialColumns.mask);
  const [active, setActive, activeDirty] = Behavon.useArrayState(initialColumns.active);
  const [angle, setAngle, angleDirty] = Behavon.useArrayState(initialColumns.angle);
  // E module: per-slot generation counter combined with explicit active + kind retirement rules
  const [generation, setGeneration, generationDirty] = Behavon.useArrayState(initialColumns.generation);
  const [vx, setVx, vxDirty] = Behavon.useArrayState(initialColumns.vx);
  const [vy, setVy, vyDirty] = Behavon.useArrayState(initialColumns.vy);
  const [ttl, setTtl, ttlDirty] = Behavon.useArrayState(initialColumns.ttl);
  const [count, setCount, countDirty] = Behavon.useArrayState(initialColumns.count);
  const [energy, setEnergy, energyDirty] = Behavon.useArrayState(initialColumns.energy);
  const [rotating, setRotating, rotatingDirty] = Behavon.useArrayState(initialColumns.rotating);
  const [speed, setSpeed, speedDirty] = Behavon.useArrayState(initialColumns.speed);
  const [stateMode, setStateMode, stateModeDirty] = Behavon.useArrayState(initialColumns.stateMode);

  // S module: serializable system IDs in execution order, separated from registry functions
  const [systemIds, setSystemIds] = Behavon.useArrayState<readonly string[]>(
    initialSystemIds ?? sceneSystemIds(scene),
  );
  const [tick, setTick] = Behavon.useState(initialTick);
  const running = Behavon.useMutable(false);

  const columns = Behavon.useMemo<EcsColumnSnapshot>(() => ({
    size: initialColumns.size,
    kindTable: initialColumns.kindTable,
    id: initialColumns.id,
    x,
    y,
    kind,
    mask,
    active,
    angle,
    generation,
    vx,
    vy,
    ttl,
    count,
    energy,
    rotating,
    speed,
    stateMode,
  }), [
    active,
    angle,
    count,
    energy,
    generation,
    initialColumns.id,
    initialColumns.kindTable,
    initialColumns.size,
    kind,
    mask,
    rotating,
    speed,
    stateMode,
    ttl,
    vx,
    vy,
    x,
    y,
  ]);

  const rawDirty = Behavon.useMemo<RawColumnDirtyEntries>(() => [
    ["x", xDirty],
    ["y", yDirty],
    ["kind", kindDirty],
    ["mask", maskDirty],
    ["active", activeDirty],
    ["angle", angleDirty],
    ["generation", generationDirty],
    ["vx", vxDirty],
    ["vy", vyDirty],
    ["ttl", ttlDirty],
    ["count", countDirty],
    ["energy", energyDirty],
    ["rotating", rotatingDirty],
    ["speed", speedDirty],
    ["stateMode", stateModeDirty],
  ], [
    activeDirty,
    angleDirty,
    countDirty,
    energyDirty,
    generationDirty,
    kindDirty,
    maskDirty,
    rotatingDirty,
    speedDirty,
    stateModeDirty,
    ttlDirty,
    vxDirty,
    vyDirty,
    xDirty,
    yDirty,
  ]);

  const replaceSystems = Behavon.useCallback((nextIds: readonly string[]) => {
    for (const id of nextIds) {
      if (typeof registry[id] !== "function") {
        throw new RangeError(`Unknown ECS system ID: ${id}`);
      }
    }
    setSystemIds([], [...nextIds]);
  }, [registry, setSystemIds]);

  const advance = Behavon.useCallback((nextTick: number, input: Input | undefined) => {
    if (running.get()) {
      throw new Error("ECS tick re-entry is not allowed while a tick is executing");
    }
    running.set(true);
    try {
      const work = new EcsTickWork(columns, nextTick, input);
      const customFlockOrder = scene === "boids" && input?.systemOrder !== undefined
        ? enabledFlockSystems(input).map((rule) => boidRuleSystemIds[rule])
        : undefined;
      let flockDispatched = false;

      for (const id of systemIds) {
        if (customFlockOrder !== undefined && boidSteeringIdSet.has(id)) {
          if (!flockDispatched) {
            flockDispatched = true;
            for (const orderedId of customFlockOrder) {
              const fn = registry[orderedId];
              if (!fn) throw new RangeError(`Unknown ECS system ID: ${orderedId}`);
              fn(work);
            }
          }
          continue;
        }
        const fn = registry[id];
        if (!fn) throw new RangeError(`Unknown ECS system ID: ${id}`);
        fn(work);
      }

      // Commit staged column buffers atomically only after every system in the tick succeeded
      if (work.xDirty) setX([], work.x);
      if (work.yDirty) setY([], work.y);
      if (work.kindDirty) setKind([], work.kind);
      if (work.maskDirty) setMask([], work.mask);
      if (work.activeDirty) setActive([], work.active);
      if (work.angleDirty) setAngle([], work.angle);
      if (work.generationDirty) setGeneration([], work.generation);
      if (work.vxDirty) setVx([], work.vx);
      if (work.vyDirty) setVy([], work.vy);
      if (work.ttlDirty) setTtl([], work.ttl);
      if (work.countDirty) setCount([], work.count);
      if (work.energyDirty) setEnergy([], work.energy);
      if (work.rotatingDirty) setRotating([], work.rotating);
      if (work.speedDirty) setSpeed([], work.speed);
      if (work.stateModeDirty) setStateMode([], work.stateMode);
      setTick(nextTick);
    } finally {
      running.set(false);
    }
  }, [
    columns,
    registry,
    running,
    scene,
    setActive,
    setAngle,
    setCount,
    setEnergy,
    setGeneration,
    setKind,
    setMask,
    setRotating,
    setSpeed,
    setStateMode,
    setTick,
    setTtl,
    setVx,
    setVy,
    setX,
    setY,
    systemIds,
  ]);

  Behavon.useSignal(ecsTickPort, "advance", advance);
  Behavon.useSignal(ecsTickPort, "replaceSystems", replaceSystems);
  Behavon.useExport(ecsTickPort, "advance");
  Behavon.useExport(ecsTickPort, "replaceSystems");

  Behavon.useEffect(() => () => stopped(), [stopped]);
  Behavon.useEffect(
    () => commit(tick, columns, rawDirty, systemIds),
    [columns, commit, rawDirty, systemIds, tick],
  );
  return undefined;
};
