import Behavon, { createResource, FutureCancellationError, useEffect, useExport, useFuture, useReducer, useResource } from "behavon";
// @ts-expect-error Packed declarations do not expose the removed dependency Hook name.
import { use as removedUse } from "behavon";
import type {
  BehavonInterfaceDescriptor,
  DependencyProxy,
  Model,
  ModelHandle,
  ModelInstance,
  MutableHandle,
  PortDescriptor,
  SnapshotId,
  SnapshotRootId,
  StateId,
  TransactionId,
  Signal,
  Slot,
  StateSetter,
  Reducer,
  ReducerDispatch,
  ResourceRequest,
  ResourceAbortSignal,
  ResourceSnapshot,
  Future,
  FutureAbortSignal,
  FutureSnapshot,
  TypedModelRef,
} from "behavon";
// @ts-expect-error UntypedModelRef was removed with the Port-less Model API.
import type { UntypedModelRef } from "behavon";

export function PackedReactCorrespondingHookTypeFailures(): void {
  const memo: number = Behavon.useMemo(() => 1, []);
  /* eslint-disable behavon-hooks/exhaustive-deps -- packed type-only invalid reproductions exercise declaration-level rejection */
  // @ts-expect-error Packed useMemo requires an explicit dependency list.
  const missingMemoDependencies = Behavon.useMemo(() => 1);
  // @ts-expect-error Packed useMemo dependencies must be a readonly array.
  const malformedMemoDependencies = Behavon.useMemo(() => 1, "not dependencies");
  // @ts-expect-error Packed useMemo requires a callable factory.
  const malformedMemoFactory = Behavon.useMemo(1, []);
  /* eslint-enable behavon-hooks/exhaustive-deps */

  const external: number = Behavon.useSyncExternalStore(
    () => () => undefined,
    () => 1,
  );
  // @ts-expect-error Packed subscribe must return an unsubscribe function.
  const malformedSubscribe = Behavon.useSyncExternalStore(() => undefined, () => 1);
  // @ts-expect-error Packed getSnapshot must be callable.
  const malformedSnapshotReader = Behavon.useSyncExternalStore(() => () => undefined, 1);

  // @ts-expect-error Packed Effect setup cannot return a Promise cleanup.
  useEffect(() => Promise.resolve(), []);
  // @ts-expect-error Packed Effect cleanup must be a function when setup returns a value.
  useEffect(() => 1, []);
  void [memo, missingMemoDependencies, malformedMemoDependencies, malformedMemoFactory];
  void [external, malformedSubscribe, malformedSnapshotReader];
}

type PackageStopReason = { kind: "requested" | "lost" };
const packageResource = createResource({
  open: ({ input }: { input: { seed: number }; signal: ResourceAbortSignal; terminated(reason: PackageStopReason): void }) => ({ value: input.seed }),
  close: (_context: { resource: { value: number }; reason?: PackageStopReason }) => undefined,
  abort: (_context: { resource?: { value: number }; reason?: PackageStopReason }) => undefined,
  actions: {
    read: ({ resource }: { resource: { value: number }; signal: ResourceAbortSignal }) => resource.value,
    // Without a declared AbortSignal (lib ES2024 only), the signal is the same minimal shape as the Future one.
    checked: ({ resource, signal }: { resource: { value: number }; signal: ResourceAbortSignal }) => {
      const future: FutureAbortSignal = signal;
      const listener = () => undefined;
      future.addEventListener("abort", listener, { once: true });
      future.removeEventListener("abort", listener);
      signal.throwIfAborted();
      return signal.aborted ? undefined : resource.value;
    },
    asyncLike: ({ resource }: { resource: { value: number }; signal: ResourceAbortSignal }): PromiseLike<number> =>
      Promise.resolve(resource.value),
  },
});
const packageResourceWithoutActions = createResource({
  open: () => ({}),
  close: () => undefined,
  abort: () => undefined,
});

export function usePackedResourceContract(seed: number) {
  const [snapshot, resource] = useResource(packageResource, { seed });
  const current: ResourceSnapshot<PackageStopReason> = snapshot;
  const request = undefined as unknown as ReturnType<typeof resource.open>;
  const checkedRequest: ResourceRequest = request;
  const value = undefined as unknown as ReturnType<typeof resource.read>;
  const checkedValue: number = value;
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- packed type-only managed action signature probe is never executed
  const normalized: Promise<number> = resource.asyncLike();
  const [, noActions] = useResource(packageResourceWithoutActions, undefined);
  // @ts-expect-error Packed Resource declarations without actions do not expose arbitrary members.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- packed type-only invalid action probe is never executed
  noActions.unknownAction();
  // @ts-expect-error Packed useResource preserves its input shape.
  // eslint-disable-next-line behavon-hooks/canonical-api -- package type-negative probe intentionally discards the invalid call
  useResource(packageResource, { seed: "wrong" });
  // @ts-expect-error Packed managed action preserves its argument list.
  const wrongReadArguments: Parameters<typeof resource.read> = [1];
  void wrongReadArguments;
  return { current, request: checkedRequest, value: checkedValue, normalized };
}

export function usePackedFutureContract(seed: number) {
  const future = useFuture(async (input: number, context) => {
    const signal: FutureAbortSignal = context.signal;
    const abortListener = () => undefined;
    signal.addEventListener("abort", abortListener, { once: true });
    signal.removeEventListener("abort", abortListener);
    signal.throwIfAborted();
    if (signal.aborted) context.abort(signal.reason);
    return input + seed;
  }, { concurrency: "serial" });
  const checked: Future<number, number> = future;
  const snapshot: FutureSnapshot<number> = checked.snapshot();
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- packed type-only Future completion signature probe is never executed
  const completion: Promise<number> = checked.start(seed);
  checked.rejected.subscribe(({ reason }) => {
    if (reason instanceof FutureCancellationError) {
      const kind: "explicit" | "superseded" | "self" | "owner-dispose" = reason.kind;
      void kind;
    }
  });
  // @ts-expect-error Packed Future input is preserved.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- packed type-negative probe is never executed
  checked.start("wrong");
  // @ts-expect-error useFuture requires an explicit supported concurrency mode.
  const invalidFuture = useFuture(async () => 1, {});
  invalidFuture.snapshot();
  return { snapshot, completion };
}

const packedReducer: Reducer<number, [number]> = (state, action) => state + action;
const packedDispatchType = undefined as unknown as ReducerDispatch<[number]>;
void packedReducer;
void packedDispatchType;

export function usePackedReducerContract() {
  const [count, dispatch] = useReducer((state: number, action: number) => state + action, 0);
  const state: number = count;
  const result: void = dispatch(1);
  // @ts-expect-error Packed reducer dispatch rejects a missing action.
  dispatch();
  // @ts-expect-error Packed reducer dispatch rejects more than one action.
  dispatch(1, 2);
  const [initialized] = Behavon.useReducer(
    (current: number, action: number) => current + action,
    "3",
    (initial: string) => Number(initial),
  );
  return { state, result, initialized };
}

void removedUse;
// @ts-expect-error Packed default facade has no old compatibility member.
Behavon.use;

interface PackagePort {
  snapshotId: SnapshotRootId<number>;
  changed: Signal<[value: number]>;
  receive: Slot<[value: number]>;
}

const packagePort = Behavon.createPort<PackagePort>({
  snapshotId: Behavon.SnapshotType(),
  changed: Behavon.SignalType(),
  receive: Behavon.SlotType(),
});
const packagePortDescriptor: PortDescriptor<PackagePort> = packagePort;

type PackageUnionPort = { changed: Signal } | { receive: Slot };
// @ts-expect-error Packed createPort rejects a union Port.
Behavon.createPort<PackageUnionPort>({ changed: Behavon.SignalType() });
interface PackageUnionMemberPort {
  endpoint: Signal | Slot;
}
// @ts-expect-error Packed createPort rejects union members.
Behavon.createPort<PackageUnionMemberPort>({ endpoint: Behavon.SignalType() });

declare const packagePortSymbol: unique symbol;
interface PackageSymbolKeyPort {
  [packagePortSymbol]: Signal;
}
// @ts-expect-error Packed createPort rejects non-string top-level Port keys.
Behavon.createPort<PackageSymbolKeyPort>({ [packagePortSymbol]: Behavon.SignalType() });

interface PackageNumberKeyPort {
  0: Signal;
}
// @ts-expect-error Packed createPort rejects numeric top-level Port keys.
Behavon.createPort<PackageNumberKeyPort>({ 0: Behavon.SignalType() });

interface PackageEmptyNamePort {
  "": Signal;
}
// @ts-expect-error Packed createPort rejects an empty unified-namespace member name.
Behavon.createPort<PackageEmptyNamePort>({ "": Behavon.SignalType() });

interface PackageProtoNamePort {
  __proto__: Signal;
}
// @ts-expect-error Packed createPort rejects the unsafe __proto__ member name.
Behavon.createPort<PackageProtoNamePort>({ __proto__: Behavon.SignalType() });

interface PackageEmptyPort {}
// @ts-expect-error Packed createPort requires a non-empty finite Port interface.
Behavon.createPort<PackageEmptyPort>({});
// @ts-expect-error Packed object cannot associate a descriptor with a Model body.
Behavon.createPort<object>({});
// @ts-expect-error Packed {} cannot associate a descriptor with a Model body.
Behavon.createPort<{}>({});

interface PackageCallablePort {
  (value: number): void;
  fire: Signal;
}
// @ts-expect-error Packed Ports reject call signatures.
Behavon.createPort<PackageCallablePort>({ fire: Behavon.SignalType() });

interface PackageConstructablePort {
  new (value: number): object;
  fire: Signal;
}
// @ts-expect-error Packed Ports reject construct signatures.
Behavon.createPort<PackageConstructablePort>({ fire: Behavon.SignalType() });

interface PackageSignalSnapshotPort {
  endpoint: Signal<[value: number]> & SnapshotRootId<number>;
}
// @ts-expect-error Packed createPort rejects endpoint/snapshot intersections.
Behavon.createPort<PackageSignalSnapshotPort>({ endpoint: Behavon.SignalType() });

interface PackageAugmentedSignalPort {
  endpoint: Signal<[value: number]> & { label: string };
}
// @ts-expect-error Packed createPort rejects augmented endpoint promises.
Behavon.createPort<PackageAugmentedSignalPort>({ endpoint: Behavon.SignalType() });

interface PackageOverloadedSignalPort {
  endpoint: Signal<[value: number]> & Signal<[value: string]>;
}
// @ts-expect-error Packed createPort rejects overloaded endpoint promises.
Behavon.createPort<PackageOverloadedSignalPort>({ endpoint: Behavon.SignalType() });

interface PackageIndexedSnapshotPort {
  app: SnapshotRootId<number> & Readonly<Record<string, SnapshotId<number>>>;
}
// @ts-expect-error Packed createPort rejects open nested snapshot identities.
Behavon.createPort<PackageIndexedSnapshotPort>({ app: Behavon.SnapshotType() });

declare const packageSnapshotChild: unique symbol;
interface PackageSymbolSnapshotPort {
  app: SnapshotRootId<number> & { [packageSnapshotChild]: SnapshotId<string> };
}
// @ts-expect-error Packed createPort rejects custom symbol snapshot children.
Behavon.createPort<PackageSymbolSnapshotPort>({ app: Behavon.SnapshotType() });

interface PackageReservedMarkerSnapshotPort {
  app: SnapshotRootId<number> & { $: SnapshotId<string> };
}
Behavon.createPort<PackageReservedMarkerSnapshotPort>({
  // @ts-expect-error Packed snapshot Ports reserve $ for the payload marker.
  app: { $: Behavon.SnapshotType() },
});

interface PackageProtoSnapshotPort {
  app: SnapshotRootId<number> & { __proto__: SnapshotId<string> };
}
Behavon.createPort<PackageProtoSnapshotPort>({
  // @ts-expect-error Packed snapshot Ports reject recursive __proto__ keys.
  app: { $: Behavon.SnapshotType(), __proto__: Behavon.SnapshotType() },
});

interface PackageCallableSnapshotRootPort {
  app: SnapshotRootId<number> & ((value: number) => string);
}
Behavon.createPort<PackageCallableSnapshotRootPort>({
  // @ts-expect-error Packed snapshot roots reject call signatures.
  app: Behavon.SnapshotType(),
});

interface PackageConstructableSnapshotRootPort {
  app: SnapshotRootId<number> & { new (value: number): object };
}
Behavon.createPort<PackageConstructableSnapshotRootPort>({
  // @ts-expect-error Packed snapshot roots reject construct signatures.
  app: Behavon.SnapshotType(),
});

type PackageCallableSnapshotBranch = {
  child: SnapshotId<number>;
} & ((value: number) => string);
interface PackageCallableSnapshotBranchPort {
  app: SnapshotRootId<number> & { branch: PackageCallableSnapshotBranch };
}
Behavon.createPort<PackageCallableSnapshotBranchPort>({
  app: {
    $: Behavon.SnapshotType(),
    // @ts-expect-error Packed nested snapshot objects reject call signatures.
    branch: { child: Behavon.SnapshotType() },
  },
});

type PackageConstructableSnapshotBranch = {
  child: SnapshotId<number>;
} & { new (value: number): object };
interface PackageConstructableSnapshotBranchPort {
  app: SnapshotRootId<number> & { branch: PackageConstructableSnapshotBranch };
}
Behavon.createPort<PackageConstructableSnapshotBranchPort>({
  app: {
    $: Behavon.SnapshotType(),
    // @ts-expect-error Packed nested snapshot objects reject construct signatures.
    branch: { child: Behavon.SnapshotType() },
  },
});

interface PackageNestedRootSnapshotPort {
  app: SnapshotRootId<number> & { child: SnapshotRootId<string> };
}
Behavon.createPort<PackageNestedRootSnapshotPort>({
  app: {
    $: Behavon.SnapshotType(),
    // @ts-expect-error Packed recursive snapshot members cannot promise an independent root.
    child: Behavon.SnapshotType(),
  },
});

interface PackageNumberSnapshotPort {
  app: SnapshotRootId<number> & { 0: SnapshotId<string> };
}
// @ts-expect-error Packed createPort rejects numeric snapshot children.
Behavon.createPort<PackageNumberSnapshotPort>({ app: Behavon.SnapshotType() });

const PackagePortModel: Model<number, string, PackagePort> = (input) => {
  Behavon.useExport(packagePort, "snapshotId");
  const changed = Behavon.useCallback((value: number) => value, []);
  Behavon.useSignal(packagePort, "changed", changed);
  const exportedChanged: Signal<readonly [value: number]> = Behavon.useExport(packagePort, "changed");
  void exportedChanged;
  const receive = Behavon.useCallback((value: number) => value, []);
  Behavon.useSlot(packagePort, "receive", receive);
  return String(input);
};
const packagePortInstance: ModelInstance<number, string, PackagePort> = Behavon.createModel(
  PackagePortModel,
  1,
);
const packagePortSnapshot: SnapshotRootId<number> = packagePortInstance.snapshotId;
void [packagePortDescriptor, packagePortSnapshot];

export function RemovedExportInitializerContract(): undefined {
  // @ts-expect-error Packed useExport takes a Port declared with createPort; the initializer form was removed.
  useExport(() => ({ value: 1 as const }));
  return undefined;
}

export function useSnapshotIdentityContract() {
  const snapshots = Behavon.createId({
    $: Behavon.SnapshotType<{ readonly version: number }>(),
    change: Behavon.SnapshotType<string>(),
  });
  const root: SnapshotRootId<{ readonly version: number }> = snapshots;
  const child: SnapshotId<string> = snapshots.change;
  const direct = Behavon.createId(Behavon.SnapshotType<number>());
  const [current, publish] = Behavon.useSnapshot(snapshots);
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only packed signature probe is never executed
  publish({ version: 1 });
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only packed signature probe is never executed
  publish(snapshots.change, "next");
  // @ts-expect-error Built snapshot publishers reject zero arguments.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only invalid packed arity probe is never executed
  publish();
  // @ts-expect-error Built snapshot publishers reject three or more arguments.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only invalid packed arity probe is never executed
  publish(snapshots.change, "next", "extra");
  const [directCurrent, directPublish] = Behavon.useSnapshot(direct);
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only packed root-only signature probe is never executed
  directPublish(1);
  const directRead: number | undefined = Behavon.getSnapshot(direct)();
  // @ts-expect-error Built root-only publishers have no child target overload.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only invalid packed signature probe is never executed
  directPublish(snapshots.change, "invalid");
  // @ts-expect-error Built child identities cannot own a snapshot family.
  Behavon.useSnapshot(snapshots.change);
  // @ts-expect-error Built createId roots must declare a payload.
  Behavon.createId({ change: Behavon.SnapshotType<string>() });
  // @ts-expect-error Built descriptors validate every child recursively.
  Behavon.createId({ $: Behavon.SnapshotType<number>(), invalid: 1 });
  // @ts-expect-error Built nested $ declarations require SnapshotType markers.
  Behavon.createId({
    $: Behavon.SnapshotType<number>(),
    group: { $: "invalid", child: Behavon.SnapshotType<string>() },
  });
  return { root, child, current, directCurrent, directRead };
}

const packageTransactionStates = Behavon.createId({
  count: Behavon.StateType<number>(),
});
const packageStateId: StateId<number> = packageTransactionStates.count;

const packageTransactionPort = Behavon.createPort<{ packageTransaction: Signal }>({
  packageTransaction: Behavon.SignalType(),
});

export function useTransactionContract(): number {
  const [count] = Behavon.useLabelState(packageStateId, 0);
  const execute = Behavon.useCallback(() => {
    const id: TransactionId = Behavon.createId();
    Behavon.transaction.start(id, [packageStateId]);
    Behavon.transaction.run(id, ({ get, set }) => set(packageStateId, get(packageStateId) + 1));
    // @ts-expect-error Built transaction.run rejects async bodies.
    Behavon.transaction.run(id, async () => 1); // eslint-disable-line behavon-hooks/evaluation-purity -- type-only invalid synchronous-contract probe
    const thenableBody = (): PromiseLike<number> => Promise.resolve(1);
    // @ts-expect-error Built transaction.run rejects PromiseLike-returning bodies.
    Behavon.transaction.run(id, thenableBody);
    Behavon.transaction.commit(id);
    const committed: boolean = Behavon.transaction.atomic([packageStateId], ({ get, set }) => {
      set(packageStateId, get(packageStateId) + 1);
      return true;
    });
    void committed;
    // @ts-expect-error Built transaction.atomic requires a boolean return.
    Behavon.transaction.atomic([], () => {}); // eslint-disable-line behavon-hooks/atomic-body-return -- type-only missing return probe
    // @ts-expect-error Built transaction.atomic rejects async bodies.
    Behavon.transaction.atomic([], async () => true); // eslint-disable-line behavon-hooks/evaluation-purity -- type-only invalid synchronous-contract probe
  }, []);
  Behavon.useSignal(packageTransactionPort, "packageTransaction", execute);
  Behavon.useExport(packageTransactionPort, "packageTransaction");
  return count;
}

export function useNamedEffectContract(): void {
  useEffect(() => undefined, []);
}

// @ts-expect-error The editable handle is not a named package export.
type NoPublicDocument = import("behavon").SelectionDocument<number>;
type Editor = import("behavon").SelectionTool<number>["document"];
const selectionChannel = Behavon.createId({
  $: Behavon.SnapshotType<Editor>(),
  child: Behavon.SnapshotType<Editor | null>(),
});
export function useSelectionPublicationContract() {
  const tool = Behavon.useSelection<number>();
  const [current, publish] = Behavon.useSnapshot(selectionChannel);
  const read = Behavon.getSnapshot(selectionChannel.child);
  const run = Behavon.useCallback(() => {
    publish(tool.document);
    publish(previous => {
      previous?.selectAll();
      return tool.createDocument<number>();
    });
    publish(selectionChannel.child, tool.document);
    publish(selectionChannel.child, previous => {
      previous?.selectAll();
      return previous ?? null;
    });
    current?.selectAll();
    read()?.selectAll();
    return read()?.selection.length;
  }, [tool, current, publish, read]);
  return run;
}

export function useSelectionContract() {
  const tool = Behavon.useSelection<{ id: string }, number>();
  const view: import("behavon").SelectionView<{ id: string }, number> = tool.document;
  const run = Behavon.useCallback(() => {
    const custom = tool.createDocument<number, number, { value: number }>();
    const mixed = custom.selectAll().data([1, 2]).join(e => e.append(d => ({ score: d })));
    mixed.each(function () {
      // @ts-expect-error Retained nodes may have only value.
      this.score.toFixed();
      if ("score" in this) this.score.toFixed();
      else this.value.toFixed();
    });
    const update: ReturnType<typeof custom.selectAll> = custom.selectAll().data({ 0: 3, length: 1 });
    const result = update.join(e => e.append(d => ({ value: d })));
    result.each(function (d, i, group) {
      this.value = d + group[i]!.__data__;
      // @ts-expect-error User nodes retain their declared fields.
      this.value = "invalid";
    });
    const rows = tool.document.selectAll().data([{ id: "A" }], row => row.id).join(e => e.append(() => ({})));
    const joined: ReturnType<typeof tool.document.selectAll> = rows;
    const pending = joined.selectAll().data(row => new Uint16Array([row.id.length]));
    pending.exit().filter((d, i) => d > i).remove();
    const cells = pending.order().join(
      enter => enter.append(() => ({})).each(d => d.toFixed()),
      update => update.filter(d => d > 0),
      exit => exit.remove(),
    ).sort((a, b) => a - b);
    const values: number[] = cells.data();
    cells.call(s => s.size() === values.length);
    cells.each(() => {}).data((row, i) => [row.id.length + i]).join(e => e.append(() => ({})));
    // @ts-expect-error Rebinding preserves the child element type.
    cells.data(["invalid"]);
    // @ts-expect-error Views expose no structural editing.
    view.selectAll();
    // @ts-expect-error Invalid row type.
    tool.document.selectAll().data([1]);
  }, [tool, view]);
  return run;
}

export function useMutableContract(initial: { readonly value: number }) {
  const mutable: MutableHandle<{ readonly value: number }> = Behavon.useMutable(initial);
  const current: { readonly value: number } = mutable.get();
  mutable.set({ value: current.value + 1 });
  mutable.set(previous => ({ value: previous.value + 1 }));
  // @ts-expect-error Built useMutable deliberately has no React DOM-ref .current surface.
  mutable.current;
  // @ts-expect-error Built MutableHandle preserves the initial value type.
  mutable.set("wrong");
  return mutable;
}

export function useStateOverloadContract() {
  const omitted = Behavon.useState();
  const explicit = Behavon.useState<number>();
  const initialized = Behavon.useState(1);
  const lazy = Behavon.useState(() => "ready");
  const exactOmitted: readonly [undefined, StateSetter<undefined>] = omitted;
  const exactExplicit: readonly [number | undefined, StateSetter<number | undefined>] = explicit;
  const exactInitialized: readonly [number, StateSetter<number>] = initialized;
  const exactLazy: readonly [string, StateSetter<string>] = lazy;
  return { exactOmitted, exactExplicit, exactInitialized, exactLazy } as const;
}

class CallbackConstructed {
  constructor(readonly value: number) {}
}

interface ConstructOnlyCallback {
  new(value: number): { readonly value: number };
}

interface HybridCallback {
  (this: { readonly base: number }, increment: number): string;
  new(label: string): { readonly label: string };
  readonly kind: "hybrid";
}

declare const constructOnlyCallback: ConstructOnlyCallback;
declare const hybridCallback: HybridCallback;

function CallbackFunctionShapeContract() {
  const callOnly = function (this: { readonly base: number }, increment: number): string {
    return String(this.base + increment);
  };
  const managedCallOnly = Behavon.useCallback(callOnly, []);
  const managedClass = Behavon.useCallback(CallbackConstructed, []);
  const managedConstructOnly = Behavon.useCallback(constructOnlyCallback, []);
  const managedHybrid = Behavon.useCallback(hybridCallback, []);
  const exactCallOnly: typeof callOnly = managedCallOnly;
  const exactClass: typeof CallbackConstructed = managedClass;
  const exactConstructOnly: ConstructOnlyCallback = managedConstructOnly;
  const exactHybrid: HybridCallback = managedHybrid;
  const callResult: string = managedCallOnly.call({ base: 40 }, 2);
  const classInstance: CallbackConstructed = new managedClass(1);
  const constructOnlyInstance: { readonly value: number } = new managedConstructOnly(2);
  const hybridCallResult: string = managedHybrid.call({ base: 40 }, 2);
  const hybridConstructResult: { readonly label: string } = new managedHybrid("managed");
  return {
    exactCallOnly,
    exactClass,
    exactConstructOnly,
    exactHybrid,
    callResult,
    classInstance,
    constructOnlyInstance,
    hybridCallResult,
    hybridConstructResult,
  };
}
void CallbackFunctionShapeContract;

declare const symbolEndpoint: unique symbol;

export interface ConsumerEndpoints {
  readonly changed: Signal<readonly [value: number]>;
  readonly receive: Slot<readonly [value: number]>;
  readonly relay: Signal<readonly [value: number]> & Slot<readonly [value: number]>;
  readonly voidCommand: (value: string) => void;
  readonly undefinedCommand: () => undefined;
  readonly returnsNumber: () => number;
  readonly count: number;
  readonly settings: { readonly enabled: boolean };
  readonly optional?: Signal<readonly [value: number]>;
  readonly uncertain: Signal<readonly [value: number]> | { readonly fallback: true };
  readonly dispose: Signal<readonly []>;
  readonly then: Signal<readonly []>;
  readonly toJSON: Signal<readonly []>;
  readonly constructor: Signal<readonly []>;
  readonly [symbolEndpoint]: Signal<readonly []>;
  readonly unchecked: any;
  readonly impossible: never;
}

function Child(input: number): number {
  return input;
}

export const commonModel: Model = input => input;
export const detailedModel: Model<number, string> = input => String(input);

export function callCommonDependency(dependency: DependencyProxy<{ command: Signal<[value: string]> }>) {
  return dependency.command("draft");
}

export function callDetailedDependency(dependency: DependencyProxy<ConsumerEndpoints>) {
  return dependency.changed(1);
}

export function useListenDetailedDependency(dependency: DependencyProxy<ConsumerEndpoints>) {
  const receive = Behavon.useCallback((value: number) => value, []);
  const wrong = Behavon.useCallback((value: string) => value, []);
  const result: void = Behavon.useListen(dependency.changed, receive);
  // @ts-expect-error changed delivers a number.
  Behavon.useListen(dependency.changed, wrong);
  return result;
}

export function useConnectDetailedDependency(dependency: DependencyProxy<ConsumerEndpoints>) {
  const disconnect = Behavon.useConnect(dependency.changed, dependency.receive);
  return disconnect;
}

export function useConnectDetailedDualRole(dependency: DependencyProxy<ConsumerEndpoints>) {
  Behavon.useConnect(dependency.relay, dependency.receive);
  const disconnect = Behavon.useConnect(dependency.changed, dependency.relay);
  return disconnect;
}

export function acceptCommonModelHandle(handle: ModelHandle) {
  return handle;
}

export function acceptDetailedModelHandle(handle: ModelHandle<number, number>) {
  return handle;
}

declare const detailedDependency: DependencyProxy<ConsumerEndpoints>;
type ReservedDependencyKey = "dispose" | "then" | "toJSON" | "constructor";
type AssertNever<Value extends never> = Value;
type DetailedReservedKeys = AssertNever<Extract<ReservedDependencyKey, keyof typeof detailedDependency>>;
declare const detailedReservedKeys: DetailedReservedKeys;
void detailedReservedKeys;
// @ts-expect-error Detailed dependencies preserve endpoint payload validation.
detailedDependency.changed("wrong payload");
// @ts-expect-error Slot-only dependency capabilities cannot be called directly.
detailedDependency.receive(1);
const exportedCount: number = detailedDependency.count;
const exportedSettings: { readonly enabled: boolean } = detailedDependency.settings;
void exportedCount;
void exportedSettings;
// @ts-expect-error Dependency export properties are readonly.
detailedDependency.count = 2;
// @ts-expect-error Optional endpoints are not guaranteed capabilities.
detailedDependency.optional;
// @ts-expect-error A union with a non-endpoint member is not a guaranteed capability.
detailedDependency.uncertain;
// @ts-expect-error Runtime-reserved names are never endpoint capabilities.
detailedDependency.dispose;
// @ts-expect-error Runtime-reserved names are never endpoint capabilities.
detailedDependency.then;
// @ts-expect-error Runtime-reserved names are never endpoint capabilities.
detailedDependency.toJSON;
// @ts-expect-error The inherited Object constructor is not a Behavon endpoint capability.
const constructorEndpoint: Signal = detailedDependency.constructor;
void constructorEndpoint;
// @ts-expect-error Runtime dependency Proxies do not expose symbol endpoints.
detailedDependency[symbolEndpoint];
// @ts-expect-error any does not prove a Signal or Slot endpoint capability.
detailedDependency.unchecked;
// @ts-expect-error never does not describe a realizable endpoint capability.
detailedDependency.impossible;

declare const typedRef: TypedModelRef<ConsumerEndpoints>;
declare const plainTypedShape: {
  readonly changed: Signal<readonly [value: number]>;
  readonly relay: Signal<readonly [value: number]> & Slot<readonly [value: number]>;
  readonly voidCommand: (value: string) => void;
  readonly undefinedCommand: () => undefined;
  dispose(): void;
};
declare const anyTypedRef: TypedModelRef<any>;
declare const indexedTypedRef: TypedModelRef<Readonly<Record<string, Signal>>>;

const typedSignalResult: undefined = typedRef.changed(1);
const typedRelayResult: undefined = typedRef.relay(1);
const typedVoidResult: void = typedRef.voidCommand("command");
const typedUndefinedResult: undefined = typedRef.undefinedCommand();
// @ts-expect-error A Slot cannot be invoked on a ref, so the ref does not expose it.
typedRef.receive(1);
const typedSlotResult: undefined = undefined;
const typedNumberResult: number = typedRef.returnsNumber();
const typedCount: number = typedRef.count;
const typedSettings: { readonly enabled: boolean } = typedRef.settings;
const typedOptional: Signal<readonly [value: number]> | undefined = typedRef.optional;
const typedUncertain: Signal<readonly [value: number]> | { readonly fallback: true } =
  typedRef.uncertain;
const typedThenResult: undefined = typedRef.then();
const typedToJSONResult: undefined = typedRef.toJSON();
const typedConstructorResult: undefined = typedRef.constructor();
const typedSymbolResult: undefined = typedRef[symbolEndpoint]();
const typedUnchecked: any = typedRef.unchecked;
const typedImpossible: never = typedRef.impossible;
const typedDisposeResult: void = typedRef.dispose();
const typedDescriptor: BehavonInterfaceDescriptor = Behavon.getInterface(typedRef);
void typedSignalResult;
void typedRelayResult;
void typedVoidResult;
void typedUndefinedResult;
void typedSlotResult;
void typedNumberResult;
void typedCount;
void typedSettings;
void typedOptional;
void typedUncertain;
void typedThenResult;
void typedToJSONResult;
void typedConstructorResult;
void typedSymbolResult;
void typedUnchecked;
void typedImpossible;
void typedDisposeResult;
void typedDescriptor;

// @ts-expect-error Built typed refs preserve Signal payload validation.
typedRef.changed("wrong payload");
// @ts-expect-error Built typed refs reject unknown commands.
typedRef.typo();
// @ts-expect-error The built opaque identity rejects structurally similar plain objects.
const rejectedPlainTypedRef: TypedModelRef<ConsumerEndpoints> = plainTypedShape;
void rejectedPlainTypedRef;
declare const packageUntypedRef: TypedModelRef<object>;
// @ts-expect-error A built ref without the Port's members does not prove the consumer's Needs contract.
const rejectedUntypedNarrowing: TypedModelRef<ConsumerEndpoints> = packageUntypedRef;
const anyTypedMember: any = anyTypedRef.arbitraryCommand;
const indexedTypedMember: Signal = indexedTypedRef.arbitraryCommand;
void rejectedUntypedNarrowing;
void anyTypedMember;
void indexedTypedMember;

export function useTypedRef(): unknown {
  const dependency: DependencyProxy<ConsumerEndpoints> = Behavon.usePort(typedRef);
  const changed: Signal<readonly [value: number]> = dependency.changed;
  const receive = dependency.receive;
  // @ts-expect-error Built usePort(typedRef) preserves Needs instead of reopening dynamic endpoints.
  dependency.runtimeEndpoint;
  // @ts-expect-error A built typed external view is not a Model input/output capability.
  const [invalidOutput, invalidSetter] = Behavon.useModel(typedRef);
  void dependency;
  void changed;
  void receive;
  return { invalidOutput, invalidSetter };
}

declare const detailedModelHandle: ModelHandle<number, number>;
// @ts-expect-error Detailed Model handles preserve input validation.
detailedModelHandle[1]("wrong input");

export function useDependency(ref: TypedModelRef<any>): DependencyProxy {
  const dependency = Behavon.usePort(ref);
  return dependency;
}

export function useSchemaLessDependency(ref: TypedModelRef<any>): DependencyProxy & Readonly<Record<string, any>> {
  const dependency = Behavon.usePort(ref);
  return dependency;
}

export function useConnectSchemaLessDependencies(sourceRef: TypedModelRef<any>, destinationRef: TypedModelRef<any>) {
  const sourceDependency = Behavon.usePort(sourceRef);
  const destinationDependency = Behavon.usePort(destinationRef);
  const source = sourceDependency.source;
  const destination = destinationDependency.destination;
  const disconnect = Behavon.useConnect(source, destination);
  return disconnect;
}

export function useInferredModelHandle(instance: ModelInstance<number, number>) {
  const handle: ModelHandle<number, number> = Behavon.useModel(instance);
  return handle;
}

export function createRoot(input: number): TypedModelRef<object> {
  return Behavon.createModel(Child, input);
}

const createdInstance = Behavon.createModel(Child, 1);
const createdUntypedRef: TypedModelRef<object> = createdInstance;
const assertedCreatedTypedRef = createdInstance as TypedModelRef<ConsumerEndpoints>;
void createdUntypedRef;
void assertedCreatedTypedRef;

export function useAssemblyTypedRef(ref: typeof assertedCreatedTypedRef): undefined {
  const dependency = Behavon.usePort(ref);
  Behavon.useEffect(() => {
    dependency.changed(1);
    // @ts-expect-error Built assembly typed usePort preserves the Signal payload contract.
    dependency.changed("wrong payload");
    // @ts-expect-error Built assembly typed usePort does not reopen unknown endpoint names.
    dependency.unknownEndpoint();
  }, [dependency]);
  return undefined;
}

export function useDetailedModelHandle(
  instance: ModelInstance<number, number>,
): ModelHandle<number, number> {
  const handle = Behavon.useModel(instance);
  return handle;
}

export function useEffectWithoutDependencies() {
  Behavon.useEffect(() => undefined);
}

export function useInspectTypedDependency(ref: TypedModelRef<any>) {
  const dependency = Behavon.usePort(ref);
  return Behavon.getInterface(dependency);
}

export const inspectTarget = Behavon.getInterface;

interface CallbackReceiver {
  readonly base: number;
}

export function useCallbackWithReceiver() {
  const original = function (this: CallbackReceiver, increment: number, suffix?: string): string {
    return `${this.base + increment}${suffix ?? ""}`;
  };
  const managed = Behavon.useCallback(original, []);
  const exact: typeof original = managed;
  const result: string = managed.call({ base: 40 }, 2, "!");
  void exact;
  // @ts-expect-error Built package declarations preserve the original explicit this parameter.
  managed.call({ missing: true }, 2);
  // @ts-expect-error Built package declarations preserve positional argument inference.
  managed.call({ base: 40 }, "wrong");
  return { managed, result };
}

declare const plainFunction: (...args: readonly unknown[]) => undefined;
function InvalidConnectionContract(): undefined {
  // @ts-expect-error Ordinary functions are not Behavon endpoint capabilities.
  Behavon.useConnect(plainFunction, plainFunction);
  return undefined;
}
void InvalidConnectionContract;

function RemovedTypedRelationshipOverloads(
  ref: TypedModelRef<object>,
  instance: ModelInstance<number, number>,
) {
  // @ts-expect-error Built declarations expose only schema-free usePort(ref).
  const removedTypedUse = Behavon.usePort<ConsumerEndpoints>(ref);
  // @ts-expect-error Built declarations expose only schema-free getInterface(target).
  const removedTypedGetInterface = Behavon.getInterface<ConsumerEndpoints>(ref);
  // @ts-expect-error A schema-less ModelInstance cannot be reclassified as a Port instance by useModel.
  const [removedOutput, removedSetter] = Behavon.useModel<number, number, ConsumerEndpoints>(instance);
  // @ts-expect-error Built declarations require a live Model ref and reject null.
  const removedNullableUse = Behavon.usePort(null);
  return {
    removedTypedUse,
    removedNullableUse,
    interfaceEndpoints: removedTypedGetInterface.endpoints,
    removedOutput,
    removedSetter,
  };
}
void RemovedTypedRelationshipOverloads;

// @ts-expect-error The legacy ModelRef export remains absent from the built package.
import type { ModelRef } from "behavon";

// @ts-expect-error The built package exposes only the hard-renamed createModel API.
Behavon.createModelRoot;

import { bag as packedBag, createMachine as packedCreateMachine, rl as packedRl, term as packedTerm, v as packedV } from "behavon";
import type {
  MachineController as packedMachineController,
  MachineMeta as packedMachineMeta,
  MachineRef as packedMachineRef,
  MachineTraceEntry as packedMachineTraceEntry,
  MachineType as packedMachineType,
  RuleTerm as packedRuleTerm,
  StepResult as packedStepResult,
  Term as packedTerm_,
} from "behavon";

const packedMachine = packedCreateMachine<{ readonly seed: number }>({
  initial: (input) => packedBag("idle", packedTerm("seed", input.seed)),
  rules: [packedRl("start", packedBag("idle", packedV("X")), packedBag("running", packedV("X")))],
});
const packedInputlessMachine = Behavon.createMachine({ initial: "idle", rules: [] });

export function usePackedMachineContract(seed: number) {
  const [meta, machine] = Behavon.useMachine(packedMachine, { seed }, { notify: "manual", trace: { limit: 10 } });
  const type: packedMachineType<{ readonly seed: number }> = packedMachine;
  const exactMeta: packedMachineMeta = meta;
  const exactController: packedMachineController = machine;
  const current: packedTerm_ = meta.term;
  const rules: readonly packedRuleTerm[] = meta.rules;
  const ref: packedMachineRef = [machine.get, machine];
  const step = undefined as unknown as ReturnType<typeof machine.apply>;
  const checkedStep: packedStepResult = step;
  const entries = undefined as unknown as ReturnType<typeof machine.trace.read>;
  const checkedEntries: readonly packedMachineTraceEntry[] = entries;
  const [, inputless] = Behavon.useMachine(packedInputlessMachine, undefined, { modules: { other: ref } });
  // @ts-expect-error useMachine preserves the input shape of its machine type.
  // eslint-disable-next-line behavon-hooks/canonical-api -- type-negative probe intentionally discards the invalid call
  Behavon.useMachine(packedMachine, { seed: "wrong" });
  // @ts-expect-error notify accepts only the three publication policies.
  // eslint-disable-next-line behavon-hooks/canonical-api -- type-negative probe intentionally discards the invalid call
  Behavon.useMachine(packedMachine, { seed }, { notify: "sometimes" });
  // @ts-expect-error A machine controller does not expose arbitrary members.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only invalid member probe is never executed
  machine.missing();
  // @ts-expect-error apply requires a rule label.
  const wrongApplyArguments: Parameters<typeof machine.apply> = [1];
  // @ts-expect-error A term cannot be a plain object.
  const wrongTerm: packedTerm_ = { value: 1 };
  void [type, exactMeta, exactController, current, rules, checkedStep, checkedEntries, inputless, wrongApplyArguments, wrongTerm];
}

import { useArrayState as usePackedArrayState } from "behavon";
import type {
  ArrayStateDirty as packedArrayStateDirty,
  ArrayStateHandle as packedArrayStateHandle,
  ArrayStateSetter as packedArrayStateSetter,
} from "behavon";

export function usePackedArrayStateContract(index: number) {
  const handle = usePackedArrayState([[1, 2], [3, 4]]);
  const [grid, setAt, dirty] = Behavon.useArrayState<readonly [number[], string[]]>([[1], ["a"]]);
  const checkedDirty: packedArrayStateDirty = dirty;
  const checkedSetter: packedArrayStateSetter<readonly [number[], string[]]> = setAt;
  const checkedHandle: packedArrayStateHandle<number[][]> = handle;
  handle[1]([0], (prev) => prev);
  setAt([0, index], (n: number) => n + 1);
  setAt([1, index], "next");
  // @ts-expect-error Packed declarations reject wrong tuple branch element type.
  setAt([1, index], 123);
  // @ts-expect-error Packed declarations reject paths deeper than leaf dimension.
  handle[1]([0, 1, 2], 0);
  // @ts-expect-error Packed declarations enforce readonly nested arrays.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only negative probe verifies packed readonly array rejection
  grid[0].push(2);
  void [checkedDirty, checkedSetter, checkedHandle];
  return handle;
}

export function usePackedTypedArrayStateContract(index: number) {
  const [typed, setAt, dirty] = usePackedArrayState(Uint8Array.of(1, 2));
  const value: number = typed[index];
  const typedDirty: packedArrayStateDirty = dirty;
  setAt([index], (previous) => previous + 1);
  setAt([], (previous) => previous.slice());
  // @ts-expect-error Packed typed indices are readonly.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only negative probe
  typed[index] = 9;
  // @ts-expect-error Packed typed state omits in-place methods.
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- type-only negative probe
  typed.fill(0);
  // @ts-expect-error Packed scalar setter rejects a BigInt leaf.
  setAt([index], 2n);
  // @ts-expect-error Packed root setter rejects a different brand.
  setAt([], new Int16Array(2));

  const [nested, setNestedAt] = usePackedArrayState<readonly [Uint8Array, BigInt64Array]>([
    Uint8Array.of(1), BigInt64Array.of(2n),
  ]);
  const scalar: bigint = nested[1][index];
  setNestedAt([1, index], scalar + 1n);
  // @ts-expect-error Packed setter rejects the wrong heterogeneous branch type.
  setNestedAt([1, index], 1);
  // @ts-expect-error Packed declarations reject paths below a typed scalar.
  setNestedAt([0, index, 0], 1);
  void [value, typedDirty];
}

import {
  connectInspectionBridge,
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  getCauseTokenForSignal,
  getCurrentCauseToken,
  inspectionBridgeProtocol,
  recordExternalEvent,
  recordQaMarker,
  runQaCheckpoint,
  runtimeInspector,
  serializeInspectionValue,
  withCauseToken,
  withExternalCause,
  withInspectionReason,
} from "behavon/inspector";
import type {
  CausalityGraph,
  CauseToken,
  ExecutionCause,
  ExportedInspectionSession,
  ExternalEventInput,
  ExternalOperationEvent,
  InspectionBridgeClient,
  InspectionBridgeSocket,
  InspectionBuildInfo,
  InspectionCollector,
  InspectionEvent,
  ModelInspection,
  ModelRelation,
  ModelSummary,
  QaCheckpoint,
  QaPhase,
  QaStep,
  RuleMismatchReason,
  RulesHookInspection,
  RuntimeInspector,
  SignalInvocationRecord,
} from "behavon/inspector";

export function verifyPackedInspectorSubpathContract(): void {
  const inspector: RuntimeInspector = runtimeInspector;
  const summaries: readonly ModelSummary[] = inspector.getModels();
  const single: ModelInspection | undefined = inspector.getModel(1);
  const relations: readonly ModelRelation[] = inspector.getRelations();
  const collector: InspectionCollector = createInspectionCollector({ autoConnect: false, maxEvents: 100 });
  const exported: ExportedInspectionSession = collector.exportSession();
  const buildInfo: InspectionBuildInfo | undefined = exported.build;
  const qaStep: QaStep = { scenarioId: "s1", inputVersion: "v1", runId: "r1", stepId: "st1", attempt: 1 };
  const qaPhase: QaPhase = "begin";
  const qaToken: CauseToken | undefined = recordQaMarker(qaStep, qaPhase);
  const qaCheckpoint: QaCheckpoint = { ...qaStep, timeoutMs: 1000 };
  const qaResultPromise: Promise<Exclude<QaPhase, "begin">> = runQaCheckpoint(qaCheckpoint, () => true);
  const offlineCollector: InspectionCollector = createOfflineInspectionCollector(exported);
  const queryResult: unknown = executeInspectionQuery(offlineCollector, "ping");
  const defaults = executeInspectionQuery(offlineCollector, "getViewDefaults");
  const watchModel: string | undefined = defaults.viewDefaults?.watch?.[0]?.model;
  void watchModel;
  const fakeSocket: InspectionBridgeSocket = {
    readyState: 1,
    send: () => undefined,
    close: () => undefined,
    addEventListener: () => undefined,
  };
  const bridge: InspectionBridgeClient = connectInspectionBridge({
    collector,
    viewDefaults: {
      watch: [{ model: () => 1, path: "output" }],
      watchSignal: { model: "Cart", signal: "checkout" },
    },
    createSocket: () => fakeSocket,
  });
  bridge.close();
  const protocolVersion: "behavon-devtools-bridge/v2" = inspectionBridgeProtocol;
  const backward: CausalityGraph = collector.traceBackward(1);
  const forward: CausalityGraph = collector.traceForward(1);
  const token: CauseToken | undefined = getCurrentCauseToken();
  const signalToken: CauseToken | undefined = getCauseTokenForSignal({});
  const withTokenResult: number = withCauseToken(token, () => 7);
  const externalInput: ExternalEventInput = {
    source: "behavon-query",
    externalId: "req-1",
    eventKind: "http-request",
    label: "GET /users/1",
    status: "started",
    upstreamOperationIds: [1, 2],
  };
  const recordedExternalToken: CauseToken | undefined = recordExternalEvent(externalInput);
  const reasoned: number = withInspectionReason("packed-check", () => 42);
  const correlated: string = withExternalCause(
    { source: "behavon-query", externalId: "q1", upstreamOperationIds: [1, 2] },
    () => "ok",
  );
  const serialized: unknown = serializeInspectionValue({ ok: true }, { maxDepth: 3 });
  const checkEvent = (event: InspectionEvent): readonly ExecutionCause[] =>
    event.type === "external-operation" ? (event satisfies ExternalOperationEvent).causes : event.causes;
  const ruleEventText = (event: InspectionEvent): string | undefined => {
    switch (event.type) {
      case "rule-facts-loaded":
        return event.facts.map((fact) => fact.kind === "fold" ? fact.rule : `${fact.fact}:${fact.itemCount}:${fact.evictedCount}`).join();
      case "rule-asked":
        return event.matched ? String(event.value) : event.reason satisfies RuleMismatchReason;
      case "rule-decided":
        return event.evaluated.map((entry) => entry.matched ? entry.rule : entry.reason).join() + event.consumed[0]?.itemCount;
      case "rule-bindings-changed":
        return event.bindings.input?.previous?.signal ?? event.resetFacts[0]?.fact;
      case "listener-delivered":
        return event.callbackName + event.args.length;
      case "listener-returned":
      case "listener-thrown":
        return event.callbackName + event.durationMs;
      default:
        return undefined;
    }
  };
  const deliveryNames = (record: SignalInvocationRecord): readonly string[] =>
    record.deliveries.map((delivery) => delivery.kind === "slot" ? delivery.slot : delivery.callbackName);
  const ruleValues = (single?.hooks ?? []).flatMap((hook) =>
    hook.kind === "rules"
      ? Object.values((hook satisfies RulesHookInspection).rules).flatMap((rule) => Object.values(rule.facts))
        .flatMap((fact): readonly unknown[] => fact.kind === "fold" ? [fact.state] : fact.items.map((item) => item.value))
      : []);
  const relationSources = relations.flatMap((relation): readonly [number, string, number][] =>
    relation.kind === "listener"
      ? [[relation.sourceModelId, relation.callbackName, relation.listenerModelId]]
      : relation.kind === "rule-input"
        ? [[relation.sourceModelId, relation.input, relation.ownerModelId]]
        : []);
  // @ts-expect-error runtimeInspector remains excluded from the main Behavon facade.
  Behavon.runtimeInspector;
  void [
    summaries,
    single,
    ruleValues,
    ruleEventText,
    deliveryNames,
    relationSources,
    relations,
    offlineCollector,
    queryResult,
    protocolVersion,
    backward,
    forward,
    token,
    signalToken,
    withTokenResult,
    recordedExternalToken,
    reasoned,
    correlated,
    serialized,
    checkEvent,
    buildInfo,
    qaToken,
    qaResultPromise,
  ];
}

import { behavonHooksPlugin, behavonPublicHookNames } from "behavon/eslint";
// @ts-expect-error Packed behavon/eslint declarations do not expose unknown symbols.
import { nonexistentEslintExport } from "behavon/eslint";
import type { ESLint } from "eslint";

export function verifyEslintSubpathContract(): void {
  const plugin: ESLint.Plugin = behavonHooksPlugin;
  const hooks: readonly string[] = behavonPublicHookNames;
  void [plugin, hooks, nonexistentEslintExport];
}

import { useArrayState as usePackedUnsafeArrayState } from "behavon";
import type {
  ArrayStateDirty as packedUnsafeHookDirty,
  ArrayStateSetter as packedUnsafeSetter,
  ArrayStateUnsafeDirty as packedArrayStateUnsafeDirty,
  ArrayStateUnsafeRefs as packedArrayStateUnsafeRefs,
  ArrayStateUnsafeUpdate as packedArrayStateUnsafeUpdate,
  WritableArrays as packedWritableArrays,
} from "behavon";

export function usePackedArrayStateUnsafeContract(rowIndex: number) {
  const [grid, setGridAt, gridDirty] = usePackedUnsafeArrayState<readonly (readonly number[])[]>(() => [[1, 2], [3, 4]]);
  const onGrid = Behavon.useCallback(() => {
    setGridAt.unsafe(({ array, dirty }) => {
      array[rowIndex][0] = 5;
      array[0].push(1);
      array.length = 1;
      dirty.mark(rowIndex, 0);
      dirty.unmark(rowIndex, 0);
      const marked: boolean = dirty.has(rowIndex);
      void marked;
      return { array, dirty };
    });
    setGridAt([1, 0], 3);
    // @ts-expect-error A function that returns nothing is rejected.
    setGridAt.unsafe(({ array }) => { array[0][0] = 1; });
    // @ts-expect-error An async function is rejected.
    setGridAt.unsafe(async ({ array, dirty }) => ({ array, dirty }));
    // @ts-expect-error The Hook's state is readonly and cannot be returned as the writable array.
    setGridAt.unsafe(({ dirty }) => ({ array: grid, dirty }));
    // @ts-expect-error The Hook's dirty has no mark or unmark.
    setGridAt.unsafe(({ array }) => ({ array, dirty: gridDirty }));
  }, [grid, gridDirty, rowIndex, setGridAt]);
  // @ts-expect-error The Hook's dirty cannot be written.
  const hookMark: unknown = gridDirty.mark;

  const [, setTupleAt] = usePackedUnsafeArrayState<readonly [number[], string[]]>(() => [[1], ["a"]]);
  const [, setColumnAt] = usePackedUnsafeArrayState(() => new Float32Array(4));
  const [, setTypedRowsAt] = usePackedUnsafeArrayState<readonly Float32Array[]>(() => [new Float32Array(2)]);
  const onOthers = Behavon.useCallback(() => {
    setTupleAt.unsafe(({ array, dirty }) => {
      array[0][0] = 1;
      array[1][0] = "a";
      // @ts-expect-error The element type of each tuple position is kept.
      array[1][0] = 2;
      return { array, dirty };
    });
    setColumnAt.unsafe(({ array, dirty }) => {
      array[3] = 1.5;
      array.fill(0, 1, 2);
      dirty.mark(3);
      return { array, dirty };
    });
    setTypedRowsAt.unsafe(({ array, dirty }) => {
      array[0][1] = 7;
      array[0].set([1, 2], 0);
      dirty.mark(0, 1);
      return { array, dirty };
    });
  }, [setColumnAt, setTupleAt, setTypedRowsAt]);

  const update: packedArrayStateUnsafeUpdate<number[][]> = (refs: packedArrayStateUnsafeRefs<number[][]>) => refs;
  const writable: packedWritableArrays<readonly (readonly number[])[]> = [[1]];
  const unsafeDirty: packedArrayStateUnsafeDirty | undefined = undefined;
  const hookDirty: packedUnsafeHookDirty = gridDirty;
  const plainSetter = (() => undefined) as (path: readonly number[], update: unknown) => void;
  // @ts-expect-error A hand-written function without the unsafe member is not an ArrayStateSetter.
  const widened: packedUnsafeSetter<number[]> = plainSetter;
  void [onGrid, onOthers, hookMark, update, writable, unsafeDirty, hookDirty, widened];
}

import { Heartbeat, Deadline, type Scheduler } from "behavon/time";
import {
  createTestDriver,
  createVirtualClock,
  drain,
  type StepResult,
  type TestDriver,
  type VirtualClock,
} from "behavon/testing";
declare const scheduler: Scheduler;
function timeConsumer() {
  const beat = Behavon.createModel(Heartbeat, { scheduler, intervalMs: 1000 });
  const deadline = Behavon.createModel(Deadline, { scheduler });
  beat.start();
  deadline.armAt(1);
  // @ts-expect-error Absolute times must be numeric.
  deadline.armAt("tomorrow");
  beat.dispose();
  deadline.dispose();
}

async function testingConsumer() {
  const clock: VirtualClock = createVirtualClock(0);
  const asScheduler: Scheduler = clock;
  const fired: number = await clock.advanceBy(100);
  const firedTo: number = await clock.advanceTo(200);
  clock.jumpTo(300);
  const next: number | undefined = clock.nextDue();
  const pending: number = clock.pending;
  const driver: TestDriver<number, string, PackagePort> = createTestDriver(PackagePortModel, 1);
  const output: string = driver.output;
  const alive: boolean = driver.alive;
  driver.setInput(2);
  driver.setInput((prev) => prev + 1);
  // @ts-expect-error setInput preserves the Model Input type.
  driver.setInput("wrong");
  const result: StepResult<string> = await driver.step(() => {
    driver.ref.changed(1);
  });
  const drained: void = await drain();
  driver.dispose();
  return { asScheduler, fired, firedTo, next, pending, output, alive, result, drained };
}
void testingConsumer;

// @ts-expect-error An asynchronous transition cannot participate in synchronous staging.
Behavon.Fact.fold({ initial: () => 0, on: { next: async () => 1 } });
// @ts-expect-error Verdicts must be synchronous.
Behavon.createRules({ signals: {}, rules: { invalid: { facts: {}, verdict: async () => 1 } } });
// @ts-expect-error The candidate must name a declared rule.
Behavon.createRules({ signals: {}, rules: {}, decisions: { pay: { rules: ["missing"], resolve: () => ({ consume: [], result: 0 }) } } });

import type { Dimension, Measure, AggregateOptions, AggregateResult } from "behavon";
function useDimensionContract() {
  type Row = { group: string; value: number };
  const tool = Behavon.useSelection<Row>();
  const publish = Behavon.useCallback((next: AggregateResult<string>) => {
    void next.groups.get("A");
    // @ts-expect-error Group results are readonly inside managed publication too.
    next.groups.set("A", 2);
  }, []);
  const run = Behavon.useCallback(() => {
    const group: Dimension<Row, string> = tool.dimension(row => row.group);
    const numeric: Dimension<Row, number> = tool.dimension(row => row.value);
    const measure: Measure<Row> = tool.measure(row => row.value);
    const options: AggregateOptions = { backend: "auto", precision: "f32", minRowsForWasm: 4096 };
    const rows = tool.select([{ group: "A", value: 10 }]);
    void tool.aggregate(rows, group, measure, { precision: "f32", minRowsForWebGPU: 2048, minRowsForWasm: 1024 });
    const result: Promise<AggregateResult<string>> = tool.aggregate(rows, group, measure, options);
    const derived = tool.derive([measure, measure], (a, b) => a + b);
    const window = tool.window(rows, group, derived, { time: measure, from: 0, to: 10 });
    const goal = tool.latestAggregate(publish);
    void goal.run(() => tool.aggregate(rows, group, derived));
    // @ts-expect-error Derived results must be numeric.
    tool.derive([measure], () => "wrong");
    // @ts-expect-error Dimensions are not numeric dependency references.
    tool.derive([numeric], a => a);
    // @ts-expect-error Window output is readonly.
    window[0].rank = 2;
    // @ts-expect-error Managed goals require aggregate result promises.
    void goal.run(async () => 1);
    const index = tool.index(row => row.group, group, measure);
    index.upsert({ group: "A", value: 10 });
    // @ts-expect-error A numeric dimension cannot be used as a measure.
    const wrongMeasure: Measure<Row> = numeric;
    // @ts-expect-error A measure cannot be used as a dimension.
    const wrongDimension: Dimension<Row, number> = measure;
    // @ts-expect-error aggregate requires a measure reference.
    tool.aggregate(rows, group, numeric);
    // @ts-expect-error aggregate requires a dimension reference.
    tool.aggregate(rows, measure, measure);
    // @ts-expect-error index requires a measure reference.
    tool.index(row => row.group, group, numeric);
    return { result, index, wrongMeasure, wrongDimension };
  }, [tool, publish]);
  return run;
}
void useDimensionContract;
