export interface ArrayStateDirtyPayload {
  readonly isInitial: boolean;
  readonly isEmpty: boolean;
  has(...path: readonly number[]): boolean;
  indices(...prefix: readonly number[]): readonly number[];
  lengthChanged(...prefix: readonly number[]): boolean;
}

export interface ArrayStateQueueEntry {
  readonly path: readonly number[];
  readonly update: unknown;
  // setAt.unsafe: a root functional update whose function takes and returns { array, dirty }.
  readonly unsafe?: true;
}

export interface ArrayStateUnsafeDirtyPayload extends ArrayStateDirtyPayload {
  mark(...path: readonly number[]): void;
  unmark(...path: readonly number[]): void;
}

export interface ArrayStateTouchedNode {
  replaced: boolean;
  // The same array came back here: compare every index of this array and of every array below it.
  scan: boolean;
  // Indices whose record is "replaced, nothing known below": 0..31 in low, the rest in high.
  low: number;
  high: Uint32Array | undefined;
  // Records that hold more than that.
  readonly children: Map<number, ArrayStateTouchedNode>;
}

export type ArrayStateTypedArray = ArrayBufferView & {
  readonly length: number;
  readonly [index: number]: number | bigint;
};
export type ArrayStateContainer = readonly unknown[] | ArrayStateTypedArray;

interface TypedArrayConstructor {
  readonly prototype: ArrayStateTypedArray;
  new (source: ArrayStateTypedArray): ArrayStateTypedArray;
}

const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype) as object;
const typedArrayTagGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag)!.get!;
const typedArrayLengthGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, "length")!.get!;
const typedArrayBufferGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, "buffer")!.get!;
const typedArraySet = Uint8Array.prototype.set;
const arrayBufferByteLengthGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")!.get!;
const arrayBufferResizableGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "resizable")?.get;
const emptyTypedArraySource: never[] = [];
const typedArrayConstructors = {
  Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
  Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array,
  Float16Array: (globalThis as { Float16Array?: unknown }).Float16Array,
} as unknown as Readonly<Record<string, TypedArrayConstructor | undefined>>;

function typedArrayTag(value: unknown): string | undefined {
  return ArrayBuffer.isView(value) ? typedArrayTagGetter.call(value) as string | undefined : undefined;
}

export function isArrayStateContainer(value: unknown, requireSupportedView = false): value is ArrayStateContainer {
  if (Array.isArray(value)) return true;
  const tag = typedArrayTag(value);
  return tag !== undefined && supportedTypedArray(value as ArrayStateTypedArray, tag, requireSupportedView) !== undefined;
}

function unsupportedTypedArray(throwOnUnsupported: boolean, message: string): undefined {
  if (throwOnUnsupported) throw new TypeError(message);
  return undefined;
}

function supportedTypedArray(
  value: ArrayStateTypedArray, tag: string, throwOnUnsupported: boolean,
): TypedArrayConstructor | undefined {
  const ctor = Object.hasOwn(typedArrayConstructors, tag) ? typedArrayConstructors[tag] : undefined;
  if (ctor === undefined || Object.getPrototypeOf(value) !== ctor.prototype) {
    return unsupportedTypedArray(throwOnUnsupported, "Behavon.useArrayState requires a standard TypedArray view");
  }
  const buffer: unknown = typedArrayBufferGetter.call(value);
  try {
    arrayBufferByteLengthGetter.call(buffer);
  } catch {
    return unsupportedTypedArray(throwOnUnsupported, "Behavon.useArrayState TypedArrays cannot use a SharedArrayBuffer");
  }
  if (arrayBufferResizableGetter?.call(buffer)) {
    return unsupportedTypedArray(throwOnUnsupported, "Behavon.useArrayState TypedArrays require a fixed-length buffer");
  }
  if (typedArrayLengthGetter.call(value) === 0) {
    // A detached fixed view also reports length zero. Native set validates it even for an empty source.
    try {
      typedArraySet.call(value as Uint8Array, emptyTypedArraySource);
    } catch {
      return unsupportedTypedArray(throwOnUnsupported, "Behavon.useArrayState TypedArrays cannot use a detached buffer");
    }
  }
  return ctor;
}

function containerLength(value: ArrayStateContainer): number {
  return Array.isArray(value) ? value.length : typedArrayLengthGetter.call(value) as number;
}

function cloneContainer(value: ArrayStateContainer): ArrayStateContainer {
  if (Array.isArray(value)) return value.slice();
  const view = value as ArrayStateTypedArray;
  return new (supportedTypedArray(view, typedArrayTag(view)!, true)!)(view);
}

function writeValue(target: ArrayStateContainer, index: number, value: unknown): void {
  (target as { [index: number]: unknown })[index] = value;
}

interface DirtyNode {
  readonly full: boolean;
  readonly lengthChanged: boolean;
  // Changed arrays only. A changed cell that is not an array is one bit: 0..31 in leafLow, the rest in leafHigh.
  readonly children: ReadonlyMap<number, DirtyNode>;
  readonly leafLow: number;
  readonly leafHigh: Uint32Array | undefined;
  readonly sortedIndices: readonly number[];
}

interface IndexBits {
  low: number;
  high: Uint32Array | undefined;
}

function hasIndexBit(low: number, high: Uint32Array | undefined, index: number): boolean {
  if (index < 32) return ((low >>> index) & 1) === 1;
  if (high === undefined) return false;
  const word = (index >>> 5) - 1;
  return word < high.length && (((high[word] as number) >>> (index & 31)) & 1) === 1;
}

// `length` is the length of the array the bits describe; an index past it (an array that grew in place) still fits.
function setIndexBit(bits: IndexBits, index: number, length: number): void {
  if (index < 32) {
    bits.low |= 1 << index;
    return;
  }
  const word = (index >>> 5) - 1;
  let high = bits.high;
  if (high === undefined || word >= high.length) {
    const grown = new Uint32Array(Math.max(word + 1, ((length + 31) >>> 5) - 1));
    if (high !== undefined) grown.set(high);
    bits.high = high = grown;
  }
  high[word] = (high[word] as number) | (1 << (index & 31));
}

function clearIndexBit(bits: IndexBits, index: number): void {
  if (index < 32) {
    bits.low &= ~(1 << index);
    return;
  }
  const high = bits.high;
  const word = (index >>> 5) - 1;
  if (high !== undefined && word < high.length) high[word] = (high[word] as number) & ~(1 << (index & 31));
}

function dirtyChild(node: DirtyNode, index: number): DirtyNode | undefined {
  const child = node.children.size === 0 ? undefined : node.children.get(index);
  if (child !== undefined) return child;
  return hasIndexBit(node.leafLow, node.leafHigh, index) ? FULL_LEAF_DIRTY_NODE : undefined;
}

interface ReconcileResult {
  readonly value: unknown;
  readonly dirty: DirtyNode | undefined;
}

const EMPTY_INDICES: readonly number[] = Object.freeze([]);
const EMPTY_CHILDREN: ReadonlyMap<number, DirtyNode> = new Map();

const FULL_NEW_ARRAY_DIRTY_NODE: DirtyNode = Object.freeze({
  full: true,
  lengthChanged: true,
  children: EMPTY_CHILDREN,
  leafLow: 0,
  leafHigh: undefined,
  sortedIndices: EMPTY_INDICES,
});

const FULL_SAME_LENGTH_ARRAY_DIRTY_NODE: DirtyNode = Object.freeze({
  full: true,
  lengthChanged: false,
  children: EMPTY_CHILDREN,
  leafLow: 0,
  leafHigh: undefined,
  sortedIndices: EMPTY_INDICES,
});

const FULL_LEAF_DIRTY_NODE: DirtyNode = Object.freeze({
  full: true,
  lengthChanged: false,
  children: EMPTY_CHILDREN,
  leafLow: 0,
  leafHigh: undefined,
  sortedIndices: EMPTY_INDICES,
});

export const EMPTY_ARRAY_STATE_DIRTY: ArrayStateDirtyPayload = Object.freeze({
  isInitial: false,
  isEmpty: true,
  has: () => false,
  indices: () => EMPTY_INDICES,
  lengthChanged: () => false,
});

function isValidArrayIndex(index: number, length: number): boolean {
  return Number.isSafeInteger(index) && index >= 0 && index < length;
}

function fullRangeIndices(length: number): readonly number[] {
  if (length <= 0) return EMPTY_INDICES;
  const indices = new Array<number>(length);
  for (let i = 0; i < length; i += 1) indices[i] = i;
  return Object.freeze(indices);
}

function createDirtyPayload(
  rootNode: DirtyNode,
  snapshotState: ArrayStateContainer,
  isInitial: boolean,
): ArrayStateDirtyPayload {
  return Object.freeze({
    isInitial,
    isEmpty: false,
    has(...path: readonly number[]): boolean {
      if (path.length === 0) return true;
      let current: unknown = snapshotState;
      let node: DirtyNode | undefined = rootNode;
      for (let depth = 0; depth < path.length; depth += 1) {
        const index = path[depth] as number;
        if (!isArrayStateContainer(current) || !isValidArrayIndex(index, containerLength(current))) return false;
        current = current[index];
        if (node !== undefined && !node.full) {
          node = dirtyChild(node, index);
          if (node === undefined) return false;
        }
      }
      return true;
    },
    indices(...prefix: readonly number[]): readonly number[] {
      let current: unknown = snapshotState;
      let node: DirtyNode = rootNode;
      let inFullSubtree = node.full;
      for (let depth = 0; depth < prefix.length; depth += 1) {
        const index = prefix[depth] as number;
        if (!isArrayStateContainer(current) || !isValidArrayIndex(index, containerLength(current))) return EMPTY_INDICES;
        current = current[index];
        if (!inFullSubtree) {
          const nextNode = dirtyChild(node, index);
          if (nextNode === undefined) return EMPTY_INDICES;
          node = nextNode;
          if (node.full) inFullSubtree = true;
        }
      }
      if (!isArrayStateContainer(current)) return EMPTY_INDICES;
      if (inFullSubtree) return fullRangeIndices(containerLength(current));
      return node.sortedIndices;
    },
    lengthChanged(...prefix: readonly number[]): boolean {
      let current: unknown = snapshotState;
      let node: DirtyNode = rootNode;
      let belowFullSubtree = false;
      for (let depth = 0; depth < prefix.length; depth += 1) {
        const index = prefix[depth] as number;
        if (!isArrayStateContainer(current) || !isValidArrayIndex(index, containerLength(current))) return false;
        if (node.full) belowFullSubtree = true;
        current = current[index];
        if (!belowFullSubtree) {
          const nextNode = dirtyChild(node, index);
          if (nextNode === undefined) return false;
          node = nextNode;
        }
      }
      if (!isArrayStateContainer(current)) return false;
      if (belowFullSubtree) return true;
      return node.lengthChanged;
    },
  });
}

// The record setAt.unsafe functions write. It holds only the paths the caller marked, exactly as written.
// A mark on the last index of a path is one bit in its parent node: indices 0..31 in `low`, the rest in
// `high`, sized to the parent array. Anything a bit cannot hold (a negative, fractional or non-number
// index, or one past the array) goes to `children` as MARKED_LEAF. Deeper paths descend through `children`.
interface MarkNode {
  marked: boolean;
  low: number;
  high: Uint32Array | undefined;
  children: Map<unknown, MarkNode> | undefined;
}

const MARKED_LEAF: MarkNode = Object.freeze({ marked: true, low: 0, high: undefined, children: undefined });

interface MarkRecord {
  readonly root: MarkNode;
  array: unknown;
  // The parent node of the last mark, so that marking a row cell by cell looks the row up once.
  cacheRoot: unknown;
  cachePath: unknown[];
  cacheNode: MarkNode | undefined;
  cacheLimit: number;
  rootLimitFor: unknown;
  rootLimit: number;
}

const markRecords = new WeakMap<object, MarkRecord>();

function newMarkNode(marked: boolean): MarkNode {
  return { marked, low: 0, high: undefined, children: undefined };
}

// Only sizes the bit set of a parent while marking. Reading validates the array in full, as the existing dirty does.
function lengthOrZero(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  return typedArrayTag(value) === undefined ? 0 : typedArrayLengthGetter.call(value) as number;
}

function hasMarkBit(node: MarkNode, index: unknown): boolean {
  if (typeof index !== "number" || index < 0 || !Number.isInteger(index)) return false;
  if (index < 32) return ((node.low >>> index) & 1) === 1;
  const high = node.high;
  if (high === undefined) return false;
  const word = (index >>> 5) - 1;
  return word < high.length && ((high[word]! >>> (index & 31)) & 1) === 1;
}

function countBits(bits: number): number {
  let value = bits - ((bits >>> 1) & 0x55555555);
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return Math.imul((value + (value >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function hasMarkBitBelow(node: MarkNode, length: number): boolean {
  if (node.low !== 0 && (length >= 32 || (node.low & ((1 << length) - 1)) !== 0)) return true;
  const high = node.high;
  if (high === undefined || length <= 32) return false;
  // Word w holds indices (w + 1) * 32 .. (w + 1) * 32 + 31. Only the word of index length - 1 can be partial.
  const wordsInRange = (length - 1) >>> 5;
  const words = Math.min(high.length, wordsInRange);
  for (let word = 0; word < words; word += 1) {
    if (high[word] === 0) continue;
    if (word < wordsInRange - 1 || (length & 31) === 0) return true;
    if ((high[word]! & ((1 << (length & 31)) - 1)) !== 0) return true;
  }
  return false;
}

function setMarkBit(node: MarkNode, index: number, limit: number): void {
  if (index < 32) {
    node.low |= 1 << index;
    return;
  }
  const word = (index >>> 5) - 1;
  let high = node.high;
  if (high === undefined || word >= high.length) {
    const grown = new Uint32Array(Math.max(word + 1, ((limit + 31) >>> 5) - 1));
    if (high !== undefined) grown.set(high);
    node.high = high = grown;
  }
  high[word]! |= 1 << (index & 31);
}

// A mark is read under the existing dirty rule: only a place the array has now is reported.
function hasReadableMark(node: MarkNode, value: unknown): boolean {
  if (node.marked) return true;
  const children = node.children;
  const hasBits = node.low !== 0 || node.high !== undefined;
  if (!hasBits && (children === undefined || children.size === 0)) return false;
  if (!isArrayStateContainer(value)) return false;
  const length = containerLength(value);
  if (hasBits && hasMarkBitBelow(node, length)) return true;
  if (children === undefined) return false;
  for (const [index, child] of children) {
    if (isValidArrayIndex(index as number, length) && hasReadableMark(child, value[index as number])) return true;
  }
  return false;
}

function createUnsafeDirty(): ArrayStateUnsafeDirtyPayload {
  const record: MarkRecord = {
    root: newMarkNode(false),
    array: undefined,
    cacheRoot: undefined,
    cachePath: [],
    cacheNode: undefined,
    cacheLimit: 0,
    rootLimitFor: undefined,
    rootLimit: 0,
  };
  // Follows a path the way the existing dirty does. A marked path is read as the existing dirty reads a
  // replaced one: `full` says the path is marked or lies under a marked path, so everything there is changed.
  let walkedNode: MarkNode | undefined;
  let walkedFull = false;
  let walkedValue: unknown;
  const walk = (path: readonly number[]): boolean => {
    let current: unknown = record.array;
    let node: MarkNode | undefined = record.root;
    let full = record.root.marked;
    for (let depth = 0; depth < path.length; depth += 1) {
      const index = path[depth] as number;
      if (!isArrayStateContainer(current) || !isValidArrayIndex(index, containerLength(current))) return false;
      current = current[index];
      if (full) continue;
      full = hasMarkBit(node!, index);
      node = node!.children?.get(index);
      if (node !== undefined && node.marked) full = true;
      if (!full && node === undefined) return false;
    }
    walkedNode = node;
    walkedFull = full;
    walkedValue = current;
    return true;
  };
  const markLast = (parent: MarkNode, index: unknown, limit: number): void => {
    if (typeof index === "number" && index >= 0 && index < limit && Number.isInteger(index)) {
      setMarkBit(parent, index, limit);
      return;
    }
    const children = parent.children ??= new Map();
    const existing = children.get(index);
    if (existing === undefined) children.set(index, MARKED_LEAF);
    else if (existing !== MARKED_LEAF) existing.marked = true;
  };
  // The row of the last two-index mark, kept apart from the general cache so that the check stays short.
  let rowKey: unknown;
  let rowNode: MarkNode | undefined;
  let rowLimit = 0;
  let rowRoot: unknown;
  // Called once per changed cell, so the two common shapes (one index, and row plus column in the row
  // marked last) set their bit without touching the rest.
  function mark(first?: unknown, second?: unknown): void {
    const count = arguments.length;
    if (count === 1) {
      if (
        typeof first === "number" && first >= 0 && first < record.rootLimit &&
        record.rootLimitFor === record.array && (first | 0) === first
      ) {
        const root = record.root;
        if (first < 32) {
          root.low |= 1 << first;
          return;
        }
        const high = root.high;
        const word = (first >>> 5) - 1;
        if (high !== undefined && word < high.length) {
          high[word]! |= 1 << (first & 31);
          return;
        }
        setMarkBit(root, first, record.rootLimit);
        return;
      }
      record.rootLimitFor = record.array;
      record.rootLimit = lengthOrZero(record.array);
      markLast(record.root, first, record.rootLimit);
      return;
    }
    const cachePath = record.cachePath;
    if (
      count === 2 && first === rowKey && rowNode !== undefined && rowRoot === record.array &&
      typeof second === "number" && second >= 0 && second < rowLimit && (second | 0) === second
    ) {
      if (second < 32) {
        rowNode.low |= 1 << second;
        return;
      }
      setMarkBit(rowNode, second, rowLimit);
      return;
    }
    if (count === 0) {
      record.root.marked = true;
      return;
    }
    const parents = count - 1;
    let hit = record.cacheNode !== undefined && record.cacheRoot === record.array && cachePath.length === parents;
    for (let depth = 0; hit && depth < parents; depth += 1) hit = cachePath[depth] === arguments[depth];
    const last: unknown = arguments[parents];
    if (!hit || (typeof last === "number" && last >= record.cacheLimit)) {
      let node = record.root;
      let container: unknown = record.array;
      cachePath.length = parents;
      for (let depth = 0; depth < parents; depth += 1) {
        const index: unknown = arguments[depth];
        cachePath[depth] = index;
        container = isValidArrayIndex(index as number, lengthOrZero(container))
          ? (container as { readonly [index: number]: unknown })[index as number]
          : undefined;
        const children = node.children ??= new Map();
        let next = children.get(index);
        if (next === undefined || next === MARKED_LEAF) {
          next = newMarkNode(next === MARKED_LEAF);
          children.set(index, next);
        }
        node = next;
      }
      record.cacheRoot = record.array;
      record.cacheNode = node;
      record.cacheLimit = lengthOrZero(container);
    }
    if (count === 2) {
      rowKey = first;
      rowNode = record.cacheNode;
      rowLimit = record.cacheLimit;
      rowRoot = record.array;
    }
    markLast(record.cacheNode!, last, record.cacheLimit);
  }
  const unmark = (...path: readonly number[]): void => {
    record.cacheNode = undefined;
    rowNode = undefined;
    if (path.length === 0) {
      record.root.marked = false;
      return;
    }
    const parents: MarkNode[] = [record.root];
    for (let depth = 0; depth < path.length - 1; depth += 1) {
      const next = parents[depth]!.children?.get(path[depth]);
      if (next === undefined || next === MARKED_LEAF) return;
      parents.push(next);
    }
    const lastIndex = path[path.length - 1] as number;
    const parent = parents[parents.length - 1]!;
    if (hasMarkBit(parent, lastIndex)) {
      if (lastIndex < 32) {
        parent.low &= ~(1 << lastIndex);
      } else {
        const high = parent.high!;
        high[(lastIndex >>> 5) - 1]! &= ~(1 << (lastIndex & 31));
        let anyNonZero = false;
        for (let w = 0; w < high.length; w += 1) {
          if (high[w] !== 0) {
            anyNonZero = true;
            break;
          }
        }
        if (!anyNonZero) parent.high = undefined;
      }
    }
    const target = parent.children?.get(lastIndex);
    if (target === MARKED_LEAF) parent.children!.delete(lastIndex);
    else if (target !== undefined) target.marked = false;
    // Drop nodes that hold nothing any more.
    for (let depth = path.length - 1; depth >= 0; depth -= 1) {
      const holder = parents[depth]!;
      const node = holder.children?.get(path[depth]);
      if (node === undefined) continue;
      if (node.marked || node.low !== 0 || node.high !== undefined || (node.children !== undefined && node.children.size > 0)) return;
      holder.children!.delete(path[depth]);
    }
  };
  const dirty: ArrayStateUnsafeDirtyPayload = Object.freeze({
    isInitial: false,
    get isEmpty(): boolean {
      return !hasReadableMark(record.root, record.array);
    },
    has(...path: readonly number[]): boolean {
      if (!walk(path)) return false;
      return walkedFull || (walkedNode !== undefined && hasReadableMark(walkedNode, walkedValue));
    },
    indices(...prefix: readonly number[]): readonly number[] {
      if (!walk(prefix)) return EMPTY_INDICES;
      const node = walkedNode;
      const current = walkedValue;
      if (!isArrayStateContainer(current)) return EMPTY_INDICES;
      if (walkedFull) return fullRangeIndices(containerLength(current));
      if (node === undefined) return EMPTY_INDICES;
      const length = containerLength(current);
      const lowBits = length >= 32 ? node.low : node.low & ((1 << length) - 1);
      const high = length > 32 ? node.high : undefined;
      const words = high === undefined ? 0 : Math.min(high.length, (length - 1) >>> 5);
      const partialWord = (length & 31) === 0 ? -1 : ((length - 1) >>> 5) - 1;
      let total = countBits(lowBits);
      for (let word = 0; word < words; word += 1) {
        const wordBits = high![word]!;
        if (wordBits !== 0) total += countBits(word === partialWord ? wordBits & ((1 << (length & 31)) - 1) : wordBits);
      }
      const fromBits = new Array<number>(total);
      let filled = 0;
      for (let bits = lowBits; bits !== 0;) {
        const lowest = bits & -bits;
        fromBits[filled++] = 31 - Math.clz32(lowest);
        bits ^= lowest;
      }
      for (let word = 0; word < words; word += 1) {
        let wordBits = high![word]!;
        if (wordBits === 0) continue;
        if (word === partialWord) wordBits &= (1 << (length & 31)) - 1;
        const base = (word + 1) << 5;
        if (wordBits === 0xffffffff) {
          for (let bit = 0; bit < 32; bit += 1) fromBits[filled++] = base + bit;
          continue;
        }
        while (wordBits !== 0) {
          const lowest = wordBits & -wordBits;
          fromBits[filled++] = base + 31 - Math.clz32(lowest);
          wordBits ^= lowest;
        }
      }
      const children = node.children;
      if (children === undefined || children.size === 0) {
        return fromBits.length === 0 ? EMPTY_INDICES : Object.freeze(fromBits);
      }
      const fromChildren: number[] = [];
      let ascending = true;
      for (const [index, child] of children) {
        if (!isValidArrayIndex(index as number, length) || hasMarkBit(node, index)) continue;
        if (!hasReadableMark(child, current[index as number])) continue;
        if (fromChildren.length > 0 && (fromChildren[fromChildren.length - 1] as number) > (index as number)) ascending = false;
        fromChildren.push(index as number);
      }
      if (!ascending) fromChildren.sort((left, right) => left - right);
      if (fromBits.length === 0) return fromChildren.length === 0 ? EMPTY_INDICES : Object.freeze(fromChildren);
      return fromChildren.length === 0 ? Object.freeze(fromBits) : mergeIndices(fromBits, fromChildren);
    },
    lengthChanged(...prefix: readonly number[]): boolean {
      if (!walk(prefix)) return false;
      return walkedFull && isArrayStateContainer(walkedValue);
    },
    mark: mark as (...path: readonly number[]) => void,
    unmark,
  });
  markRecords.set(dirty, record);
  return dirty;
}

function mergeIndices(left: readonly number[], right: readonly number[]): readonly number[] {
  if (right.length === 0) return left;
  if (left.length === 0) return right;
  const merged: number[] = [];
  let l = 0;
  let r = 0;
  while (l < left.length || r < right.length) {
    const a = l < left.length ? left[l] as number : Infinity;
    const b = r < right.length ? right[r] as number : Infinity;
    if (a <= b) l += 1;
    if (b <= a) r += 1;
    merged.push(a < b ? a : b);
  }
  return Object.freeze(merged);
}

// The Hook's dirty for an evaluation that ran a setAt.unsafe function: what the library compared for
// plain setAt calls, read together with what the caller marked.
function createCombinedDirty(
  compared: ArrayStateDirtyPayload,
  marks: ArrayStateDirtyPayload,
): ArrayStateDirtyPayload {
  return Object.freeze({
    isInitial: false,
    get isEmpty(): boolean {
      return compared.isEmpty && marks.isEmpty;
    },
    has: (...path: readonly number[]): boolean => compared.has(...path) || marks.has(...path),
    indices(...prefix: readonly number[]): readonly number[] {
      const changed = compared.indices(...prefix);
      const marked = marks.indices(...prefix);
      // Sorted unique indices ending at count - 1 cover the entire prefix, including every mark below count.
      const count = changed.length;
      if (count > 0 && marked.length > 0 && changed[count - 1] === count - 1
        && (marked[marked.length - 1] as number) < count) return changed;
      return mergeIndices(changed, marked);
    },
    lengthChanged: (...prefix: readonly number[]): boolean =>
      compared.lengthChanged(...prefix) || marks.lengthChanged(...prefix),
  });
}

export function createInitialArrayStateDirty(
  snapshotState: ArrayStateContainer,
): ArrayStateDirtyPayload {
  return createDirtyPayload(FULL_NEW_ARRAY_DIRTY_NODE, snapshotState, true);
}

export function normalizeArrayStatePath(path: unknown): readonly number[] {
  if (!Array.isArray(path)) {
    throw new Error("Behavon.useArrayState setter path must be an array of non-negative safe integers");
  }
  const normalized = new Array<number>(path.length);
  for (let i = 0; i < path.length; i += 1) {
    const index = path[i];
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) {
      throw new Error("Behavon.useArrayState setter path must be an array of non-negative safe integers");
    }
    normalized[i] = index === 0 ? 0 : index;
  }
  return normalized;
}

function newTouchedNode(replaced: boolean): ArrayStateTouchedNode {
  return { replaced, scan: false, low: 0, high: undefined, children: new Map() };
}

// What a set bit stands for. Reconcile only reads a record, so one object serves every such index.
const REPLACED_RECORD: ArrayStateTouchedNode = newTouchedNode(true);

function touchedIsEmpty(node: ArrayStateTouchedNode): boolean {
  return node.children.size === 0 && node.low === 0 && node.high === undefined && !node.scan;
}

function markReplaced(node: ArrayStateTouchedNode): void {
  node.replaced = true;
  node.scan = false;
  node.low = 0;
  node.high = undefined;
  node.children.clear();
}

function cloneTouchedNode(node: ArrayStateTouchedNode): ArrayStateTouchedNode {
  const children = new Map<number, ArrayStateTouchedNode>();
  for (const [index, child] of node.children) {
    children.set(index, cloneTouchedNode(child));
  }
  return {
    replaced: node.replaced,
    scan: node.scan,
    low: node.low,
    high: node.high === undefined ? undefined : node.high.slice(),
    children,
  };
}

function applyEntryAtPath(
  current: unknown,
  path: readonly number[],
  depth: number,
  update: unknown,
  touchedNode: ArrayStateTouchedNode,
  ownedClones: Set<ArrayStateContainer>,
  invokeUpdater: (updater: (previous: unknown) => unknown, previous: unknown) => unknown,
): unknown {
  const owned = ownedClones.has(current as ArrayStateContainer);
  if (!owned && !isArrayStateContainer(current)) {
    throw new Error(
      `Behavon.useArrayState path [${path.join(", ")}] traversed a non-array value at depth ${depth}`,
    );
  }
  const index = path[depth] as number;
  const length = containerLength(current as ArrayStateContainer);
  if (index >= length) {
    throw new Error(
      `Behavon.useArrayState index ${index} is out of bounds for array length ${length} at depth ${depth}`,
    );
  }

  const prevChild = (current as ArrayStateContainer)[index];
  let nextChild: unknown;
  if (depth === path.length - 1) {
    if (typeof update === "function") {
      if (isArrayStateContainer(prevChild)) ownedClones.delete(prevChild);
      nextChild = invokeUpdater(update as (previous: unknown) => unknown, prevChild);
    } else {
      nextChild = update;
    }
    const nextIsContainer = isArrayStateContainer(nextChild);
    if (nextIsContainer) ownedClones.delete(nextChild as ArrayStateContainer);
    const childTouched = touchedNode.children.size === 0 ? undefined : touchedNode.children.get(index);
    if (nextIsContainer && Object.is(prevChild, nextChild)) {
      // The same array back is not a replacement. A bit already says "replaced, nothing known below",
      // and everything below a replaced record is compared anyway, so only a Map record takes the flag.
      if (childTouched !== undefined) childTouched.scan = true;
    } else {
      if (childTouched !== undefined) touchedNode.children.delete(index);
      setIndexBit(touchedNode, index, length);
    }
  } else {
    let childTouched = touchedNode.children.get(index);
    const created = childTouched === undefined;
    let fromBit = false;
    if (childTouched === undefined) {
      fromBit = hasIndexBit(touchedNode.low, touchedNode.high, index);
      childTouched = newTouchedNode(fromBit || touchedNode.replaced);
      touchedNode.children.set(index, childTouched);
      if (fromBit) clearIndexBit(touchedNode, index);
    }
    nextChild = applyEntryAtPath(
      prevChild,
      path,
      depth + 1,
      update,
      childTouched,
      ownedClones,
      invokeUpdater,
    );
    // A record made only to reach a place where the same array came back leaves no trace.
    if (created && touchedIsEmpty(childTouched)) {
      touchedNode.children.delete(index);
      if (fromBit) setIndexBit(touchedNode, index, length);
    }
  }

  if (Object.is(prevChild, nextChild)) return current;
  let target: ArrayStateContainer;
  if (owned) {
    target = current as ArrayStateContainer;
  } else {
    target = cloneContainer(current as ArrayStateContainer);
    ownedClones.add(target);
  }
  writeValue(target, index, nextChild);
  return target;
}

const typedArrayByteOffsetGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteOffset")!.get!;

// Compares every index of two TypedArrays of the same kind and returns whether every index of the new one
// changed. A TypedArray holds no arrays, so no record is asked. With 4- or 8-byte elements, 256 or more of them,
// the bytes are compared first as 32-bit words through views on the two buffers: equal bits are equal values,
// and where the bits differ the elements are compared with Object.is (two NaNs can differ in bits).
function scanTypedCells(
  committed: ArrayStateTypedArray,
  working: ArrayStateTypedArray,
  committedLength: number,
  workingLength: number,
  indices: number[],
  leaves: IndexBits,
): boolean {
  const shared = Math.min(committedLength, workingLength);
  let low = 0;
  let high: Uint32Array | undefined;
  let start = 0;
  if (shared >= 256) {
    const bytes = (
      typedArrayConstructors[typedArrayTag(working) as string] as unknown as { BYTES_PER_ELEMENT: number }
    ).BYTES_PER_ELEMENT;
    const committedOffset = typedArrayByteOffsetGetter.call(committed) as number;
    const workingOffset = typedArrayByteOffsetGetter.call(working) as number;
    if ((bytes === 4 || bytes === 8) && committedOffset % 4 === 0 && workingOffset % 4 === 0) {
      const per = bytes >>> 2;
      const committedWords = new Uint32Array(
        typedArrayBufferGetter.call(committed) as ArrayBuffer, committedOffset, shared * per,
      );
      const workingWords = new Uint32Array(
        typedArrayBufferGetter.call(working) as ArrayBuffer, workingOffset, shared * per,
      );
      for (let i = 0; i < shared; i += 1) {
        if (per === 1) {
          if (committedWords[i] === workingWords[i]) continue;
        } else if (
          committedWords[2 * i] === workingWords[2 * i] && committedWords[2 * i + 1] === workingWords[2 * i + 1]
        ) {
          continue;
        }
        if (Object.is(committed[i], working[i])) continue;
        indices.push(i);
        if (i < 32) low |= 1 << i;
        else {
          high ??= new Uint32Array(((workingLength + 31) >>> 5) - 1);
          const word = (i >>> 5) - 1;
          high[word] = (high[word] as number) | (1 << (i & 31));
        }
      }
      start = shared;
    }
  }
  for (let i = start; i < workingLength; i += 1) {
    if (i < shared && Object.is(committed[i], working[i])) continue;
    indices.push(i);
    if (i < 32) low |= 1 << i;
    else {
      high ??= new Uint32Array(((workingLength + 31) >>> 5) - 1);
      const word = (i >>> 5) - 1;
      high[word] = (high[word] as number) | (1 << (i & 31));
    }
  }
  leaves.low = low;
  leaves.high = high;
  return workingLength > 0 && indices.length === workingLength;
}

function reconcileNode(
  committed: unknown,
  candidate: unknown,
  touched: ArrayStateTouchedNode,
  ownedClones: Set<ArrayStateContainer>,
  scanAbove = false,
): ReconcileResult {
  const scan = scanAbove || touched.scan;
  if (Object.is(committed, candidate)) {
    return { value: committed, dirty: undefined };
  }
  const candidateIsContainer = isArrayStateContainer(candidate);
  if (!candidateIsContainer || !isArrayStateContainer(committed)) {
    return {
      value: candidate,
      dirty: candidateIsContainer ? FULL_NEW_ARRAY_DIRTY_NODE : FULL_LEAF_DIRTY_NODE,
    };
  }

  const committedLength = containerLength(committed);
  const candidateLength = containerLength(candidate);
  if ((!Array.isArray(committed) || !Array.isArray(candidate))
    && typedArrayTag(committed) !== typedArrayTag(candidate)) {
    return {
      value: candidate,
      dirty: committedLength === candidateLength ? FULL_SAME_LENGTH_ARRAY_DIRTY_NODE : FULL_NEW_ARRAY_DIRTY_NODE,
    };
  }

  let working = candidate;
  let dirtyChildren: Map<number, DirtyNode> | undefined;
  const indices: number[] = [];
  const leaves: IndexBits = { low: 0, high: undefined };

  if (touched.replaced || scan) {
    // Every index is compared. The records are asked only where the two values differ and the new one is an
    // array: an equal pair has no change and a differing value that is not an array is a changed cell,
    // whatever a record says. The indices come out in ascending order.
    const hasRecords = touched.children.size > 0 || touched.low !== 0 || touched.high !== undefined;
    let allFull = candidateLength > 0;
    const typedScan = !Array.isArray(working);
    if (typedScan) {
      allFull = scanTypedCells(
        committed as ArrayStateTypedArray, working as ArrayStateTypedArray, committedLength, candidateLength, indices, leaves,
      );
    }
    for (let i = typedScan ? candidateLength : 0; i < candidateLength; i += 1) {
      const workingChild = working[i];
      if (i < committedLength && Object.is(committed[i], workingChild)) {
        allFull = false;
        continue;
      }
      if (!isArrayStateContainer(workingChild)) {
        indices.push(i);
        setIndexBit(leaves, i, candidateLength);
        continue;
      }
      let childDirty: DirtyNode = FULL_NEW_ARRAY_DIRTY_NODE;
      if (hasRecords && i < committedLength) {
        const childTouched = touched.children.get(i)
          ?? (hasIndexBit(touched.low, touched.high, i) ? REPLACED_RECORD : undefined);
        if (childTouched !== undefined) {
          const childResult = reconcileNode(committed[i], workingChild, childTouched, ownedClones, scan);
          if (!Object.is(workingChild, childResult.value)) {
            if (!ownedClones.has(working)) {
              working = cloneContainer(working);
              ownedClones.add(working);
            }
            writeValue(working, i, childResult.value);
          }
          if (childResult.dirty === undefined) {
            allFull = false;
            continue;
          }
          childDirty = childResult.dirty;
          if (!childDirty.full) allFull = false;
        }
      }
      (dirtyChildren ??= new Map()).set(i, childDirty);
      indices.push(i);
    }

    const lengthChanged = committedLength !== candidateLength;
    if (indices.length === 0 && !lengthChanged) {
      return { value: committed, dirty: undefined };
    }
    // Only a real replacement is folded into "all new": folding makes lengthChanged true for every array below.
    if (allFull && touched.replaced) {
      return {
        value: working,
        dirty: lengthChanged ? FULL_NEW_ARRAY_DIRTY_NODE : FULL_SAME_LENGTH_ARRAY_DIRTY_NODE,
      };
    }
    return {
      value: working,
      dirty: Object.freeze({
        full: false,
        lengthChanged,
        children: dirtyChildren ?? EMPTY_CHILDREN,
        leafLow: leaves.low,
        leafHigh: leaves.high,
        sortedIndices: Object.freeze(indices),
      }),
    };
  }

  // Only the recorded indices are compared: first the bits, in ascending order, then the Map records.
  const visitBit = (index: number): void => {
    const committedChild = committed[index];
    const workingChild = working[index];
    if (Object.is(committedChild, workingChild)) return;
    if (!isArrayStateContainer(workingChild)) {
      indices.push(index);
      setIndexBit(leaves, index, candidateLength);
      return;
    }
    const childResult = reconcileNode(committedChild, workingChild, REPLACED_RECORD, ownedClones);
    if (!Object.is(workingChild, childResult.value)) {
      if (!ownedClones.has(working)) {
        working = cloneContainer(working);
        ownedClones.add(working);
      }
      writeValue(working, index, childResult.value);
    }
    if (childResult.dirty !== undefined) {
      (dirtyChildren ??= new Map()).set(index, childResult.dirty);
      indices.push(index);
    }
  };
  for (let bits = touched.low; bits !== 0;) {
    const lowest = bits & -bits;
    visitBit(31 - Math.clz32(lowest));
    bits ^= lowest;
  }
  const high = touched.high;
  if (high !== undefined) {
    for (let word = 0; word < high.length; word += 1) {
      for (let bits = (high[word] as number) | 0; bits !== 0;) {
        const lowest = bits & -bits;
        visitBit(((word + 1) << 5) + 31 - Math.clz32(lowest));
        bits ^= lowest;
      }
    }
  }
  if (touched.children.size > 0) {
    const sortedSoFar = indices.length;
    for (const [index, childTouched] of touched.children) {
      const childResult = reconcileNode(committed[index], working[index], childTouched, ownedClones);
      if (!Object.is(working[index], childResult.value)) {
        if (!ownedClones.has(working)) {
          working = cloneContainer(working);
          ownedClones.add(working);
        }
        writeValue(working, index, childResult.value);
      }
      if (childResult.dirty !== undefined) {
        if (childResult.dirty === FULL_LEAF_DIRTY_NODE) setIndexBit(leaves, index, candidateLength);
        else (dirtyChildren ??= new Map()).set(index, childResult.dirty);
        indices.push(index);
      }
    }
    if (indices.length > sortedSoFar && indices.length > 1) indices.sort((a, b) => a - b);
  }

  if (indices.length === 0) {
    return { value: committed, dirty: undefined };
  }
  return {
    value: working,
    dirty: Object.freeze({
      full: false,
      lengthChanged: false,
      children: dirtyChildren ?? EMPTY_CHILDREN,
      leafLow: leaves.low,
      leafHigh: leaves.high,
      sortedIndices: Object.freeze(indices),
    }),
  };
}

export function applyArrayStateUpdates(
  committedState: ArrayStateContainer,
  progressState: ArrayStateContainer,
  previousTouched: ArrayStateTouchedNode | undefined,
  entries: readonly ArrayStateQueueEntry[],
  hasCommitted: boolean,
  invokeUpdater: (updater: (previous: unknown) => unknown, previous: unknown) => unknown,
  previousMarks?: ArrayStateDirtyPayload,
  // The range of entries to apply. The caller may pass a longer queue and read part of it in place.
  start = 0,
  end = entries.length,
): {
  readonly value: ArrayStateContainer;
  readonly touched: ArrayStateTouchedNode | undefined;
  readonly dirty: ArrayStateDirtyPayload;
  readonly marks: ArrayStateDirtyPayload | undefined;
} {
  if (end === start && previousTouched === undefined) {
    return {
      value: hasCommitted ? committedState : progressState,
      touched: undefined,
      dirty: hasCommitted ? EMPTY_ARRAY_STATE_DIRTY : createInitialArrayStateDirty(progressState),
      marks: undefined,
    };
  }

  const rootTouched: ArrayStateTouchedNode = previousTouched === undefined
    ? newTouchedNode(false)
    : cloneTouchedNode(previousTouched);
  const ownedClones = new Set<ArrayStateContainer>();
  let candidate: unknown = progressState;
  let marks = previousMarks;

  for (let entryIndex = start; entryIndex < end; entryIndex += 1) {
    const entry = entries[entryIndex] as ArrayStateQueueEntry;
    if (entry.path.length === 0) {
      let nextRoot: unknown;
      if (entry.unsafe === true) {
        if (isArrayStateContainer(candidate)) ownedClones.delete(candidate);
        marks ??= createUnsafeDirty();
        const record = markRecords.get(marks);
        if (record !== undefined) record.array = candidate;
        const result = invokeUpdater(
          entry.update as (previous: unknown) => unknown,
          { array: candidate, dirty: marks },
        ) as { readonly array?: unknown; readonly dirty?: ArrayStateDirtyPayload } | null | undefined;
        nextRoot = result?.array;
        marks = result?.dirty;
      } else if (typeof entry.update === "function") {
        if (isArrayStateContainer(candidate)) ownedClones.delete(candidate);
        nextRoot = invokeUpdater(entry.update as (previous: unknown) => unknown, candidate);
      } else {
        nextRoot = entry.update;
      }
      if (!isArrayStateContainer(nextRoot, true)) {
        throw new Error("Behavon.useArrayState root state must remain an array");
      }
      if ((!Array.isArray(committedState) || !Array.isArray(nextRoot))
        && typedArrayTag(committedState) !== typedArrayTag(nextRoot)) {
        throw new TypeError("Behavon.useArrayState root must keep its array or TypedArray kind");
      }
      ownedClones.delete(nextRoot);
      if (Object.is(candidate, nextRoot)) {
        rootTouched.scan = true;
      } else {
        candidate = nextRoot;
        markReplaced(rootTouched);
      }
    } else {
      candidate = applyEntryAtPath(
        candidate,
        entry.path,
        0,
        entry.update,
        rootTouched,
        ownedClones,
        invokeUpdater,
      );
    }
  }

  const candidateArray = candidate as ArrayStateContainer;
  const markRecord = marks === undefined ? undefined : markRecords.get(marks);
  if (!hasCommitted) {
    if (markRecord !== undefined) markRecord.array = candidateArray;
    return {
      value: candidateArray,
      touched: rootTouched,
      dirty: createInitialArrayStateDirty(candidateArray),
      marks,
    };
  }

  const reconciled = reconcileNode(committedState, candidateArray, rootTouched, ownedClones);
  const finalArray = reconciled.value as ArrayStateContainer;
  if (markRecord !== undefined) markRecord.array = finalArray;
  const compared = reconciled.dirty === undefined
    ? EMPTY_ARRAY_STATE_DIRTY
    : createDirtyPayload(reconciled.dirty, finalArray, false);
  return {
    value: finalArray,
    touched: rootTouched,
    dirty: marks === undefined ? compared : createCombinedDirty(compared, marks),
    marks,
  };
}
