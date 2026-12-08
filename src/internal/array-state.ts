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
}

export interface ArrayStateTouchedNode {
  replaced: boolean;
  readonly children: Map<number, ArrayStateTouchedNode>;
}

interface DirtyNode {
  readonly full: boolean;
  readonly lengthChanged: boolean;
  readonly children: ReadonlyMap<number, DirtyNode>;
  readonly sortedIndices: readonly number[];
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
  sortedIndices: EMPTY_INDICES,
});

const FULL_SAME_LENGTH_ARRAY_DIRTY_NODE: DirtyNode = Object.freeze({
  full: true,
  lengthChanged: false,
  children: EMPTY_CHILDREN,
  sortedIndices: EMPTY_INDICES,
});

const FULL_LEAF_DIRTY_NODE: DirtyNode = Object.freeze({
  full: true,
  lengthChanged: false,
  children: EMPTY_CHILDREN,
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
  snapshotState: readonly unknown[],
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
        if (!Array.isArray(current) || !isValidArrayIndex(index, current.length)) return false;
        current = current[index];
        if (node !== undefined && !node.full) {
          node = node.children.get(index);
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
        if (!Array.isArray(current) || !isValidArrayIndex(index, current.length)) return EMPTY_INDICES;
        current = current[index];
        if (!inFullSubtree) {
          const nextNode = node.children.get(index);
          if (nextNode === undefined) return EMPTY_INDICES;
          node = nextNode;
          if (node.full) inFullSubtree = true;
        }
      }
      if (!Array.isArray(current)) return EMPTY_INDICES;
      if (inFullSubtree) return fullRangeIndices(current.length);
      return node.sortedIndices;
    },
    lengthChanged(...prefix: readonly number[]): boolean {
      let current: unknown = snapshotState;
      let node: DirtyNode = rootNode;
      let belowFullSubtree = false;
      for (let depth = 0; depth < prefix.length; depth += 1) {
        const index = prefix[depth] as number;
        if (!Array.isArray(current) || !isValidArrayIndex(index, current.length)) return false;
        if (node.full) belowFullSubtree = true;
        current = current[index];
        if (!belowFullSubtree) {
          const nextNode = node.children.get(index);
          if (nextNode === undefined) return false;
          node = nextNode;
        }
      }
      if (!Array.isArray(current)) return false;
      if (belowFullSubtree) return true;
      return node.lengthChanged;
    },
  });
}

export function createInitialArrayStateDirty(
  snapshotState: readonly unknown[],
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

function cloneTouchedNode(node: ArrayStateTouchedNode): ArrayStateTouchedNode {
  const children = new Map<number, ArrayStateTouchedNode>();
  for (const [index, child] of node.children) {
    children.set(index, cloneTouchedNode(child));
  }
  return {
    replaced: node.replaced,
    children,
  };
}

function applyEntryAtPath(
  current: unknown,
  path: readonly number[],
  depth: number,
  update: unknown,
  touchedNode: ArrayStateTouchedNode,
  ownedClones: Set<unknown[]>,
  invokeUpdater: (updater: (previous: unknown) => unknown, previous: unknown) => unknown,
): unknown {
  if (!Array.isArray(current)) {
    throw new Error(
      `Behavon.useArrayState path [${path.join(", ")}] traversed a non-array value at depth ${depth}`,
    );
  }
  const index = path[depth] as number;
  if (index >= current.length) {
    throw new Error(
      `Behavon.useArrayState index ${index} is out of bounds for array length ${current.length} at depth ${depth}`,
    );
  }

  const prevChild = current[index];
  let nextChild: unknown;
  if (depth === path.length - 1) {
    if (typeof update === "function") {
      if (Array.isArray(prevChild)) ownedClones.delete(prevChild);
      nextChild = invokeUpdater(update as (previous: unknown) => unknown, prevChild);
      if (Array.isArray(nextChild)) ownedClones.delete(nextChild);
    } else {
      nextChild = update;
      if (Array.isArray(nextChild)) ownedClones.delete(nextChild);
    }
    let childTouched = touchedNode.children.get(index);
    if (childTouched === undefined) {
      childTouched = { replaced: true, children: new Map() };
      touchedNode.children.set(index, childTouched);
    } else {
      childTouched.replaced = true;
      childTouched.children.clear();
    }
  } else {
    let childTouched = touchedNode.children.get(index);
    if (childTouched === undefined) {
      childTouched = { replaced: touchedNode.replaced, children: new Map() };
      touchedNode.children.set(index, childTouched);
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
  }

  if (Object.is(prevChild, nextChild)) return current;
  let target: unknown[];
  if (ownedClones.has(current)) {
    target = current;
  } else {
    target = current.slice();
    ownedClones.add(target);
  }
  target[index] = nextChild;
  return target;
}

function reconcileNode(
  committed: unknown,
  candidate: unknown,
  touched: ArrayStateTouchedNode,
  ownedClones: Set<unknown[]>,
): ReconcileResult {
  if (Object.is(committed, candidate)) {
    return { value: committed, dirty: undefined };
  }
  if (!Array.isArray(committed) || !Array.isArray(candidate)) {
    return {
      value: candidate,
      dirty: Array.isArray(candidate) ? FULL_NEW_ARRAY_DIRTY_NODE : FULL_LEAF_DIRTY_NODE,
    };
  }

  if (touched.replaced) {
    let working: unknown[] = candidate;
    const dirtyChildren = new Map<number, DirtyNode>();
    let allFull = working.length > 0;

    for (let i = 0; i < working.length; i += 1) {
      const childTouched = touched.children.get(i);
      if (childTouched !== undefined && i < committed.length) {
        const childResult = reconcileNode(committed[i], working[i], childTouched, ownedClones);
        if (!Object.is(working[i], childResult.value)) {
          if (!ownedClones.has(working)) {
            working = working.slice();
            ownedClones.add(working);
          }
          working[i] = childResult.value;
        }
        if (childResult.dirty !== undefined) {
          dirtyChildren.set(i, childResult.dirty);
          if (!childResult.dirty.full) allFull = false;
        } else {
          allFull = false;
        }
      } else if (i >= committed.length || !Object.is(committed[i], working[i])) {
        const childDirty = Array.isArray(working[i])
          ? FULL_NEW_ARRAY_DIRTY_NODE
          : FULL_LEAF_DIRTY_NODE;
        dirtyChildren.set(i, childDirty);
      } else {
        allFull = false;
      }
    }

    const lengthChanged = committed.length !== working.length;
    if (dirtyChildren.size === 0 && !lengthChanged) {
      return { value: committed, dirty: undefined };
    }
    if (allFull) {
      return {
        value: working,
        dirty: lengthChanged ? FULL_NEW_ARRAY_DIRTY_NODE : FULL_SAME_LENGTH_ARRAY_DIRTY_NODE,
      };
    }
    const sortedIndices = Object.freeze([...dirtyChildren.keys()].sort((a, b) => a - b));
    return {
      value: working,
      dirty: Object.freeze({
        full: false,
        lengthChanged,
        children: dirtyChildren,
        sortedIndices,
      }),
    };
  }

  let working: unknown[] = candidate;
  const dirtyChildren = new Map<number, DirtyNode>();
  for (const [index, childTouched] of touched.children) {
    const childResult = reconcileNode(committed[index], working[index], childTouched, ownedClones);
    if (!Object.is(working[index], childResult.value)) {
      if (!ownedClones.has(working)) {
        working = working.slice();
        ownedClones.add(working);
      }
      working[index] = childResult.value;
    }
    if (childResult.dirty !== undefined) {
      dirtyChildren.set(index, childResult.dirty);
    }
  }

  if (dirtyChildren.size === 0) {
    return { value: committed, dirty: undefined };
  }
  const sortedIndices = Object.freeze([...dirtyChildren.keys()].sort((a, b) => a - b));
  return {
    value: working,
    dirty: Object.freeze({
      full: false,
      lengthChanged: false,
      children: dirtyChildren,
      sortedIndices,
    }),
  };
}

export function applyArrayStateUpdates(
  committedState: readonly unknown[],
  progressState: readonly unknown[],
  previousTouched: ArrayStateTouchedNode | undefined,
  entries: readonly ArrayStateQueueEntry[],
  hasCommitted: boolean,
  invokeUpdater: (updater: (previous: unknown) => unknown, previous: unknown) => unknown,
): {
  readonly value: readonly unknown[];
  readonly touched: ArrayStateTouchedNode | undefined;
  readonly dirty: ArrayStateDirtyPayload;
} {
  if (entries.length === 0 && previousTouched === undefined) {
    return {
      value: hasCommitted ? committedState : progressState,
      touched: undefined,
      dirty: hasCommitted ? EMPTY_ARRAY_STATE_DIRTY : createInitialArrayStateDirty(progressState),
    };
  }

  const rootTouched: ArrayStateTouchedNode = previousTouched === undefined
    ? { replaced: false, children: new Map() }
    : cloneTouchedNode(previousTouched);
  const ownedClones = new Set<unknown[]>();
  let candidate: unknown = progressState;

  for (const entry of entries) {
    if (entry.path.length === 0) {
      let nextRoot: unknown;
      if (typeof entry.update === "function") {
        if (Array.isArray(candidate)) ownedClones.delete(candidate);
        nextRoot = invokeUpdater(entry.update as (previous: unknown) => unknown, candidate);
      } else {
        nextRoot = entry.update;
      }
      if (!Array.isArray(nextRoot)) {
        throw new Error("Behavon.useArrayState root state must remain an array");
      }
      ownedClones.delete(nextRoot);
      candidate = nextRoot;
      rootTouched.replaced = true;
      rootTouched.children.clear();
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

  const candidateArray = candidate as readonly unknown[];
  if (!hasCommitted) {
    return {
      value: candidateArray,
      touched: rootTouched,
      dirty: createInitialArrayStateDirty(candidateArray),
    };
  }

  const reconciled = reconcileNode(committedState, candidateArray, rootTouched, ownedClones);
  const finalArray = reconciled.value as readonly unknown[];
  return {
    value: finalArray,
    touched: rootTouched,
    dirty: reconciled.dirty === undefined
      ? EMPTY_ARRAY_STATE_DIRTY
      : createDirtyPayload(reconciled.dirty, finalArray, false),
  };
}
