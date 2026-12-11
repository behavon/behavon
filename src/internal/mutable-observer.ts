export interface MutableStateSubject {
  value: unknown;
  readonly queue: unknown[];
}

// What a labeled state carries for the root transaction holding it. Allocated on its first lock and reused
// by later roots, so a steady stream of transactions allocates nothing per locked state.
interface StateLock {
  // The root holding the lock, or undefined while no root holds it.
  root: object | undefined;
  // How many scopes of that root listed this state.
  count: number;
  // The latest surviving write of that root to this state.
  last: TransactionWrite | undefined;
  // The value before any write of the root: the committed value with the first baseLength queued updates
  // applied. -1 while not computed.
  baseLength: number;
  baseValue: unknown;
  // Whether the root's commit has started moving this state's writes into its queue.
  queued: boolean;
}

interface MutableStateMetadata {
  readonly identity: number;
  readonly generation: number;
  readonly owner: object;
  status: "live" | "released";
  label: object | undefined;
  lock: StateLock | undefined;
}

// One write of a root transaction to one state. A write holds the value itself: set runs its updater at once.
export interface TransactionWrite {
  readonly scope: object;
  readonly subject: MutableStateSubject;
  readonly value: unknown;
}

// A root transaction's journal lives on the root record itself. The transaction runtime reserves these
// fields when it creates the record.
export interface MutableTransactionRootStorage {
  // Surviving writes of every scope of the root, in the order they were made.
  writes: TransactionWrite[] | undefined;
  // Plain (unlabeled) updates made inside run, held until the root ends.
  deferred: Map<MutableStateSubject, unknown[]> | undefined;
}

export interface MutableTransactionScopeStorage {
  // Whether the scope has a surviving write in its root's journal.
  wrote: boolean;
}

export interface MutableStateInspection {
  readonly identity: number;
  readonly generation: number;
  readonly owner: object;
  readonly status: "live" | "released";
  readonly queuedUpdates: number;
  readonly labeled: boolean;
  readonly locked: boolean;
}

const observerMetadata = Symbol("behavon.mutableObserverMetadata");

type MutableStateSubjectWithMetadata = MutableStateSubject & {
  [observerMetadata]?: MutableStateMetadata;
};

const noSubjects: readonly MutableStateSubject[] = Object.freeze([]);

class MutableObserver {
  readonly #labels = new WeakMap<object, Map<object, MutableStateSubject>>();
  #nextIdentity = 1;
  #nextGeneration = 1;

  register(subject: MutableStateSubject, owner: object): void {
    const target = subject as MutableStateSubjectWithMetadata;
    if (target[observerMetadata] !== undefined) {
      throw new Error("Behavon MutableObserver cannot register the same StateCell more than once");
    }
    target[observerMetadata] = {
      identity: this.#nextIdentity++,
      generation: this.#nextGeneration++,
      owner,
      status: "live",
      label: undefined,
      lock: undefined,
    };
  }

  registerLabel(subject: MutableStateSubject, owner: object, label: object): void {
    const metadata = this.#requireLive(subject);
    if (metadata.owner !== owner) {
      throw new Error("Behavon MutableObserver state label owner mismatch");
    }
    if (metadata.label !== undefined && metadata.label !== label) {
      throw new Error("Behavon.useLabelState cannot change its StateId at a mounted Hook position");
    }
    const labels = this.#labels.get(owner) ?? new Map<object, MutableStateSubject>();
    const existing = labels.get(label);
    if (existing !== undefined && existing !== subject) {
      throw new Error("Behavon.useLabelState cannot reuse the same StateId in one Model instance");
    }
    labels.set(label, subject);
    this.#labels.set(owner, labels);
    metadata.label = label;
  }

  labeledSubject(owner: object, label: object): MutableStateSubject | undefined {
    return this.#labels.get(owner)?.get(label);
  }

  label(subject: MutableStateSubject): object | undefined {
    return this.#requireLive(subject).label;
  }

  // Takes one more lock on the state for the root. Returns true when the root did not hold it before.
  lock(subject: MutableStateSubject, root: object): boolean {
    const metadata = this.#requireLive(subject);
    const lock = metadata.lock;
    if (lock === undefined) {
      metadata.lock = { root, count: 1, last: undefined, baseLength: -1, baseValue: undefined, queued: false };
      return true;
    }
    if (lock.root === root) {
      lock.count += 1;
      return false;
    }
    if (lock.root !== undefined) {
      throw new Error("Behavon transaction cannot lock a StateCell held by another root transaction");
    }
    lock.root = root;
    lock.count = 1;
    return true;
  }

  lockRoot(subject: MutableStateSubject): object | undefined {
    const lock = this.#requireLive(subject).lock;
    return lock === undefined ? undefined : lock.root;
  }

  // Records a write of the scope. The value is final: the caller has already run any updater.
  write(
    root: MutableTransactionRootStorage,
    scope: MutableTransactionScopeStorage,
    subject: MutableStateSubject,
    value: unknown,
  ): void {
    const lock = this.#requireLive(subject).lock;
    if (lock === undefined || lock.root !== root) {
      throw new Error("Behavon transaction setter requires its StateId in the active root lock set");
    }
    const entry: TransactionWrite = { scope, subject, value };
    lock.last = entry;
    if (root.writes === undefined) root.writes = [entry];
    else root.writes.push(entry);
    scope.wrote = true;
  }

  // The value the root sees: its latest surviving write, or else the committed value with the updates
  // queued before the lock applied. The second is computed once per queue length and kept on the lock.
  transactionValue(
    root: object,
    subject: MutableStateSubject,
    apply: (value: unknown, queue: readonly unknown[], start: number, end: number) => unknown,
  ): unknown {
    const lock = this.#requireLive(subject).lock;
    const held = lock !== undefined && lock.root === root;
    if (held && lock.last !== undefined) return lock.last.value;
    const length = subject.queue.length;
    if (length === 0) return subject.value;
    if (held && lock.baseLength === length) return lock.baseValue;
    const value = apply(subject.value, subject.queue, 0, length);
    if (held) {
      lock.baseLength = length;
      lock.baseValue = value;
    }
    return value;
  }

  // True the first time the root's commit reaches this state, false after that.
  beginQueueing(root: object, subject: MutableStateSubject): boolean {
    const lock = this.#requireLive(subject).lock;
    if (lock === undefined || lock.root !== root || lock.queued) return false;
    lock.queued = true;
    return true;
  }

  // Drops the writes of one scope and leaves the other scopes' writes in order.
  discardScopeWrites(root: MutableTransactionRootStorage, scope: MutableTransactionScopeStorage): void {
    if (!scope.wrote) return;
    scope.wrote = false;
    const writes = root.writes;
    if (writes === undefined) return;
    const kept: TransactionWrite[] = [];
    for (const entry of writes) {
      const lock = (entry.subject as MutableStateSubjectWithMetadata)[observerMetadata]?.lock;
      if (lock !== undefined && lock.root === root) lock.last = undefined;
      if (entry.scope !== scope) kept.push(entry);
    }
    for (const entry of kept) {
      const lock = (entry.subject as MutableStateSubjectWithMetadata)[observerMetadata]?.lock;
      if (lock !== undefined && lock.root === root) lock.last = entry;
    }
    root.writes = kept.length === 0 ? undefined : kept;
  }

  // Takes back one lock of the root on each state; a state no scope of the root lists any more is released.
  releaseLocks(root: object, subjects: readonly MutableStateSubject[]): void {
    for (const subject of subjects) {
      const lock = (subject as MutableStateSubjectWithMetadata)[observerMetadata]?.lock;
      if (lock === undefined || lock.root !== root) continue;
      if (lock.count > 1) {
        lock.count -= 1;
        continue;
      }
      lock.root = undefined;
      lock.count = 0;
      lock.last = undefined;
      lock.baseLength = -1;
      lock.baseValue = undefined;
      lock.queued = false;
    }
  }

  // Ends the root's hold on every state it still holds and drops its journal.
  releaseRoot(root: MutableTransactionRootStorage, subjects: readonly MutableStateSubject[]): void {
    root.writes = undefined;
    for (const subject of subjects) {
      const lock = (subject as MutableStateSubjectWithMetadata)[observerMetadata]?.lock;
      if (lock === undefined || lock.root !== root) continue;
      lock.root = undefined;
      lock.count = 0;
      lock.last = undefined;
      lock.baseLength = -1;
      lock.baseValue = undefined;
      lock.queued = false;
    }
  }

  deferUntilRootEnd<Update>(root: MutableTransactionRootStorage, subject: MutableStateSubject, update: Update): void {
    this.#requireLive(subject);
    const updates = root.deferred ??= new Map<MutableStateSubject, unknown[]>();
    const subjectUpdates = updates.get(subject);
    if (subjectUpdates === undefined) updates.set(subject, [update]);
    else subjectUpdates.push(update);
  }

  releaseRootDeferred(root: MutableTransactionRootStorage): readonly MutableStateSubject[] {
    const updates = root.deferred;
    if (updates === undefined) return noSubjects;
    root.deferred = undefined;
    const released: MutableStateSubject[] = [];
    for (const [subject, subjectUpdates] of updates) {
      const metadata = (subject as MutableStateSubjectWithMetadata)[observerMetadata];
      if (metadata?.status !== "live") continue;
      subject.queue.push(...subjectUpdates);
      released.push(subject);
    }
    return released;
  }

  enqueueExternal<Update>(subject: MutableStateSubject, update: Update): void {
    this.#requireLive(subject);
    subject.queue.push(update);
  }

  enqueue<Update>(subject: MutableStateSubject, update: Update): void {
    this.#requireLive(subject);
    subject.queue.push(update);
  }

  value<Value>(subject: MutableStateSubject): Value {
    this.#requireLive(subject);
    return subject.value as Value;
  }

  queuedUpdateCount(subject: MutableStateSubject): number {
    this.#requireLive(subject);
    return subject.queue.length;
  }

  owner(subject: MutableStateSubject): object {
    const metadata = (subject as MutableStateSubjectWithMetadata)[observerMetadata];
    if (metadata === undefined) {
      throw new Error("Unknown Behavon MutableObserver StateCell inspection target");
    }
    return metadata.owner;
  }

  // The live queue, for reading a fixed range in place. Callers do not write to it.
  queue<Update>(subject: MutableStateSubject): readonly Update[] {
    this.#requireLive(subject);
    return subject.queue as Update[];
  }

  queuedUpdates<Update>(
    subject: MutableStateSubject,
    start: number,
    end: number,
  ): readonly Update[] {
    this.#requireLive(subject);
    return subject.queue.slice(start, end) as Update[];
  }

  consumePrefix(subject: MutableStateSubject, consumed: number): void {
    this.#requireLive(subject);
    if (consumed > 0) subject.queue.splice(0, consumed);
  }

  commit(subject: MutableStateSubject, value: unknown, consumed: number): void {
    this.#requireLive(subject);
    subject.value = value;
    if (consumed > 0) subject.queue.splice(0, consumed);
  }

  discardSuffix(subject: MutableStateSubject, baseline: number): void {
    this.#requireLive(subject);
    if (subject.queue.length > baseline) subject.queue.splice(baseline);
  }

  release(subject: MutableStateSubject): void {
    const metadata = (subject as MutableStateSubjectWithMetadata)[observerMetadata];
    if (metadata === undefined) {
      throw new Error("Behavon MutableObserver received an unregistered StateCell");
    }
    metadata.status = "released";
  }

  inspect(subject: MutableStateSubject): MutableStateInspection {
    const metadata = (subject as MutableStateSubjectWithMetadata)[observerMetadata];
    if (metadata === undefined) {
      throw new Error("Unknown Behavon MutableObserver StateCell inspection target");
    }
    return Object.freeze({
      identity: metadata.identity,
      generation: metadata.generation,
      owner: metadata.owner,
      status: metadata.status,
      queuedUpdates: subject.queue.length,
      labeled: metadata.label !== undefined,
      locked: metadata.lock !== undefined && metadata.lock.root !== undefined,
    });
  }

  #requireLive(subject: MutableStateSubject): MutableStateMetadata {
    const metadata = (subject as MutableStateSubjectWithMetadata)[observerMetadata];
    if (metadata === undefined) {
      throw new Error("Behavon MutableObserver received an unregistered StateCell");
    }
    if (metadata.status !== "live") {
      throw new Error("Behavon MutableObserver received a released StateCell");
    }
    return metadata;
  }
}

export const mutableObserver = new MutableObserver();

export function inspectMutableStateForTests(
  subject: MutableStateSubject,
): MutableStateInspection {
  return mutableObserver.inspect(subject);
}
