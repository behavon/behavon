import {
  requireSnapshotPayloadToken,
  requireSnapshotRootToken,
  type SnapshotTokenMetadata,
} from "./snapshot-identities.js";

// 구독마다 따로 만드는 record. 노드의 이중 연결 리스트에 등록 순서대로 걸린다.
// seq 는 구독 순번이다. 알림은 시작할 때의 순번보다 앞선 record 만 부르므로, 알림 도중 붙은 구독은 그 알림에서 불리지 않는다.
interface ListenerRecord {
  readonly listener: () => void;
  readonly seq: number;
  active: boolean;
  prev: ListenerRecord | undefined;
  next: ListenerRecord | undefined;
}
let nextListenerSeq = 0;

export interface SnapshotNodeRecord {
  readonly family: SnapshotFamilyRecord;
  readonly token: object;
  readonly path: string;
  current: unknown;
  head: ListenerRecord | undefined;
  tail: ListenerRecord | undefined;
  listenerCount: number;
  // 진행 중인 알림의 깊이. 알림 도중 해제된 record 의 next 는 그 알림이 이어 가도록 남겼다가 가장 바깥 알림이 끝날 때 비운다.
  notifying: number;
  detached: ListenerRecord[] | undefined;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => unknown;
}

export interface SnapshotFamilyRecord {
  readonly root: object;
  readonly label: string;
  readonly nodes: Map<object, SnapshotNodeRecord>;
  ownerCount: number;
  provisionalOwnerCount: number;
  closed: boolean;
}

const families = new Map<object, SnapshotFamilyRecord>();
const subscribeNodes = new WeakMap<Function, SnapshotNodeRecord>();

function staleFamilyError(path: string): Error {
  return new Error(`Behavon snapshot identity '${path}' has no live owner`);
}

function createNode(family: SnapshotFamilyRecord, token: object, path: string): SnapshotNodeRecord {
  const node: SnapshotNodeRecord = {
    family,
    token,
    path,
    current: undefined,
    head: undefined,
    tail: undefined,
    listenerCount: 0,
    notifying: 0,
    detached: undefined,
    subscribe: (listener: () => void): (() => void) => {
      if (family.closed || family.ownerCount === 0) throw staleFamilyError(path);
      const record: ListenerRecord = { listener, seq: nextListenerSeq++, active: true, prev: node.tail, next: undefined };
      if (node.tail === undefined) node.head = record;
      else node.tail.next = record;
      node.tail = record;
      node.listenerCount += 1;
      return () => {
        if (!record.active) return;
        record.active = false;
        const { prev, next } = record;
        if (prev === undefined) node.head = next;
        else prev.next = next;
        if (next === undefined) node.tail = prev;
        else next.prev = prev;
        record.prev = undefined;
        node.listenerCount -= 1;
        if (node.notifying === 0) record.next = undefined;
        else (node.detached ??= []).push(record);
      };
    },
    getSnapshot: () => {
      if (family.closed || family.ownerCount === 0) throw staleFamilyError(path);
      return node.current;
    },
  };
  // Every reader of subscribeNodes runs only when the Inspector is compiled in.
  if (__BEHAVON_INSPECTOR__) subscribeNodes.set(node.subscribe, node);
  return node;
}

function createFamily(metadata: SnapshotTokenMetadata): SnapshotFamilyRecord {
  const family = {
    root: metadata.family.root,
    label: metadata.family.label,
    nodes: new Map<object, SnapshotNodeRecord>(),
    ownerCount: 0,
    provisionalOwnerCount: 0,
    closed: false,
  };
  for (const token of metadata.family.payloads) {
    const nodeMetadata = requireSnapshotPayloadToken(token, "snapshot identity");
    family.nodes.set(token, createNode(family, token, nodeMetadata.path));
  }
  return family;
}

function closeFamily(family: SnapshotFamilyRecord): void {
  if (family.closed) return;
  if (families.get(family.root) === family) families.delete(family.root);
  family.closed = true;
  family.ownerCount = 0;
  family.provisionalOwnerCount = 0;
  for (const node of family.nodes.values()) {
    node.current = undefined;
    for (let record = node.head; record !== undefined;) {
      const next: ListenerRecord | undefined = record.next;
      record.active = false;
      record.prev = undefined;
      record.next = undefined;
      record = next;
    }
    node.head = undefined;
    node.tail = undefined;
    node.listenerCount = 0;
  }
}

function closeIfEntirelyOwnerless(family: SnapshotFamilyRecord): void {
  if (family.ownerCount !== 0 || family.provisionalOwnerCount !== 0) return;
  closeFamily(family);
}

export function acquireSnapshotFamily(root: object): SnapshotFamilyRecord {
  const metadata = requireSnapshotRootToken(root, "useSnapshot");
  let family = families.get(metadata.family.root);
  if (family === undefined) {
    family = createFamily(metadata);
    families.set(metadata.family.root, family);
  }
  family.provisionalOwnerCount += 1;
  return family;
}

export function assertSnapshotOwnerCommittable(family: SnapshotFamilyRecord): void {
  if (family.closed || family.provisionalOwnerCount === 0) {
    throw new Error(`Behavon snapshot family '${family.label}' has no provisional owner to commit`);
  }
}

export function commitSnapshotOwner(family: SnapshotFamilyRecord): void {
  assertSnapshotOwnerCommittable(family);
  family.provisionalOwnerCount -= 1;
  family.ownerCount += 1;
}

export function abortSnapshotOwner(family: SnapshotFamilyRecord): void {
  if (family.closed || family.provisionalOwnerCount === 0) return;
  family.provisionalOwnerCount -= 1;
  closeIfEntirelyOwnerless(family);
}

export function releaseSnapshotOwner(family: SnapshotFamilyRecord): void {
  if (family.closed || family.ownerCount === 0) return;
  family.ownerCount -= 1;
  if (family.ownerCount === 0) closeFamily(family);
}

function getNode(family: SnapshotFamilyRecord, token: object): SnapshotNodeRecord {
  const node = family.nodes.get(token);
  if (node === undefined) throw new Error(`Snapshot identity does not belong to '${family.label}'`);
  // createNode registered node.subscribe already when the Inspector is compiled in. The entry is never removed and subscribe never changes.
  return node;
}

export function getFamilyNode(family: SnapshotFamilyRecord, token: object): SnapshotNodeRecord {
  return getNode(family, token);
}

export function getLiveSnapshotNode(token: object): SnapshotNodeRecord {
  const metadata = requireSnapshotPayloadToken(token, "snapshot consumer");
  const family = families.get(metadata.family.root);
  if (family === undefined || family.closed || family.ownerCount === 0) throw staleFamilyError(metadata.path);
  return getNode(family, token);
}

export function isLiveSnapshotNode(node: SnapshotNodeRecord): boolean {
  const family = node.family;
  return !family.closed
    && (family.ownerCount > 0 || family.provisionalOwnerCount > 0);
}

export function publishSnapshot(node: SnapshotNodeRecord, value: unknown): boolean {
  if (!isLiveSnapshotNode(node)) return false;
  node.current = value;
  return true;
}

export function notifySnapshotNode(node: SnapshotNodeRecord): void {
  if (!isLiveSnapshotNode(node)) return;
  if (node.listenerCount === 0) return;
  const limit = nextListenerSeq;
  node.notifying += 1;
  try {
    for (let record = node.head; record !== undefined && record.seq < limit; record = record.next) {
      if (record.active) record.listener();
    }
  } finally {
    node.notifying -= 1;
    if (node.notifying === 0 && node.detached !== undefined) {
      for (const record of node.detached) record.next = undefined;
      node.detached = undefined;
    }
  }
}

export function inspectSnapshotChannelForTests(token: object): Readonly<{
  current: unknown;
  ownerCount: number;
  provisionalOwnerCount: number;
  listenerCount: number;
}> | undefined {
  const metadata = requireSnapshotPayloadToken(token, "inspectSnapshotChannelForTests");
  const family = families.get(metadata.family.root);
  if (family === undefined) return undefined;
  const node = getNode(family, token);
  return {
    current: node.current,
    ownerCount: family.ownerCount,
    provisionalOwnerCount: family.provisionalOwnerCount,
    listenerCount: node.listenerCount,
  };
}

export function inspectSnapshotChannelCountForTests(): number {
  return families.size;
}

export function getSnapshotNodeBySubscribe(subscribe: Function): SnapshotNodeRecord | undefined {
  return subscribeNodes.get(subscribe);
}
