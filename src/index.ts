import { selectionPublication, selectionTool, type SelectionTool } from "./internal/selection.js";
export type { Selection, SelectionNode, SelectionTool, SelectionView } from "./internal/selection.js";
export type { Dimension, Measure, DimensionIndex, AggregateBackend, AggregateOptions, AggregateResult } from "./internal/dimension.js";
import { Fact, ruleInstance, requireOutsideRules, stageObservedSignal, stageSignal, validateRules, type Bindings, type Controller, type RuleBindingsChange, type RuleChecks, type RuleSpec } from "./internal/rules.js";
import {
  abortSnapshotOwner,
  acquireSnapshotFamily,
  assertSnapshotOwnerCommittable,
  commitSnapshotOwner,
  getFamilyNode,
  getLiveSnapshotNode,
  getSnapshotNodeBySubscribe,
  isLiveSnapshotNode,
  publishSnapshot,
  notifySnapshotNode,
  releaseSnapshotOwner,
  type SnapshotFamilyRecord,
  type SnapshotNodeRecord,
} from "./internal/snapshot-channels.js";
import {
  assertSnapshotIdentityDescriptor,
  createMarkerSnapshotIdentity,
  createSnapshotIdentity,
  createSnapshotTypeMarker,
  getSnapshotTokenMetadata,
  isSnapshotTypeMarker,
  requireSnapshotPayloadToken,
  requireSnapshotRootToken,
} from "./internal/snapshot-identities.js";
import {
  getInterfaceTarget,
  registerRetainedOperationForTests,
  notifyModelInstanceCreationForTests,
  registerInterfaceTarget,
} from "./internal/model-inspection.js";
import {
  applyArrayStateUpdates,
  createInitialArrayStateDirty,
  isArrayStateContainer,
  EMPTY_ARRAY_STATE_DIRTY,
  normalizeArrayStatePath,
  type ArrayStateContainer,
  type ArrayStateTypedArray,
  type ArrayStateDirtyPayload,
  type ArrayStateQueueEntry,
  type ArrayStateTouchedNode,
} from "./internal/array-state.js";
import {
  mutableObserver,
  type MutableStateSubject,
  type MutableTransactionRootStorage,
  type MutableTransactionScopeStorage,
} from "./internal/mutable-observer.js";
import {
  containsStateTypeMarker,
  createStateIdentity,
  createStateTypeMarker,
  createTransactionIdentity,
  getStateIdentityPath,
  isStateDescriptor,
  readTransactionIdentityRecord,
  requireStateIdentity,
  requireTransactionIdentity,
  writeTransactionIdentityRecord,
} from "./internal/state-identities.js";
import {
  allocateOperationId,
  attachContextCauses,
  clearDeferredRootCauses,
  collectExternalUpstreamOperationIds,
  consumeTransactionStagedValues,
  currentExternalCauseDescriptor,
  currentInspectionReason,
  currentOperationId,
  currentOrAllocatedOperationId,
  drainDeferredSubjectCauses,
  drainPendingCauses,
  drainRenderPhaseCauses,
  emitInspectionEvent,
  getDraftCommitOperation,
  getDraftEvalOperation,
  getEffectExecutionCount,
  getEndpointInvocationCount,
  getFutureRunKey,
  getFutureRunOriginOperation,
  getFutureTransitionOperation,
  getInstanceInspectionMeta,
  getMachineCellMeta,
  getMemoRecomputeCount,
  getModelRelationOwner,
  getResourceOperationOrigin,
  getRulesReader,
  getTransactionRootKey,
  getTransactionRootOperation,
  getTransactionScopeKey,
  hasInspectionSubscribers,
  inspectionNow,
  isDisposedAccessTrackingEnabled,
  isHookSiteTrackingEnabled,
  onInspectionModelCreated,
  onInspectionModelFinalizing,
  pushPendingCause,
  pushRenderPhaseCause,
  recordCommitCount,
  recordDeferredSubjectCause,
  recordEffectExecution,
  recordEndpointInvocation,
  recordEvaluationCount,
  recordMemoComputation,
  recordTransactionStagedValue,
  registerMachineCellMeta,
  registerModelRelationOwner,
  registerRuntimePullAdapter,
  registerSignalOriginOperation,
  setDraftCommitOperation,
  setDraftEvalOperation,
  setFutureRunOriginOperation,
  setFutureTransitionOperation,
  setResourceOperationOrigin,
  setTransactionRootOperation,
  withOperationFrame,
  type InstanceInspectionMeta,
  type RulesReader,
} from "./internal/runtime-inspection.js";
import type {
  ExecutionCause,
  HookInspection,
  LockedStateDescriptor,
  ModelHookSites,
  ModelInspection,
  ModelRelation,
  ModelSummary,
  OperationId,
  TransactionStateChange,
} from "./inspector.js";
import { reportUncaughtError } from "./internal/report-error.js";
import * as machineReflection from "./internal/machine/reflection.js";
import * as machineRules from "./internal/machine/rules.js";
import { assertMachineDefinition, createMachineRuntime, type MachineRuntime } from "./internal/machine/runtime.js";
import * as machineTerms from "./internal/machine/terms.js";
import { inspectMachineCandidates } from "./internal/machine/transition.js";

declare const snapshotTypeValue: unique symbol;
declare const snapshotIdValue: unique symbol;
declare const snapshotRootValue: unique symbol;
declare const stateTypeValue: unique symbol;
declare const stateIdValue: unique symbol;
declare const transactionIdValue: unique symbol;
declare const signalTypeArgs: unique symbol;
declare const slotTypeArgs: unique symbol;
declare const portSurface: unique symbol;
declare const modelPort: unique symbol;
declare const missingPortType: unique symbol;

interface SnapshotTypeMarker<Value> {
  readonly [snapshotTypeValue]: Value;
}

interface StateTypeMarker<Value> {
  readonly [stateTypeValue]: Value;
}

export interface StateId<Value> {
  readonly [stateIdValue]: Value;
}

export interface TransactionId {
  readonly [transactionIdValue]: true;
}

/** Reads and writes locked states only while the run or atomic body executes. */
export interface TransactionAccess {
  /** The value inside this transaction, with the changes made so far. */
  get<State>(id: StateId<State>): State;
  /** Applies at once; a function runs now with the current value. */
  set<State>(id: StateId<State>, next: StateUpdate<State>): void;
}

type TransactionBody = (access: TransactionAccess) => unknown;

type SynchronousTransactionBody<Body extends TransactionBody> =
  Extract<ReturnType<Body>, PromiseLike<unknown>> extends never ? Body : never;

export interface TransactionApi {
  start(id: TransactionId, lockTargets: readonly StateId<unknown>[]): void;
  run<Body extends TransactionBody>(
    id: TransactionId,
    body: Body & SynchronousTransactionBody<Body>,
  ): ReturnType<Body>;
  commit(id: TransactionId): void;
  rollback(id: TransactionId): void;
  /** Returns true when the body returns true and the scope completes, including when joined to an outer transaction. */
  atomic(states: readonly StateId<unknown>[], body: (access: TransactionAccess) => boolean): boolean;
}

export interface SnapshotId<Value> {
  readonly [snapshotIdValue]: Value;
}

export interface SnapshotRootId<Value> extends SnapshotId<Value> {
  readonly [snapshotRootValue]: true;
}

type SnapshotValue<Id extends SnapshotId<unknown>> =
  Id extends SnapshotId<infer Value> ? Value : never;

type SnapshotDescriptorNode = SnapshotTypeMarker<unknown> | SnapshotDescriptorObject;

type SnapshotDescriptorObject = {
  readonly [key: string]: SnapshotDescriptorNode;
};

type StateDescriptorNode = StateTypeMarker<unknown> | StateDescriptorObject;

type StateDescriptorObject = {
  readonly [key: string]: StateDescriptorNode;
} & { readonly $?: never };

type StateIdentity<Descriptor> =
  Descriptor extends StateTypeMarker<infer Value>
    ? StateId<Value>
    : Descriptor extends Readonly<Record<string, unknown>>
      ? { readonly [Key in keyof Descriptor]: StateIdentity<Descriptor[Key]> }
      : never;

type RootSnapshotDescriptor = SnapshotTypeMarker<unknown>
  | (SnapshotDescriptorObject & { readonly $: SnapshotTypeMarker<unknown> });

type SnapshotIdentity<Descriptor> =
  Descriptor extends SnapshotTypeMarker<infer Value>
    ? SnapshotId<Value>
    : Descriptor extends Readonly<Record<string, unknown>>
      ? SnapshotObjectIdentity<Descriptor>
      : never;

type SnapshotRootIdentity<Descriptor> =
  Descriptor extends SnapshotTypeMarker<infer Value>
    ? SnapshotRootId<Value>
    : Descriptor extends Readonly<Record<string, unknown>> & {
        readonly $: SnapshotTypeMarker<infer Value>;
      }
      ? SnapshotRootId<Value> & {
          readonly [Key in Exclude<keyof Descriptor, "$">]: SnapshotIdentity<Descriptor[Key]>;
        }
      : never;

type SnapshotObjectIdentity<Descriptor extends Readonly<Record<string, unknown>>> =
  (Descriptor extends { readonly $: SnapshotTypeMarker<infer Value> } ? SnapshotId<Value> : unknown)
  & {
    readonly [Key in Exclude<keyof Descriptor, "$">]: SnapshotIdentity<Descriptor[Key]>;
  };

type SnapshotChildValue<Value> = Value extends SnapshotId<unknown>
  ? Value | SnapshotDescendantValue<Value>
  : Value extends object
    ? SnapshotObjectChildValue<Value>
    : never;

type SnapshotObjectChildValue<Value extends object> = {
  [Key in keyof Value]: SnapshotChildValue<Value[Key]>;
}[keyof Value];

type SnapshotDescendantValue<Value extends SnapshotId<unknown>> = {
  [Key in Exclude<keyof Value, typeof snapshotIdValue>]: SnapshotChildValue<Value[Key]>;
}[Exclude<keyof Value, typeof snapshotIdValue>];

type SnapshotChildId<Root extends SnapshotRootId<unknown>> =
  Extract<SnapshotDescendantValue<Root>, SnapshotId<unknown>>;

export function SnapshotType<Value>(): SnapshotTypeMarker<Value> {
  return createSnapshotTypeMarker() as SnapshotTypeMarker<Value>;
}

export function StateType<Value>(): StateTypeMarker<Value> {
  return createStateTypeMarker() as StateTypeMarker<Value>;
}

export function createId(): TransactionId;
export function createId<const Descriptor extends RootSnapshotDescriptor | StateDescriptorObject>(
  descriptor: Descriptor,
): Descriptor extends StateDescriptorObject
  ? StateIdentity<Descriptor>
  : SnapshotRootIdentity<Descriptor>;
export function createId(descriptor?: RootSnapshotDescriptor | StateDescriptorObject): unknown {
  if (arguments.length === 0) return createTransactionIdentity() as TransactionId;
  if (isStateDescriptor(descriptor) || containsStateTypeMarker(descriptor)) return createStateIdentity(descriptor);
  return createSnapshotIdentity(descriptor);
}

type DependencyList = readonly unknown[];
type EffectDependencies = DependencyList | undefined;
export type StateUpdate<State> = State | ((previous: State) => State);
export type StateSetter<State> = (update: StateUpdate<State>) => void;
export type ReadonlyArrays<Value, Depth extends readonly unknown[] = []> =
  0 extends (1 & Value)
    ? Value
    : Depth["length"] extends 6
      ? Value
      : Value extends readonly unknown[]
        ? { readonly [Key in keyof Value]: ReadonlyArrays<Value[Key], readonly [...Depth, unknown]> }
        : Value extends ArrayStateTypedArray
          ? Readonly<Omit<Value, "copyWithin" | "fill" | "reverse" | "set" | "sort">>
          : Value;
export type ArrayIndexOf<Container> =
  0 extends (1 & Container)
    ? number
    : [Extract<Container, ArrayStateContainer>] extends [never]
      ? never
      : number;
export type ArrayElementAt<Container, Index extends number> =
  0 extends (1 & Container)
    ? any
    : Container extends readonly unknown[]
      ? number extends Container["length"]
        ? number extends Index
          ? Container[number]
          : `${Index}` extends keyof Container
            ? Container[Index & keyof Container]
            : Container[number]
        : number extends Index
          ? Container[number]
          : `${Index}` extends keyof Container
            ? Container[Index & keyof Container]
            : never
      : Container extends ArrayStateTypedArray
        ? Container[number]
        : never;
export type ArrayStateUpdate<Value> =
  [Value] extends [never]
    ? never
    : ReadonlyArrays<Value> | ((previous: ReadonlyArrays<Value>) => ReadonlyArrays<Value>);
/** A direct value replaces the selected path. Use a function to build on queued changes. */
export interface ArrayStateSetter<State extends ArrayStateContainer> {
  /** Replaces the entire array. Use `setAt([], prev => ...)` to preserve earlier edits. */
  (path: readonly [], update: ArrayStateUpdate<State>): void;
  /** Updates in call order. Use `prev => prev + 1` to accumulate increments on the pending value. */
  <const I0 extends ArrayIndexOf<State>>(
    path: readonly [I0],
    update: ArrayStateUpdate<ArrayElementAt<State, I0>>,
  ): void;
  /** Updates in call order. Use `prev => prev + 1` to accumulate increments on the pending value. */
  <
    const I0 extends ArrayIndexOf<State>,
    const I1 extends ArrayIndexOf<ArrayElementAt<State, I0>>,
  >(
    path: readonly [I0, I1],
    update: ArrayStateUpdate<ArrayElementAt<ArrayElementAt<State, I0>, I1>>,
  ): void;
  /** Updates in call order. Use `prev => prev + 1` to accumulate increments on the pending value. */
  <
    const I0 extends ArrayIndexOf<State>,
    const I1 extends ArrayIndexOf<ArrayElementAt<State, I0>>,
    const I2 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<State, I0>, I1>>,
  >(
    path: readonly [I0, I1, I2],
    update: ArrayStateUpdate<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>>,
  ): void;
  /** Updates in call order. Use `prev => prev + 1` to accumulate increments on the pending value. */
  <
    const I0 extends ArrayIndexOf<State>,
    const I1 extends ArrayIndexOf<ArrayElementAt<State, I0>>,
    const I2 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<State, I0>, I1>>,
    const I3 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>>,
  >(
    path: readonly [I0, I1, I2, I3],
    update: ArrayStateUpdate<
      ArrayElementAt<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>, I3>
    >,
  ): void;
  /** Updates in call order. Use `prev => prev + 1` to accumulate increments on the pending value. */
  <
    const I0 extends ArrayIndexOf<State>,
    const I1 extends ArrayIndexOf<ArrayElementAt<State, I0>>,
    const I2 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<State, I0>, I1>>,
    const I3 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>>,
    const I4 extends ArrayIndexOf<
      ArrayElementAt<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>, I3>
    >,
  >(
    path: readonly [I0, I1, I2, I3, I4],
    update: ArrayStateUpdate<
      ArrayElementAt<
        ArrayElementAt<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>, I3>,
        I4
      >
    >,
  ): void;
  /** Updates in call order. Use `prev => prev + 1` to accumulate increments on the pending value. */
  <
    const I0 extends ArrayIndexOf<State>,
    const I1 extends ArrayIndexOf<ArrayElementAt<State, I0>>,
    const I2 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<State, I0>, I1>>,
    const I3 extends ArrayIndexOf<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>>,
    const I4 extends ArrayIndexOf<
      ArrayElementAt<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>, I3>
    >,
    const I5 extends ArrayIndexOf<
      ArrayElementAt<
        ArrayElementAt<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>, I3>,
        I4
      >
    >,
  >(
    path: readonly [I0, I1, I2, I3, I4, I5],
    update: ArrayStateUpdate<
      ArrayElementAt<
        ArrayElementAt<
          ArrayElementAt<ArrayElementAt<ArrayElementAt<ArrayElementAt<State, I0>, I1>, I2>, I3>,
          I4
        >,
        I5
      >
    >,
  ): void;
  /** A direct value replaces this path. An updater receives the pending value at this path. */
  (
    path: readonly [number, number, number, number, number, number, number, ...number[]],
    update: unknown,
  ): void;
  unsafe(update: ArrayStateUnsafeUpdate<State>): void;
}
export interface ArrayStateDirty {
  readonly isInitial: boolean;
  readonly isEmpty: boolean;
  has(...path: readonly number[]): boolean;
  indices(...prefix: readonly number[]): readonly number[];
  lengthChanged(...prefix: readonly number[]): boolean;
}
export type WritableArrays<Value, Depth extends readonly unknown[] = []> =
  0 extends (1 & Value)
    ? Value
    : Depth["length"] extends 6
      ? Value
      : Value extends ArrayStateTypedArray
        ? Value
        : Value extends readonly unknown[]
          ? { -readonly [Key in keyof Value]: WritableArrays<Value[Key], readonly [...Depth, unknown]> }
          : Value;
export interface ArrayStateUnsafeDirty extends ArrayStateDirty {
  mark(...path: readonly number[]): void;
  unmark(...path: readonly number[]): void;
}
export interface ArrayStateUnsafeRefs<State extends ArrayStateContainer> {
  array: WritableArrays<State>;
  dirty: ArrayStateUnsafeDirty;
}
export type ArrayStateUnsafeUpdate<State extends ArrayStateContainer> =
  (refs: ArrayStateUnsafeRefs<State>) => ArrayStateUnsafeRefs<State>;
export type ArrayStateHandle<State extends ArrayStateContainer> = readonly [
  state: ReadonlyArrays<State>,
  setAt: ArrayStateSetter<State>,
  dirty: ArrayStateDirty,
];
type ReducerActionArgs = [] | [unknown];
export type Reducer<State, ActionArgs extends ReducerActionArgs> = (
  state: State,
  ...action: ActionArgs
) => State;
export type ReducerDispatch<ActionArgs extends ReducerActionArgs> = (...action: ActionArgs) => void;
export interface MutableHandle<State> {
  get(): State;
  set(update: StateUpdate<State>): void;
}
type UnionToIntersection<Value> = (
  Value extends unknown ? (value: Value) => void : never
) extends (value: infer Intersection) => void ? Intersection : never;

type SnapshotChildPublisher<Root extends SnapshotRootId<unknown>> = UnionToIntersection<
  SnapshotChildId<Root> extends infer Target
    ? Target extends SnapshotId<unknown>
      ? (
          target: Target & SnapshotChildId<Root>,
          update: StateUpdate<SnapshotValue<Target> | undefined>
        ) => void
      : never
    : never
>;

type SnapshotPublisher<Root extends SnapshotRootId<unknown>> =
  SnapshotChildPublisher<Root>
  & ((update: StateUpdate<SnapshotValue<Root> | undefined>) => void);
type AnyUpdateQueue = StateUpdate<any>[];
type Endpoint<Args extends readonly unknown[]> = (...args: Args) => undefined;

declare const endpointRole: unique symbol;
declare const endpointArgs: unique symbol;
declare const modelInput: unique symbol;
declare const modelOutput: unique symbol;
declare const modelInstanceIdentity: unique symbol;
declare const modelRefPort: unique symbol;
declare const connectionIdentity: unique symbol;
declare const interfaceTargetIdentity: unique symbol;

export type Signal<Args extends readonly unknown[] = readonly []> = Endpoint<Args> & {
  readonly [endpointRole]: { readonly signal: true };
};

export type Slot<Args extends readonly unknown[] = readonly []> = {
  (...args: Args): undefined;
  readonly [endpointRole]: { readonly slot: true };
  readonly [endpointArgs]: Args;
};

interface SignalTypeMarker<Args extends readonly unknown[]> {
  readonly [signalTypeArgs]: Args;
}

interface SlotTypeMarker<Args extends readonly unknown[]> {
  readonly [slotTypeArgs]: Args;
}

type SnapshotPublicKeys<Identity> = Extract<keyof Identity, string>;
type SnapshotInternalKeys = typeof snapshotIdValue | typeof snapshotRootValue;
type SnapshotReservedPublicKey = "$" | "__proto__";
type HasCallOrConstructSignature<Value> =
  Value extends (...args: any[]) => any ? true
  : Value extends abstract new (...args: any[]) => any ? true
  : false;

type SnapshotDescriptorForIdentity<Identity, Root extends boolean = true> =
  Root extends false
    ? Identity extends SnapshotRootId<unknown> ? never : SnapshotDescriptorNodeForIdentity<Identity>
    : SnapshotDescriptorNodeForIdentity<Identity>;

type SnapshotDescriptorNodeForIdentity<Identity> =
  HasCallOrConstructSignature<Identity> extends true ? never
  : true extends IsUnion<Identity> ? never
  : Identity extends SnapshotId<infer Value>
    ? Extract<SnapshotPublicKeys<Identity>, SnapshotReservedPublicKey> extends never
      ? Exclude<keyof Identity, string | SnapshotInternalKeys> extends never
        ? string extends SnapshotPublicKeys<Identity> ? never
        : SnapshotPublicKeys<Identity> extends never
          ? SnapshotTypeMarker<Value>
          : { readonly $: SnapshotTypeMarker<Value> } & {
              readonly [Name in SnapshotPublicKeys<Identity>]-?:
                {} extends Pick<Identity, Name>
                  ? never
                  : SnapshotDescriptorForIdentity<Identity[Name], false>;
            }
        : never
      : never
    : Identity extends object
      ? Extract<SnapshotPublicKeys<Identity>, SnapshotReservedPublicKey> extends never
        ? Exclude<keyof Identity, string> extends never
          ? string extends SnapshotPublicKeys<Identity> ? never
          : { readonly [Name in keyof Identity]-?:
              {} extends Pick<Identity, Name>
                ? never
                : SnapshotDescriptorForIdentity<Identity[Name], false>
            }
          : never
        : never
      : never;

type IsBothEndpointRoles<Member> =
  Member extends Signal<readonly unknown[]>
    ? Member extends Slot<readonly unknown[]> ? true : false
    : false;

type IsExactType<Actual, Canonical> =
  [Actual] extends [Canonical]
    ? [Canonical] extends [Actual] ? true : false
    : false;

type PortMemberDescriptorFor<Member> =
  IsAny<Member> extends true ? never
    : true extends IsUnion<Member> ? never
    : IsBothEndpointRoles<Member> extends true ? never
    : Member extends Signal<infer Args>
      ? IsExactType<Member, Signal<Args>> extends true ? SignalTypeMarker<Args> : never
    : Member extends Slot<infer Args>
      ? IsExactType<Member, Slot<Args>> extends true ? SlotTypeMarker<Args> : never
    : Member extends SnapshotRootId<unknown> ? SnapshotDescriptorForIdentity<Member>
    : never;

type PortDeclarationFor<Port extends object> =
  true extends IsUnion<Port> ? never
    : HasCallOrConstructSignature<Port> extends true ? never
    : string extends keyof Port ? never
    : Exclude<keyof Port, string> extends never
      ? keyof Port extends never
        ? never
        : {
          -readonly [Name in keyof Port]-?:
            Name extends ReservedEndpointName ? never
              : {} extends Pick<Port, Name> ? never
              : PortMemberDescriptorFor<Port[Name]>;
        }
      : never;

interface MissingPortType {
  readonly [missingPortType]: true;
}

export interface PortDescriptor<Surface extends object> {
  readonly [portSurface]: Surface;
}

export type Model<
  Input = any,
  Output = any,
  Port extends object = object,
> = ((input: Input) => Output) & {
  readonly [modelPort]?: Port;
};

type SlotEndpoint<Args extends readonly unknown[]> = {
  readonly [endpointRole]: { readonly slot: true };
  readonly [endpointArgs]: Args;
};

type ReservedEndpointName = "" | "__proto__" | "dispose" | "then" | "toJSON" | "constructor";

type IsAny<Value> = 0 extends (1 & Value) ? true : false;
type IsNever<Value> = [Value] extends [never] ? true : false;
type IsUnion<Value, Whole = Value> =
  Value extends unknown ? ([Whole] extends [Value] ? false : true) : never;
type IsOptionalKey<Schema extends object, Name extends keyof Schema> =
  {} extends Pick<Schema, Name> ? true : false;
type HasFunctionMember<Value> =
  Extract<Value, (...args: any[]) => any> extends never ? false : true;
interface InterfaceTarget {
  readonly [interfaceTargetIdentity]: true;
}

type ModelRefBase = InterfaceTarget & {
  readonly [modelInstanceIdentity]?: unknown;
  dispose(): void;
};

type DependencyFacade<Schema extends object> = {
  readonly [Name in keyof Schema as Name extends symbol ? never
    : Name extends ReservedEndpointName ? never
    : IsAny<Schema[Name]> extends true ? never
    : IsNever<Schema[Name]> extends true ? never
    : IsOptionalKey<Schema, Name> extends true ? never
    : [Schema[Name]] extends [{ readonly [endpointRole]: { readonly signal: true } }] ? Name
    : [Schema[Name]] extends [Slot<infer _Args>] ? Name
    : HasFunctionMember<Schema[Name]> extends true ? never
    : Name]:
    [Schema[Name]] extends [{ readonly [endpointRole]: { readonly signal: true } }] ? Schema[Name]
      : [Schema[Name]] extends [Slot<infer Args>] ? SlotEndpoint<Args>
      : Readonly<Schema>[Name];
};

export type DependencyProxy<Schema extends object = object> = InterfaceTarget & DependencyFacade<Schema>;

// A ref typed as any (or with an index signature) gives a proxy whose members are any.
type DependencyProxyForRef<Ref> =
  IsAny<Ref> extends true ? DependencyProxy & Readonly<Record<string, any>>
    : string extends keyof Ref ? DependencyProxy & Readonly<Record<string, any>>
    : Ref extends ModelRefBase ? DependencyProxy<DependencySchemaForRef<Ref>>
    : never;

/** The runtime ref proxy before it is narrowed to a Port. Internal only. */
type AnyModelRef = ModelRefBase & Readonly<Record<string, any>>;

/**
 * Slots cannot be invoked on a ref, so they are left out. The whole Port rides along in a hidden
 * member so that `usePort` can still hand the Slots out for `useConnect`.
 */
export type TypedModelRef<Port extends object> = ModelRefBase & (IsAny<Port> extends true ? Readonly<Port> : {
  readonly [Name in keyof Port as IsSlotOnly<Port[Name]> extends true ? never : Name]: Port[Name];
}) & {
  readonly [modelRefPort]?: Port;
};

type IsSlotOnly<Value> =
  IsAny<Value> extends true ? false
    : IsNever<Value> extends true ? false
    : [Value] extends [{ readonly [endpointRole]: { readonly signal: true } }] ? false
    : [Value] extends [Slot<infer _Args>] ? true
    : false;

type ModelRefForPort<Port extends object> = TypedModelRef<Port>;

type DependencySchemaForRef<Ref extends ModelRefBase> =
  typeof modelRefPort extends keyof Ref ? NonNullable<Ref[typeof modelRefPort]>
    : Omit<Ref, keyof ModelRefBase>;

export type ModelInstance<
  Input = any,
  Output = any,
  Port extends object = object,
> = ModelRefForPort<Port> & {
  readonly [modelInstanceIdentity]: readonly [input: Input, output: Output];
  readonly [modelInput]?: Input;
  readonly [modelOutput]?: Output;
};

export type ModelHandle<Input = any, Output = any> = readonly [
  output: Output,
  setInput: StateSetter<Input>,
];

export type Connection = { readonly [connectionIdentity]: true };

export interface ConnectionMeta {
  readonly source: TypedModelRef<object>;
  readonly signal: string;
  readonly destination: TypedModelRef<object>;
  readonly slot: string;
  readonly connection: Connection;
}

export interface EndpointInterfaceDescriptor {
  readonly name: string;
  readonly signalRegistrations: number;
  readonly slotRegistrations: number;
}

export interface BehavonInterfaceDescriptor {
  readonly endpoints: readonly EndpointInterfaceDescriptor[];
}

type UnknownCallback = (...args: unknown[]) => unknown;
type UnknownModel = (input: unknown) => unknown;
type Lifecycle = "constructing" | "active" | "disposing" | "disposed";

type RuntimePortMember =
  | Readonly<{ kind: "signal" }>
  | Readonly<{ kind: "slot" }>
  // marker: the descriptor is a bare SnapshotType() marker, so an export that omits its identity can skip createId.
  | Readonly<{ kind: "snapshot"; descriptor: RootSnapshotDescriptor; marker: boolean }>;

interface RuntimePortDescriptor {
  readonly members: ReadonlyMap<string, RuntimePortMember>;
  // Signal and Slot members: each needs an endpoint record.
  readonly endpointMemberCount: number;
  // Snapshot and Signal members: each needs a public export.
  readonly exportMemberCount: number;
}

// A derived class initializes its private fields on the object returned by super().
// Return the managed Proxy itself so neither the target nor an outer Proxy is branded.
// Reading the brand runs no Proxy trap, and the record lives and dies with its callable.
class CallbackTarget {
  constructor(callable: UnknownCallback) {
    return callable;
  }
}

class CallbackStamp extends CallbackTarget {
  readonly #version: CallbackVersion;

  constructor(callable: UnknownCallback, version: CallbackVersion) {
    super(callable);
    this.#version = version;
  }

  static get(callback: UnknownCallback): CallbackVersion | undefined {
    return typeof callback === "function" && #version in callback ? callback.#version : undefined;
  }
}

const endpointHandleRecords = new WeakMap<Function, EndpointHandle>();
// Same technique as CallbackStamp: the private field is installed on the meta object itself,
// so marking and checking runtime meta avoids a WeakSet insertion on every delivery.
class ConnectionMetaTarget {
  constructor(meta: object) {
    return meta;
  }
}

class ConnectionMetaBrand extends ConnectionMetaTarget {
  readonly #brand = true;

  static has(value: object): boolean {
    return #brand in value;
  }
}

const connectionMetaRecords = {
  add(meta: object): void {
    new ConnectionMetaBrand(meta);
  },
  has(value: object): boolean {
    return ConnectionMetaBrand.has(value);
  },
};
const portMemberMarkers = new WeakMap<object, "signal" | "slot">();
const portDescriptors = new WeakMap<object, RuntimePortDescriptor>();
const reservedEndpointNames: ReadonlySet<string> = new Set(
  ["", "__proto__", "dispose", "then", "toJSON", "constructor"] satisfies ReservedEndpointName[],
);
const inspectionSymbol = Symbol.for("nodejs.util.inspect.custom");

function createPortMemberMarker(kind: "signal" | "slot"): object {
  const marker = Object.freeze({});
  portMemberMarkers.set(marker, kind);
  return marker;
}

export function SignalType<Args extends readonly unknown[]>(): SignalTypeMarker<Args> {
  return createPortMemberMarker("signal") as SignalTypeMarker<Args>;
}

export function SlotType<Args extends readonly unknown[]>(): SlotTypeMarker<Args> {
  return createPortMemberMarker("slot") as SlotTypeMarker<Args>;
}

export function createPort<Port extends object = MissingPortType>(
  declaration: [Port] extends [MissingPortType] ? never : PortDeclarationFor<Port>,
): PortDescriptor<Port> {
  if (currentContext !== undefined) {
    throw new Error(
      `Behavon.createPort cannot declare a Port while evaluating Model#${currentContext.instance.id}`,
    );
  }
  if (declaration === null || typeof declaration !== "object" || Array.isArray(declaration)) {
    throw new Error("Behavon.createPort requires a non-null plain object declaration");
  }
  const prototype = Object.getPrototypeOf(declaration);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("Behavon.createPort requires an ordinary object or null-prototype object");
  }
  if (Object.getOwnPropertySymbols(declaration).length > 0) {
    throw new Error("Behavon.createPort does not allow symbol member names");
  }
  const members = new Map<string, RuntimePortMember>();
  for (const name of Object.getOwnPropertyNames(declaration)) {
    const property = Object.getOwnPropertyDescriptor(declaration, name) as PropertyDescriptor;
    if (!property.enumerable || !("value" in property)) {
      throw new Error(`Behavon.createPort member '${name}' must be an enumerable data property`);
    }
    if (reservedEndpointNames.has(name)) {
      throw new Error(`Behavon.createPort member name is reserved: ${name}`);
    }
    const markerKind = typeof property.value === "object" && property.value !== null
      ? portMemberMarkers.get(property.value)
      : undefined;
    if (markerKind !== undefined) {
      members.set(name, Object.freeze({ kind: markerKind }));
      continue;
    }
    assertSnapshotIdentityDescriptor(property.value, `createPort member '${name}'`);
    members.set(name, Object.freeze({
      kind: "snapshot" as const,
      descriptor: property.value as RootSnapshotDescriptor,
      marker: isSnapshotTypeMarker(property.value),
    }));
  }
  const publicDescriptor = Object.freeze({}) as PortDescriptor<Port>;
  let endpointMemberCount = 0;
  let exportMemberCount = 0;
  for (const member of members.values()) {
    if (member.kind !== "snapshot") endpointMemberCount += 1;
    if (member.kind !== "slot") exportMemberCount += 1;
  }
  portDescriptors.set(publicDescriptor, Object.freeze({
    members,
    endpointMemberCount,
    exportMemberCount,
  }));
  return publicDescriptor;
}

declare const machineTypeIdentity: unique symbol;

export type AtomTerm = string | number | boolean | symbol | bigint | null | undefined;
export interface VarTerm { readonly var: string }
export interface CompoundTerm { readonly op: string; readonly args: readonly Term[] }
export interface BagTerm { readonly op: "__bag__"; readonly items: readonly Term[] }
export interface NativeConditionTerm { readonly native: MachineCondition }
export type Term = AtomTerm | VarTerm | CompoundTerm | BagTerm | NativeConditionTerm;
export type QuoteTerm = CompoundTerm & { readonly op: "__quote__" };
export type RuleTerm = CompoundTerm & { readonly op: "rule" };
export type MachineBindings = ReadonlyMap<string, Term>;
export type MachineModules = Readonly<Record<string, MachineRef>>;
export type MachineCondition = (bindings: MachineBindings, modules: MachineModules) => boolean;
export type MachineNotify = "every-step" | "on-commit" | "manual";

export interface MatchCandidate {
  readonly ruleLabel: string;
  readonly path: readonly number[];
  readonly bindings: MachineBindings;
  readonly consumed?: readonly number[];
  readonly rest?: readonly Term[];
}

export type MachineStrategy = (candidates: readonly MatchCandidate[]) => number;

export type StepResult =
  | { readonly status: "applied"; readonly term: Term; readonly ruleLabel: string }
  | { readonly status: "stuck"; readonly term: Term };

export interface RewriteResult {
  readonly status: "stuck" | "limit";
  readonly term: Term;
  readonly steps: number;
}

export interface MachineMeta {
  readonly term: Term;
  readonly rules: readonly RuleTerm[];
  readonly modules: MachineModules;
}

export type MachineRef = readonly [get: () => MachineMeta, commands: MachineController];

export type MachineTraceEntry =
  | Readonly<{
      kind: "transition";
      ruleLabel: string;
      path: readonly number[];
      bindings: MachineBindings;
      before: Term;
      after: Term;
      consumed?: readonly number[];
      rest?: readonly Term[];
    }>
  | Readonly<{ kind: "rule-added" | "rule-removed" | "rule-replaced"; label: string }>
  | Readonly<{ kind: "term-replaced"; before: Term; after: Term }>
  | Readonly<{ kind: "meta"; operation: string; module: string; result: Term }>
  | Readonly<{
      kind: "command-end";
      command: "step" | "apply" | "rewrite";
      reason: "applied" | "stuck" | "limit" | "error";
      steps: number;
      error?: unknown;
    }>
  | Readonly<{ kind: "publish" }>;

export interface MachineTrace extends OccurrenceSource<MachineTraceEntry> {
  read(): readonly MachineTraceEntry[];
}

export interface MachineController {
  get(): MachineMeta;
  step(strategy?: MachineStrategy): StepResult;
  apply(label: string, strategy?: MachineStrategy): StepResult;
  rewrite(maxSteps: number, strategy?: MachineStrategy): RewriteResult;
  addRule(rule: RuleTerm): void;
  delRule(label: string): boolean;
  replaceRule(label: string, rule: RuleTerm): boolean;
  replaceTerm(term: Term): void;
  publish(): void;
  readonly trace: MachineTrace;
}

export interface MachineDefinition<Input> {
  readonly name?: string;
  readonly initial: Term | ((input: Input) => Term);
  readonly rules: readonly RuleTerm[];
  readonly strategy?: MachineStrategy;
}

export interface MachineOptions {
  readonly modules?: MachineModules;
  readonly notify?: MachineNotify;
  readonly trace?: boolean | { readonly limit: number };
}

export interface MachineType<Input> {
  readonly [machineTypeIdentity]: (input: Input) => void;
}

export const term: (op: string, ...args: Term[]) => CompoundTerm = machineTerms.term;
export const v: (name: string) => VarTerm = machineTerms.v;
export const bag: (...items: Term[]) => BagTerm = machineTerms.bag;
export const q: (quoted: Term) => QuoteTerm = machineTerms.q;
export const unquote: (quoted: Term) => Term = machineTerms.unquote;
export const rl: (label: string, lhs: Term, rhs: Term) => RuleTerm = machineRules.rl;
export const crl: (label: string, lhs: Term, rhs: Term, condition: MachineCondition) => RuleTerm = machineRules.crl;
export const up: (value: Term) => Term = machineReflection.up;
export const down: (meta: Term) => Term = machineReflection.down;
export const metaStep: (module: string) => CompoundTerm = machineReflection.metaStep;
export const metaApply: (module: string, label: Term) => CompoundTerm = machineReflection.metaApply;
export const metaAddRule: (module: string, rule: Term) => CompoundTerm = machineReflection.metaAddRule;
export const metaDelRule: (module: string, label: Term) => CompoundTerm = machineReflection.metaDelRule;
export const metaReplaceRule: (module: string, label: Term, rule: Term) => CompoundTerm = machineReflection.metaReplaceRule;
export const metaReplaceTerm: (module: string, next: Term) => CompoundTerm = machineReflection.metaReplaceTerm;
export const metaSeq: (...operations: Term[]) => CompoundTerm = machineReflection.metaSeq;

const machineDefinitions = new WeakMap<object, MachineDefinition<any>>();

export function createMachine<Input = undefined>(definition: MachineDefinition<Input>): MachineType<Input> {
  if (currentContext !== undefined) {
    throw new Error("Behavon.createMachine must be called at module scope, outside Model evaluation");
  }
  assertMachineDefinition(definition);
  const type = Object.freeze({}) as MachineType<Input>;
  machineDefinitions.set(type, Object.freeze({ ...definition, rules: Object.freeze(definition.rules.slice()) }));
  return type;
}

const resourceDefinitions = new WeakMap<object, ResourceDefinition<any, any, any, any>>();
const resourceReservedMembers = new Set([
  "open", "close", "abort",
  "openRequested", "openStarted", "opened", "openFailed",
  "closeRequested", "closeStarted", "closed", "closeFailed",
  "abortRequested", "aborted", "lost",
  "__proto__", "prototype", "constructor",
]);

export function createResource<
  Input,
  Resource,
  Reason = unknown,
  Actions extends ResourceActions<Resource> = {},
>(definition: ResourceDefinition<Input, Resource, Reason, Actions>): ResourceType<Input, Resource, Reason, Actions> {
  if (currentContext !== undefined) {
    throw new Error("Behavon.createResource must be called at module scope, outside Model evaluation");
  }
  if (typeof definition.open !== "function" || typeof definition.close !== "function" || typeof definition.abort !== "function") {
    throw new Error("Behavon.createResource requires open, close, and abort functions");
  }
  for (const name of Object.keys(definition.actions ?? {})) {
    if (resourceReservedMembers.has(name)) {
      throw new Error(`Behavon.createResource action '${name}' conflicts with the core controller surface`);
    }
    if (typeof definition.actions?.[name] !== "function") {
      throw new Error(`Behavon.createResource action '${name}' must be a function`);
    }
  }
  const type = Object.freeze({}) as ResourceType<Input, Resource, Reason, Actions>;
  resourceDefinitions.set(type, Object.freeze({ ...definition, actions: Object.freeze({ ...(definition.actions ?? {}) }) }));
  return type;
}

let nextModelId = 1;
let nextConnectionId = 1;
let nextConnectionOrder = 1;
const renderPhaseEvaluationLimit = 25;
const evaluationOperationWarnings = new WeakMap<RuntimeModelInstance, Set<string>>();
const directSlotCallWarnings = new WeakMap<RuntimeModelInstance, Set<string>>();
const unregisteredConnectionEndpointWarnings = new WeakMap<RuntimeModelInstance, Set<string>>();

interface BaseCell {
  readonly kind: string;
  readonly owner: RuntimeModelInstance;
}

interface StateCell extends BaseCell, MutableStateSubject {
  readonly kind: "state";
  readonly label: object | undefined;
  value: unknown;
  readonly queue: StateUpdate<unknown>[];
  readonly setter: StateSetter<unknown>;
  readonly operationTarget: StateOperationTarget;
  draft: StateDraft | undefined;
}

declare const resourceTypeIdentity: unique symbol;
declare const resourceRequestIdentity: unique symbol;
declare const resourceOperationIdentity: unique symbol;

export type ResourcePhase = "closed" | "opening" | "open" | "closing";
export type ResourceClosedBy = "initial" | "close" | "openFailed" | "closeFailed" | "abort" | "lost";
export type ResourceSnapshot<Reason = unknown> =
  | Readonly<{ phase: "closed"; closedBy: ResourceClosedBy; reason?: Reason }>
  | Readonly<{ phase: "opening" }>
  | Readonly<{ phase: "open" }>
  | Readonly<{ phase: "closing" }>;

export interface ResourceRequestId { readonly [resourceRequestIdentity]: true }
export interface ResourceOperationId { readonly [resourceOperationIdentity]: true }
export type ResourceRequestResult =
  | Readonly<{ status: "pending" }>
  | Readonly<{ status: "succeeded"; outcome: "opened" | "alreadyOpen" | "closed" | "alreadyClosed" | "aborted" | "alreadyAborted" }>
  | Readonly<{ status: "failed"; error: unknown }>
  | Readonly<{ status: "superseded"; by: "open" | "close" | "abort" | "dispose" }>;
export interface ResourceRequest {
  readonly id: ResourceRequestId;
  readonly operation: ResourceOperationId | undefined;
  readonly command: "open" | "close" | "abort";
  readonly execution: "started" | "queued" | "coalesced" | "alreadySatisfied";
  getResult(): ResourceRequestResult;
}

export interface OccurrenceSource<Payload> {
  subscribe(listener: (payload: Payload) => void): () => void;
}

declare const futureRunIdentity: unique symbol;

export interface FutureRunId { readonly [futureRunIdentity]: true }
export type FutureConcurrency = "serial" | "latest";
export type FutureSnapshot<Value> =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "pending" }>
  | Readonly<{ status: "fulfilled"; value: Value }>
  | Readonly<{ status: "rejected"; reason: unknown }>;
export type FutureCancellationKind = "explicit" | "superseded" | "self" | "owner-dispose";

export class FutureCancellationError extends Error {
  readonly kind: FutureCancellationKind;
  declare readonly cause: unknown;

  constructor(kind: FutureCancellationKind, cause?: unknown) {
    super(`Behavon Future run was cancelled (${kind})`, { cause });
    this.name = "FutureCancellationError";
    this.kind = kind;
    this.cause = cause;
  }
}

interface AbortSignalFallback {
  readonly aborted: boolean;
  readonly reason: unknown;
  addEventListener(type: "abort", listener: () => void, options?: Readonly<{ once?: boolean }>): void;
  removeEventListener(type: "abort", listener: () => void): void;
  throwIfAborted(): void;
}

/** The standard AbortSignal where the environment declares one, otherwise its minimal shape. */
type PlatformAbortSignal = typeof globalThis extends {
  AbortSignal: { prototype: infer Signal };
} ? Signal : AbortSignalFallback;

export type FutureAbortSignal = PlatformAbortSignal;

export interface FutureFactoryContext {
  readonly signal: FutureAbortSignal;
  abort(reason?: unknown): void;
}

export type FutureFactory<Input, Value> = (
  input: Input,
  context: FutureFactoryContext,
) => Value | PromiseLike<Value>;

export type FuturePendingOccurrence<Input> = Readonly<{
  run: FutureRunId;
  input: Input;
}>;
export type FutureFulfilledOccurrence<Input, Value> = Readonly<{
  run: FutureRunId;
  input: Input;
  value: Value;
}>;
export type FutureRejectedOccurrence<Input> = Readonly<{
  run: FutureRunId;
  input: Input;
  reason: unknown;
}>;
export type FutureDiagnostic = Readonly<{
  type: "late-rejection";
  run: FutureRunId;
  input: unknown;
  cancellation: FutureCancellationError;
  error: unknown;
}>;

export interface Future<Input, Value> {
  snapshot(): FutureSnapshot<Value>;
  start(input: Input): Promise<Value>;
  abort(reason?: unknown): void;
  readonly pending: OccurrenceSource<FuturePendingOccurrence<Input>>;
  readonly fulfilled: OccurrenceSource<FutureFulfilledOccurrence<Input, Value>>;
  readonly rejected: OccurrenceSource<FutureRejectedOccurrence<Input>>;
}

export type ResourceAbortSignal = PlatformAbortSignal;

export interface ResourceActionContext<Resource> {
  readonly resource: Resource;
  readonly signal: ResourceAbortSignal;
}
type AnyResourceAction<Resource> = (context: ResourceActionContext<Resource>, ...args: any[]) => any;
type ResourceActions<Resource> = Record<string, AnyResourceAction<Resource>>;
type PublicResourceActions<Actions extends ResourceActions<any>> = {
  readonly [Name in keyof Actions]: Actions[Name] extends (context: any, ...args: infer Args) => infer Result
    ? (...args: Args) => Result extends PromiseLike<unknown> ? Promise<Awaited<Result>> : Result
    : never;
};

export interface ResourceOpenContext<Input, Reason> {
  readonly input: Input;
  readonly signal: ResourceAbortSignal;
  terminated(reason: Reason): void;
}
export interface ResourceCloseContext<Resource, Reason> {
  readonly resource: Resource;
  readonly reason: Reason | undefined;
}
export interface ResourceAbortContext<Resource, Reason> {
  readonly resource: Resource | undefined;
  readonly reason: Reason | undefined;
}
export interface ResourceCleanupErrorContext<Reason> {
  readonly command: "abort" | "dispose" | "closeFailed";
  readonly reason: Reason | undefined;
}
export interface ResourceDefinition<Input, Resource, Reason, Actions extends ResourceActions<Resource>> {
  open(context: ResourceOpenContext<Input, Reason>): Resource | PromiseLike<Resource>;
  close(context: ResourceCloseContext<Resource, Reason>): void | PromiseLike<void>;
  abort(context: ResourceAbortContext<Resource, Reason>): void | PromiseLike<void>;
  actions?: Actions;
  onCleanupError?(error: unknown, context: ResourceCleanupErrorContext<Reason>): void;
}
export interface ResourceType<Input, Resource, Reason, Actions extends ResourceActions<Resource>> {
  readonly [resourceTypeIdentity]: true;
}

type ResourceOccurrencePayload<Reason> = Readonly<{
  request: ResourceRequestId;
  operation: ResourceOperationId | undefined;
  reason?: Reason;
}>;
type ResourceStartedPayload = Readonly<{ operation: ResourceOperationId }>;
type ResourceTerminalPayload<Reason> = Readonly<{ operation: ResourceOperationId; reason?: Reason }>;
type ResourceFailurePayload = Readonly<{ operation: ResourceOperationId; error: unknown }>;
type ResourceAbortPayload<Reason> = Readonly<{
  operation: ResourceOperationId | undefined;
  reason?: Reason;
  phase: ResourcePhase;
}>;

export type ResourceController<Reason, Actions extends ResourceActions<any>> = Readonly<{
  open(): ResourceRequest;
  close(reason?: Reason): ResourceRequest;
  abort(reason?: Reason): ResourceRequest;
  openRequested: OccurrenceSource<ResourceOccurrencePayload<Reason>>;
  openStarted: OccurrenceSource<ResourceStartedPayload>;
  opened: OccurrenceSource<ResourceStartedPayload>;
  openFailed: OccurrenceSource<ResourceFailurePayload>;
  closeRequested: OccurrenceSource<ResourceOccurrencePayload<Reason>>;
  closeStarted: OccurrenceSource<ResourceStartedPayload>;
  closed: OccurrenceSource<ResourceTerminalPayload<Reason>>;
  closeFailed: OccurrenceSource<ResourceFailurePayload>;
  abortRequested: OccurrenceSource<ResourceOccurrencePayload<Reason> & { phase: ResourcePhase }>;
  aborted: OccurrenceSource<ResourceAbortPayload<Reason>>;
  lost: OccurrenceSource<ResourceTerminalPayload<Reason>>;
}> & PublicResourceActions<Actions>;

export class ResourceActionSupersededError extends Error {
  constructor() {
    super("Behavon Resource action was superseded by lifecycle invalidation");
    this.name = "ResourceActionSupersededError";
  }
}

interface ReducerCell extends BaseCell, MutableStateSubject {
  readonly kind: "reducer";
  value: unknown;
  readonly queue: ReducerActionArgs[];
  readonly dispatch: ReducerDispatch<ReducerActionArgs>;
  readonly operationTarget: ReducerOperationTarget;
  draft: ReducerDraft | undefined;
}

interface ArrayStateCell extends BaseCell, MutableStateSubject {
  readonly kind: "arrayState";
  value: ArrayStateContainer;
  readonly queue: ArrayStateQueueEntry[];
  readonly setAt: (...args: readonly unknown[]) => void;
  readonly operationTarget: ArrayStateOperationTarget;
  hasCommitted: boolean;
  draft: ArrayStateDraft | undefined;
}

interface MutableCell extends BaseCell {
  readonly selection?: boolean;
  readonly kind: "mutable";
  value: unknown;
  readonly handle: MutableHandle<unknown>;
  readonly operationTarget: MutableOperationTarget;
  draft: MutableDraft | undefined;
}

interface MemoCell extends BaseCell {
  readonly kind: "memo";
  /** Whether useRules, not useMemo, owns this Hook position. `value` is then the rules instance. */
  readonly rules: boolean;
  value: unknown;
  dependencies: DependencyList;
  readonly dependencyLength: number;
  draft: MemoDraft | undefined;
}

interface CallbackCell extends BaseCell {
  readonly kind: "callback";
  version: CallbackVersion;
  dependencies: DependencyList;
  readonly dependencyLength: number;
  draft: CallbackDraft | undefined;
}

// CallbackVersion doubles as the managed Proxy handler so each version avoids allocating
// a separate handler object and two trap closures. Never add fields or methods named after
// the other 11 standard Proxy traps (get, set, has, ownKeys, getPrototypeOf, setPrototypeOf,
// isExtensible, preventExtensions, getOwnPropertyDescriptor, defineProperty, deleteProperty).
class CallbackVersion implements ProxyHandler<UnknownCallback> {
  readonly provenance: object;
  readonly owner: RuntimeModelInstance;
  readonly callback: UnknownCallback;
  callable: UnknownCallback;

  constructor(owner: RuntimeModelInstance, callback: UnknownCallback) {
    this.provenance = owner.callbackProvenance;
    this.owner = owner;
    this.callback = callback;
    this.callable = undefined as unknown as UnknownCallback;
  }

  apply(_target: UnknownCallback, receiver: unknown, args: unknown[]): unknown {
    return invokeManaged(this, receiver, args);
  }

  construct(_target: UnknownCallback, args: unknown[], newTarget: Function): object {
    return constructManaged(this, args, newTarget);
  }
}

interface EffectCell extends BaseCell {
  readonly kind: "effect";
  effect: () => void | (() => void);
  dependencies: EffectDependencies;
  readonly dependencyLength: number | undefined;
  cleanup: EffectCleanupLease | undefined;
  attempt: EffectActivationAttempt | undefined;
  nextAttemptGeneration: number;
}

interface EffectActivationAttempt {
  readonly generation: number;
  status: "pending" | "applied" | "setupFailed" | "skipped" | "released";
}

interface EffectCleanupLease {
  readonly attempt: EffectActivationAttempt;
  readonly cleanup: () => void;
  status: "active" | "released";
}

interface ExternalStoreLease {
  readonly generation: number;
  readonly unsubscribe: () => void;
  status: "pending" | "active" | "released";
}

interface ExternalStoreCell extends BaseCell {
  readonly kind: "externalStore";
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => unknown;
  value: unknown;
  subscription: ExternalStoreLease | undefined;
  generation: number;
  nextGeneration: number;
  readonly operationTarget: ExternalStoreOperationTarget;
}

interface ModelObservationCell extends BaseCell {
  readonly kind: "model";
  target: RuntimeModelInstance;
  output: unknown;
  /** The relation this Hook position currently holds with its target. */
  relation: ModelInputOperationTarget;
}

interface DisposedAccessRecord {
  modelName: string;
  hookIndex: number;
  api: "useState" | "useLabelState" | "useReducer" | "useArrayState";
  accessCount: number;
}

interface StateOperationTarget {
  readonly kind: "stateSetter";
  readonly owner: RuntimeModelInstance;
  cell: StateCell | undefined;
  /** Development only: what disposed-access events report once `cell` is gone. */
  disposedAccess?: DisposedAccessRecord;
}

interface ReducerOperationTarget {
  readonly kind: "reducerDispatch";
  readonly owner: RuntimeModelInstance;
  cell: ReducerCell | undefined;
  /** Development only: what disposed-access events report once `cell` is gone. */
  disposedAccess?: DisposedAccessRecord;
}

interface ArrayStateOperationTarget {
  readonly kind: "arrayStateSetter";
  readonly owner: RuntimeModelInstance;
  cell: ArrayStateCell | undefined;
  /** Development only: what disposed-access events report once `cell` is gone. */
  disposedAccess?: DisposedAccessRecord;
}

interface MutableOperationTarget {
  readonly kind: "mutableHandle";
  readonly owner: RuntimeModelInstance;
  cell: MutableCell | undefined;
}

// One observing Hook position bound to one target. The setter belongs to this relation, not to the target:
// it works from the commit that binds the relation until the observing Model's cleanup has run.
interface ModelInputOperationTarget {
  readonly kind: "modelInputSetter";
  readonly setter: StateSetter<unknown>;
  status: "pending" | "active" | "ended";
  instance: RuntimeModelInstance | undefined;
}

interface ExternalStoreOperationTarget {
  readonly kind: "externalStoreListener";
  readonly owner: RuntimeModelInstance;
  cell: ExternalStoreCell | undefined;
}

interface ResourceOccurrenceChannel {
  readonly source: OccurrenceSource<any>;
  readonly listeners: Set<(payload: any) => void>;
}

interface ResourceOperationTarget {
  readonly kind: "resourceController";
  owner: RuntimeModelInstance | undefined;
  cell: ResourceCell | undefined;
  cleanupWindow: boolean;
}

interface RuntimeResourceRequest {
  readonly publicRequest: ResourceRequest;
  result: ResourceRequestResult;
}

interface RuntimeResourceOperation {
  readonly id: ResourceOperationId;
  readonly kind: "open" | "close";
  // Assigned when the operation starts: a waiting operation targets a generation that does not exist yet.
  token: number;
  readonly reason: unknown;
  readonly requests: RuntimeResourceRequest[];
  priorSnapshot?: ResourceSnapshot<any>;
  input?: unknown;
  // Set when abort or dispose invalidates this operation, so a late open result is cleaned up with the same command and reason.
  invalidatedBy?: { readonly by: "abort" | "dispose"; readonly reason: unknown };
}

interface ResourceCell extends BaseCell {
  readonly kind: "resource";
  draft: ResourceDraft | undefined;
  readonly type: ResourceType<any, any, any, any>;
  input: unknown;
  snapshot: ResourceSnapshot<any>;
  readonly controller: ResourceController<any, any>;
  readonly operationTarget: ResourceOperationTarget;
  readonly channels: Record<string, ResourceOccurrenceChannel>;
  resource: unknown;
  token: number;
  operation: RuntimeResourceOperation | undefined;
  // Operations waiting behind `operation`, in call order.
  readonly queue: RuntimeResourceOperation[];
  advancing: boolean;
  actionController: AbortController | undefined;
  readonly activeActionsByToken: Map<number, number>;
  closeWaitingForActions: boolean;
  disposed: boolean;
}

interface FutureOccurrenceChannel<Payload> {
  readonly source: OccurrenceSource<Payload>;
  readonly listeners: Set<(payload: Payload) => void>;
}

interface FutureOperationTarget {
  readonly kind: "future";
  owner: RuntimeModelInstance | undefined;
  cell: FutureCell | undefined;
}

interface RuntimeFutureRun {
  readonly id: FutureRunId;
  readonly input: unknown;
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
  readonly promise: Promise<unknown>;
  controller: AbortController | undefined;
  factory: FutureFactory<unknown, unknown> | undefined;
  phase: "queued" | "pending" | "running" | "terminal";
  valid: boolean;
  cancellation: FutureCancellationError | undefined;
  underlyingSettled: boolean;
  completionSettled: boolean;
  terminalPublicationStarted: boolean;
}

interface FutureTransition {
  readonly version: number;
  readonly run: RuntimeFutureRun;
  readonly kind: "pending" | "fulfilled" | "rejected";
  readonly value: unknown;
  readonly snapshot: FutureSnapshot<unknown>;
}

interface FutureCell extends BaseCell {
  readonly kind: "future";
  draft: FutureDraft | undefined;
  factory: FutureFactory<unknown, unknown>;
  readonly concurrency: FutureConcurrency;
  snapshot: FutureSnapshot<unknown>;
  readonly future: Future<unknown, unknown>;
  readonly operationTarget: FutureOperationTarget;
  readonly pendingChannel: FutureOccurrenceChannel<FuturePendingOccurrence<unknown>>;
  readonly fulfilledChannel: FutureOccurrenceChannel<FutureFulfilledOccurrence<unknown, unknown>>;
  readonly rejectedChannel: FutureOccurrenceChannel<FutureRejectedOccurrence<unknown>>;
  active: RuntimeFutureRun | undefined;
  readonly queue: RuntimeFutureRun[];
  transition: FutureTransition | undefined;
  nextTransitionVersion: number;
  disposed: boolean;
  /** Hook index kept when the owner is finalized, for late inspection events. */
  disposedHookIndex: number;
}

interface MachineOperationTarget {
  readonly kind: "machineController";
  owner: RuntimeModelInstance | undefined;
  cell: MachineCell | undefined;
}

interface MachineCell extends BaseCell {
  readonly kind: "machine";
  readonly type: MachineType<any>;
  readonly runtime: MachineRuntime;
  readonly controller: MachineController;
  readonly operationTarget: MachineOperationTarget;
  draft: MachineDraft | undefined;
  disposed: boolean;
}

type RetainedOperationTarget =
  | StateOperationTarget
  | ReducerOperationTarget
  | ArrayStateOperationTarget
  | MutableOperationTarget
  | ExternalStoreOperationTarget
  | ResourceOperationTarget
  | FutureOperationTarget
  | MachineOperationTarget;

interface UsePortCell extends BaseCell {
  readonly kind: "usePort";
  target: RuntimeModelInstance;
  draft: UsePortDraft | undefined;
}

interface ConnectionRecord {
  listener?: CallbackVersion;
  readonly id: number;
  readonly order: number;
  owner: RuntimeModelInstance;
  source: EndpointHandle | null;
  destination: EndpointHandle | null;
  status: "provisional" | "active" | "manual" | "invalid" | "ownerDisposed";
  readonly publicIdentity: Connection;
  // Neighbours in the destination Model's list of active inbound connections.
  inboundPrevious: ConnectionRecord | null;
  inboundNext: ConnectionRecord | null;
  // Position among all activations in the process. Disposal invalidates in this order.
  activationOrder: number;
}

interface ConnectCell extends BaseCell {
  readonly kind: "connect";
  readonly record: ConnectionRecord;
  readonly disconnect: () => void;
}

interface SnapshotCell extends BaseCell {
  readonly kind: "snapshot";
  root: SnapshotRootId<unknown>;
  family: SnapshotFamilyRecord;
  readonly lease: SnapshotLease;
  readonly publish: SnapshotPublisher<SnapshotRootId<unknown>>;
  // The root's node, found on the first read. A family keeps its nodes for its whole life.
  node: SnapshotNodeRecord | undefined;
  draft: SnapshotDraft | undefined;
}

interface SnapshotLease {
  readonly owner: RuntimeModelInstance;
  readonly family: SnapshotFamilyRecord;
  status: "provisional" | "active" | "released";
}

interface DeclarationCell extends BaseCell {
  readonly kind: "signal" | "slot";
  name: string;
  callback: CallbackVersion;
  readonly port: PortDescriptor<object> | undefined;
  readonly handle: EndpointHandle;
  // The draft this cell was last committed from.
  draft: DeclarationDraft | undefined;
}

interface ExportCell extends BaseCell {
  readonly kind: "export";
  readonly value: Readonly<Record<string, unknown>>;
  readonly port: PortDescriptor<object> | undefined;
  readonly portName: string | undefined;
  draft: ExportDraft | undefined;
}

type HookCell =
  | StateCell
  | ReducerCell
  | ArrayStateCell
  | MutableCell
  | MemoCell
  | CallbackCell
  | EffectCell
  | ExternalStoreCell
  | ResourceCell
  | FutureCell
  | MachineCell
  | ModelObservationCell
  | UsePortCell
  | ConnectCell
  | SnapshotCell
  | DeclarationCell
  | ExportCell;

interface StateDraft {
  readonly kind: "state";
  readonly cell: StateCell;
  value: unknown;
  consumed: number;
}

interface ReducerDraft {
  readonly kind: "reducer";
  readonly cell: ReducerCell;
  value: unknown;
  consumed: number;
}

interface ArrayStateDraft {
  readonly kind: "arrayState";
  readonly cell: ArrayStateCell;
  value: ArrayStateContainer;
  consumed: number;
  touched: ArrayStateTouchedNode | undefined;
  marks: ArrayStateDirtyPayload | undefined;
}

interface MutableDraft {
  readonly kind: "mutable";
  readonly cell: MutableCell;
}

interface MemoDraft {
  /** With `observe`, returns what the commit changed in the bindings. */
  commitRules?: (observe?: boolean) => RuleBindingsChange | undefined;
  readonly kind: "memo";
  readonly cell: MemoCell;
  value: unknown;
  dependencies: DependencyList;
}

interface CallbackDraft {
  readonly kind: "callback";
  readonly cell: CallbackCell;
  version: CallbackVersion;
  dependencies: DependencyList;
}

interface EffectDraft {
  readonly kind: "effect";
  readonly cell: EffectCell;
  readonly effect: () => void | (() => void);
  readonly dependencies: EffectDependencies;
  readonly changed: boolean;
}

interface EffectActivation {
  readonly cell: EffectCell;
  readonly attempt: EffectActivationAttempt;
}

interface CommitPhaseOperation {
  readonly owner: RuntimeModelInstance;
  readonly run: () => void;
}

interface CommitPhaseFailure {
  readonly owner: RuntimeModelInstance;
  readonly error: unknown;
}

interface CommitPhasePass {
  cleanups: CommitPhaseOperation[] | undefined;
  setups: CommitPhaseOperation[] | undefined;
  failures: CommitPhaseFailure[] | undefined;
  finalizations: RuntimeModelInstance[] | undefined;
}

type CommitPhaseCleanupSource =
  | Readonly<{ kind: "effect"; cell: EffectCell; lease: EffectCleanupLease }>
  | Readonly<{ kind: "externalStore"; cell: ExternalStoreCell; lease: ExternalStoreLease }>;

interface ExternalStoreDraft {
  readonly kind: "externalStore";
  readonly cell: ExternalStoreCell;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => unknown;
  readonly value: unknown;
  readonly subscriptionChanged: boolean;
}

interface ResourceDraft {
  readonly kind: "resource";
  readonly cell: ResourceCell;
  input: unknown;
}

interface FutureDraft {
  readonly kind: "future";
  readonly cell: FutureCell;
  factory: FutureFactory<unknown, unknown>;
  snapshot: FutureSnapshot<unknown>;
  transitionVersion: number | undefined;
}

interface MachineDraft {
  readonly kind: "machine";
  readonly cell: MachineCell;
}

interface ModelDraftCell {
  readonly kind: "model";
  readonly cell: ModelObservationCell;
  readonly target: RuntimeModelInstance;
  readonly output: unknown;
  readonly relation: ModelInputOperationTarget;
}

interface UsePortDraft {
  readonly kind: "usePort";
  readonly cell: UsePortCell;
  target: RuntimeModelInstance;
}

interface ConnectDraft {
  readonly listener?: CallbackVersion;
  readonly kind: "connect";
  readonly cell: ConnectCell;
  readonly source: EndpointHandle;
  readonly destination: EndpointHandle | null;
  retargetedFrom?: {
    readonly source: EndpointHandle;
    readonly destination: EndpointHandle;
  };
}

interface SnapshotDraft {
  readonly kind: "snapshot";
  readonly cell: SnapshotCell;
  readonly root: SnapshotRootId<unknown>;
  readonly family: SnapshotFamilyRecord;
}

interface DeclarationDraft {
  readonly kind: "signal" | "slot";
  readonly cell: DeclarationCell;
  readonly name: string;
  readonly callback: CallbackVersion;
}

interface ExportDraft {
  readonly kind: "export";
  readonly cell: ExportCell;
  readonly value: Readonly<Record<string, unknown>>;
}

// Reusable drafts. A cell of the kinds below keeps one draft object and each evaluation pushes
// it instead of a new one.
// Export, Mutable, Machine and Snapshot drafts hold only what is fixed for the cell's life.
// A Signal or Slot keeps the draft it was last committed from and reuses it while the name and
// callback version are the same.
// State, Reducer, ArrayState, Memo, Callback, Resource, Future and usePort drafts are overwritten
// by each evaluation of their Model.
// Everything that reads their content (same-value test, retry progress, the previous attempt's
// memo and callback, the commit of the cells) runs before the Model can be evaluated again:
// no transaction can start while a Model is being evaluated, and no user code runs between an
// evaluation and the commit of its cells. A draft that is dropped without a commit is set back
// to the committed content by releaseDraftContent, so it holds nothing from that evaluation.
// The other kinds get a new draft each time: later commit passes read them after user code ran.
type DraftHook =
  | StateDraft
  | ReducerDraft
  | ArrayStateDraft
  | MutableDraft
  | MemoDraft
  | CallbackDraft
  | EffectDraft
  | ExternalStoreDraft
  | ResourceDraft
  | FutureDraft
  | MachineDraft
  | ModelDraftCell
  | UsePortDraft
  | ConnectDraft
  | SnapshotDraft
  | DeclarationDraft
  | ExportDraft;

interface EndpointRecord {
  readonly name: string;
  readonly order: number;
  // Starts as the shared empty list. The first registration of a role replaces it.
  signals: readonly CallbackVersion[];
  slots: readonly CallbackVersion[];
}

interface PortLayoutEntry {
  readonly hookIndex: number;
  readonly port: PortDescriptor<object>;
  readonly descriptor: RuntimePortDescriptor;
  readonly role: "signal" | "slot" | "exportSnapshot" | "exportSignal";
  readonly isExport: boolean;
  readonly name: string;
  readonly endpointIndex: number;
  readonly handlerIndex: number;
  readonly exportValue: unknown;
  readonly exportDraft: ExportDraft | undefined;
}

interface CommittedPortLayout {
  readonly descriptor: RuntimePortDescriptor;
  readonly entries: readonly PortLayoutEntry[];
  // Committed EndpointRecord snapshots indexed by record.order.
  // Records are never mutated in place; commit replaces only changed entries.
  readonly endpoints: EndpointRecord[];
}

type DraftUpdateState = "none" | "same" | "changed";

interface ModelDraft {
  readonly instance: RuntimeModelInstance;
  input: unknown;
  inputConsumed: number;
  output: unknown;
  readonly hooks: DraftHook[];
  endpoints: Map<string, EndpointRecord> | undefined;
  exports: Map<string, unknown> | undefined;
  port: RuntimePortDescriptor | undefined;
  portMembers: Set<string> | undefined;
  // Set on reevaluation when matching the committed port layout without allocating Map/Set.
  // Cleared to undefined if materialized via materializePortDraft.
  portLayout: CommittedPortLayout | undefined;
  portCursor: number;
  hasEndpointChanges: boolean;
  hasModelHooks: boolean;
  updateState: DraftUpdateState;
  soleChangedEntry: PortLayoutEntry | undefined;
  soleChangedCallback: CallbackVersion | undefined;
}

interface EvaluationTransaction {
  // One Model is the common case: its draft sits in the sole slot and the Map
  // and order array are created only when a second Model joins.
  drafts: Map<RuntimeModelInstance, ModelDraft> | undefined;
  soleInstance: RuntimeModelInstance | undefined;
  soleDraft: ModelDraft | undefined;
  order: ModelDraft[] | undefined;
  // Allocated on first use. Most reevaluations create no instance, lease, or resource.
  newInstances: Set<RuntimeModelInstance> | undefined;
  provisionalSnapshots: Set<SnapshotLease> | undefined;
  provisionalResources: Set<ResourceCell> | undefined;
  provisionalFutures: Set<FutureCell> | undefined;
  provisionalMachines: Set<MachineCell> | undefined;
  // Allocated on first render-phase queue mutation; normal reevaluations allocate neither Map.
  inputQueueBaselines: Map<AnyUpdateQueue, number> | undefined;
  stateQueueBaselines: Map<MutableStateSubject, number> | undefined;
  deferredFinalizations: Set<RuntimeModelInstance> | undefined;
  failureOwner: RuntimeModelInstance | undefined;
  phase: "evaluating" | "committed";
}

interface EvaluationContext {
  readonly instance: RuntimeModelInstance;
  readonly draft: ModelDraft;
  readonly transaction: EvaluationTransaction;
  readonly baseHooks: readonly HookCell[];
  readonly provisionalHooks: ReadonlySet<HookCell>;
  readonly previousAttemptHooks: readonly DraftHook[] | undefined;
  readonly stateProgress: ReadonlyMap<MutableStateSubject, StateProgress>;
  readonly attempt: number;
  renderPhaseUpdateRequested: boolean;
  renderPhaseUpdateCause: Error | undefined;
  hookIndex: number;
  readonly captureHookSites?: boolean;
}

interface StateProgress {
  readonly value: unknown;
  readonly consumed: number;
  readonly touched?: ArrayStateTouchedNode | undefined;
  readonly marks?: ArrayStateDirtyPayload | undefined;
}

interface EvaluationAttemptCheckpoint {
  readonly orderLength: number;
  readonly newInstances: ReadonlySet<RuntimeModelInstance>;
  readonly provisionalSnapshots: ReadonlySet<SnapshotLease>;
  readonly provisionalResources: ReadonlySet<ResourceCell>;
  readonly provisionalFutures: ReadonlySet<FutureCell>;
  readonly provisionalMachines: ReadonlySet<MachineCell>;
  readonly failureOwner: RuntimeModelInstance | undefined;
}

interface RuntimeModelInstance {
  readonly id: number;
  model: UnknownModel;
  readonly callbackProvenance: object;
  status: Lifecycle;
  input: unknown;
  output: unknown;
  readonly inputQueue: StateUpdate<unknown>[];
  // Allocated on first observation, retained empty on release. At most one parent.
  observers: Set<ModelObservationCell> | undefined;
  terminalError: unknown;
  hasTerminalError: boolean;
  hooks: HookCell[];
  endpoints: Map<string, EndpointRecord>;
  exports: Map<string, unknown>;
  committedPortLayout: CommittedPortLayout | undefined;
  readonly ref: AnyModelRef;
  dependencyProxy: DependencyProxy | undefined;
  endpointCache: Map<string, UnknownCallback> | undefined;
  readonly disposeFunction: () => void;
  scheduled: boolean;
  independentActivationRequired: boolean;
  evaluating: boolean;
  retainedOperationTargets: Set<RetainedOperationTarget> | undefined;
  // Active connections indexed by source Signal name and kept sorted by ConnectionRecord.order.
  // Allocated on first outbound connection; activeConnections still tracks global existence, disposal, and Inspector relations.
  outboundConnections: Map<string, ConnectionRecord[]> | undefined;
  // Head of the active connections whose destination is this Model, linked through the records.
  inboundConnections: ConnectionRecord | null;
  // Allocated on the first transaction.start; TransactionId records name the instance through it.
  transactionOwnerKey: TransactionOwnerKey | undefined;
}

interface EndpointHandle {
  readonly model: RuntimeModelInstance;
  readonly name: string;
  readonly role: "signal" | "slot" | "endpoint";
  readonly callable: UnknownCallback;
}

let currentContext: EvaluationContext | undefined;
let currentManagedOwner: RuntimeModelInstance | undefined;
// Single-slot cache of the most recent CallbackVersion returned by useCallback
// during the active prepareModel call, restored on exit so instances never leak.
let lastCreatedVersion: CallbackVersion | undefined;
// The user-function boundary that forbids Hooks, kept as two variables so entering one allocates nothing.
let restrictedHookContext: EvaluationContext | undefined;
let restrictedHookBoundary = "";
let dispatchDepth = 0;
let flushing = false;
let flushQueued = false;
let currentCommitPhasePass: CommitPhasePass | undefined;
// One Model is the common case: it sits in soleScheduledModel and the Set is used
// only when a second Model is scheduled while one is already queued (preserving FIFO).
let soleScheduledModel: RuntimeModelInstance | undefined;
const scheduledModels = new Set<RuntimeModelInstance>();

function hasScheduledModels(): boolean {
  return soleScheduledModel !== undefined || scheduledModels.size > 0;
}

function scheduledModelCount(): number {
  return (soleScheduledModel !== undefined ? 1 : 0) + scheduledModels.size;
}

function isScheduledModel(instance: RuntimeModelInstance): boolean {
  return soleScheduledModel === instance || scheduledModels.has(instance);
}

function addScheduledModel(instance: RuntimeModelInstance): void {
  if (soleScheduledModel === undefined) {
    if (scheduledModels.size === 0) {
      soleScheduledModel = instance;
      return;
    }
    scheduledModels.add(instance);
    return;
  }
  if (soleScheduledModel === instance) return;
  scheduledModels.add(soleScheduledModel);
  soleScheduledModel = undefined;
  scheduledModels.add(instance);
}

function removeScheduledModel(instance: RuntimeModelInstance): void {
  if (soleScheduledModel === instance) {
    soleScheduledModel = undefined;
    return;
  }
  scheduledModels.delete(instance);
}

function dequeueScheduledModel(): RuntimeModelInstance | undefined {
  if (soleScheduledModel !== undefined) {
    const instance = soleScheduledModel;
    soleScheduledModel = undefined;
    return instance;
  }
  if (scheduledModels.size === 0) return undefined;
  const iterator = scheduledModels.values().next();
  if (iterator.done) return undefined;
  const instance = iterator.value;
  scheduledModels.delete(instance);
  return instance;
}
// Targets whose observation was released and that no other parent may take yet: until the releasing
// parent's cleanup has run, and, inside a flush, until that flush ends. The value is the releasing cell.
const heldModelTargets = new Map<RuntimeModelInstance, ModelObservationCell>();
const activeConnections = new Set<ConnectionRecord>();
let nextConnectionActivationOrder = 1;

function linkInboundConnection(record: ConnectionRecord): void {
  const destination = record.destination;
  if (destination === null) return;
  const model = destination.model;
  const head = model.inboundConnections;
  record.inboundNext = head;
  if (head !== null) head.inboundPrevious = record;
  model.inboundConnections = record;
}

function unlinkInboundConnection(destination: EndpointHandle | null, record: ConnectionRecord): void {
  if (destination === null) return;
  const previous = record.inboundPrevious;
  const next = record.inboundNext;
  if (previous !== null) previous.inboundNext = next;
  else if (destination.model.inboundConnections === record) destination.model.inboundConnections = next;
  if (next !== null) next.inboundPrevious = previous;
  record.inboundPrevious = null;
  record.inboundNext = null;
}

// Invalidates the active connections that name `instance`: the ones its own connection Hooks hold,
// the ones that read its Signals, and the ones that deliver to it. They are invalidated in the order
// in which they became active, whichever of the three ways found them.
function invalidateModelConnections(instance: RuntimeModelInstance): void {
  let found: ConnectionRecord[] | undefined;
  for (const hook of instance.hooks) {
    if (hook.kind === "connect" && hook.record.status === "active") (found ??= []).push(hook.record);
  }
  const outbound = instance.outboundConnections;
  if (outbound !== undefined && outbound.size !== 0) {
    instance.outboundConnections = undefined;
    for (const bucket of outbound.values()) {
      for (const record of bucket) (found ??= []).push(record);
    }
  }
  for (let record = instance.inboundConnections; record !== null; record = record.inboundNext) {
    (found ??= []).push(record);
  }
  if (found === undefined) return;
  if (found.length === 1) {
    invalidateConnection(found[0], found[0].owner === instance ? "ownerDisposed" : "invalid");
    return;
  }
  found.sort((left, right) => left.activationOrder - right.activationOrder);
  // Taking the connections out of their source buckets one at a time moves the rest of a bucket each
  // time. They stay in the buckets while they are invalidated, where delivery skips a connection that
  // is not active, and each bucket is swept once afterwards.
  const stale = new Map<ConnectionRecord[], EndpointHandle>();
  try {
    // A connection found twice is no longer active the second time, and invalidateConnection leaves it alone.
    for (const record of found) {
      invalidateConnection(record, record.owner === instance ? "ownerDisposed" : "invalid", stale);
    }
  } finally {
    for (const [bucket, source] of stale) sweepIndexedConnections(bucket, source);
  }
}

function sweepIndexedConnections(bucket: ConnectionRecord[], source: EndpointHandle): void {
  let kept = 0;
  for (const record of bucket) {
    if (record.status === "active") bucket[kept++] = record;
  }
  bucket.length = kept;
  const bySignal = source.model.outboundConnections;
  if (kept === 0 && bySignal?.get(source.name) === bucket) bySignal.delete(source.name);
}

function addIndexedConnection(record: ConnectionRecord): void {
  const source = record.source;
  if (source === null) return;
  let bySignal = source.model.outboundConnections;
  if (bySignal === undefined) {
    bySignal = source.model.outboundConnections = new Map();
  }
  const bucket = bySignal.get(source.name);
  if (bucket === undefined) {
    bySignal.set(source.name, [record]);
    return;
  }
  if (bucket.length === 0 || bucket[bucket.length - 1].order < record.order) {
    bucket.push(record);
    return;
  }
  let low = 0;
  let high = bucket.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (bucket[mid].order < record.order) low = mid + 1;
    else high = mid;
  }
  bucket.splice(low, 0, record);
}

function removeIndexedConnection(source: EndpointHandle | null, record: ConnectionRecord): void {
  if (source === null) return;
  const bySignal = source.model.outboundConnections;
  if (bySignal === undefined) return;
  const bucket = bySignal.get(source.name);
  if (bucket === undefined) return;
  const index = bucket.indexOf(record);
  if (index < 0) return;
  if (bucket.length === 1) {
    bySignal.delete(source.name);
  } else {
    bucket.splice(index, 1);
  }
}
type TransactionLifecycle = "started" | "committed" | "rolledback";

// One root transaction. Its journal (writes, deferred) is the MutableTransactionRootStorage part.
interface RuntimeTransactionRoot extends MutableTransactionRootStorage {
  status: TransactionLifecycle;
  outer: RuntimeTransactionScope | undefined;
  // Every scope that started in this root, in start order. A rolled-back scope stays listed.
  readonly scopes: RuntimeTransactionScope[];
  // Every state this root locked, in first-lock order. A state that a joined scope's rollback released
  // early stays listed; ending the root skips states it no longer holds.
  cells: StateCell[] | undefined;
}

interface RuntimeTransactionScope extends MutableTransactionScopeStorage {
  readonly identity: object;
  readonly owner: RuntimeModelInstance;
  readonly ownerKey: TransactionOwnerKey;
  readonly root: RuntimeTransactionRoot;
  // The StateIds given to start and their states, index-aligned and without duplicates.
  readonly lockLabels: readonly object[];
  readonly locks: readonly StateCell[];
  // The same states as a Set, only for a long lock list.
  readonly lockSet: Set<StateCell> | undefined;
  status: TransactionLifecycle;
}

// Lock lists up to this length are searched in place; longer ones also get a Set.
const smallLockListLength = 8;
const noLockLabels: readonly object[] = Object.freeze([]);
const noLockedCells: readonly StateCell[] = Object.freeze([]);

function scopeLocksCell(scope: RuntimeTransactionScope, cell: StateCell): boolean {
  return scope.lockSet === undefined ? scope.locks.includes(cell) : scope.lockSet.has(cell);
}

// Stands for one Model instance inside TransactionId records without referencing it, so a long-lived
// TransactionId never keeps a disposed instance alive. ownerKey points at the key itself, so a record
// entry (a scope or a retired key) always answers entry.ownerKey.
interface TransactionOwnerKey {
  readonly ownerKey: TransactionOwnerKey;
  disposed: boolean;
  // The instance's scopes whose root has not ended, in start order. Empty once every root has ended,
  // so the key holds no path to the instance then.
  readonly open: RuntimeTransactionScope[];
  // Used only while one root commit prepares its owners: 0 not part of the commit, 1 waiting,
  // 2 being prepared, 3 prepared. Back to 0 before the commit goes on.
  commitState: 0 | 1 | 2 | 3;
}

// What a TransactionId records, per Model instance that started it: the scope while its root is open,
// then only the owner key (the id stays used by that instance). One entry, or an array when several
// instances use the same id.
type TransactionIdentityEntry = RuntimeTransactionScope | TransactionOwnerKey;
type TransactionIdentityRecord = TransactionIdentityEntry | TransactionIdentityEntry[] | undefined;

function createTransactionOwnerKey(): TransactionOwnerKey {
  const key: { ownerKey: TransactionOwnerKey; disposed: boolean; open: RuntimeTransactionScope[]; commitState: 0 | 1 | 2 | 3 } = {
    ownerKey: undefined as unknown as TransactionOwnerKey,
    disposed: false,
    open: [],
    commitState: 0,
  };
  key.ownerKey = key;
  return key;
}

function findOwnedTransactionEntry(identity: object, owner: RuntimeModelInstance): TransactionIdentityEntry | undefined {
  const key = owner.transactionOwnerKey;
  if (key === undefined) return undefined;
  const record = readTransactionIdentityRecord(identity) as TransactionIdentityRecord;
  if (record === undefined) return undefined;
  if (!Array.isArray(record)) return record.ownerKey === key ? record : undefined;
  for (const entry of record) if (entry.ownerKey === key) return entry;
  return undefined;
}

function storeOwnedTransactionScope(scope: RuntimeTransactionScope): void {
  const record = readTransactionIdentityRecord(scope.identity) as TransactionIdentityRecord;
  if (record === undefined || (!Array.isArray(record) && record.ownerKey.disposed)) {
    writeTransactionIdentityRecord(scope.identity, scope);
  } else if (Array.isArray(record)) {
    // Entries of disposed instances can never be looked up again: drop them so the record stays bounded.
    let kept = 0;
    for (const entry of record) if (!entry.ownerKey.disposed) record[kept++] = entry;
    record.length = kept;
    record.push(scope);
  } else {
    writeTransactionIdentityRecord(scope.identity, [record, scope]);
  }
}

// Called when the scope's root ends: the id keeps only the owner key, not the scope, its root or its owner.
function retireOwnedTransactionScope(scope: RuntimeTransactionScope): void {
  const record = readTransactionIdentityRecord(scope.identity) as TransactionIdentityRecord;
  if (record === scope) {
    writeTransactionIdentityRecord(scope.identity, scope.ownerKey);
  } else if (Array.isArray(record)) {
    const index = record.indexOf(scope);
    if (index >= 0) record[index] = scope.ownerKey;
  }
}

let currentTransactionScope: RuntimeTransactionScope | undefined;
const warnedPlainTransactionState = new WeakSet<StateCell>();
const warnedPlainTransactionReducer = new WeakSet<ReducerCell>();
const warnedPlainTransactionArrayState = new WeakSet<ArrayStateCell>();
const disposedModel: UnknownModel = () => {
  throw new Error("Behavon cannot evaluate a disposed Model");
};

function requireTransactionOwner(api: string): RuntimeModelInstance {
  const owner = currentManagedOwner;
  if (owner === undefined || owner.status !== "active") {
    throw new Error(`Behavon.transaction.${api} must run inside a managed callback of a live Model`);
  }
  return owner;
}

function requireOwnedTransactionScope(id: TransactionId, api: string): RuntimeTransactionScope {
  const identity = requireTransactionIdentity(id, api);
  const owner = requireTransactionOwner(api);
  const entry = findOwnedTransactionEntry(identity, owner);
  if (entry === undefined) {
    throw new Error(`Behavon.transaction.${api} requires a TransactionId started by the current Model instance`);
  }
  // A retired entry is a scope whose root has ended: the same error the callers give an ended scope.
  if (entry === entry.ownerKey) throw new Error(`Behavon.transaction.${api} requires an active TransactionId`);
  return entry as RuntimeTransactionScope;
}

function requireCommitTransactionScope(id: TransactionId): RuntimeTransactionScope {
  const identity = requireTransactionIdentity(id, "commit");
  const owner = requireTransactionOwner("commit");
  const entry = findOwnedTransactionEntry(identity, owner);
  // A retired entry's root has ended, so it is never the current root: it falls through to the upstream check
  // and then to the error transactionCommit gives an ended scope.
  const owned = entry === undefined || entry === entry.ownerKey ? undefined : entry as RuntimeTransactionScope;
  const currentRoot = currentTransactionScope?.root;
  if (owned !== undefined && owned.root === currentRoot) return owned;
  const upstream = currentRoot?.outer;
  if (
    upstream !== undefined &&
    upstream.root.status === "started" &&
    upstream.identity === identity
  ) return upstream;
  if (owned !== undefined) return owned;
  if (entry !== undefined) throw new Error("Behavon.transaction.commit requires an active TransactionId");
  throw new Error(
    "Behavon.transaction.commit requires a TransactionId started by the current Model instance " +
    "or the current root transaction provenance",
  );
}

function unregisterTransactionScope(scope: RuntimeTransactionScope): void {
  const open = scope.ownerKey.open;
  const index = open.indexOf(scope);
  if (index >= 0) open.splice(index, 1);
}

function scheduleUnlockedUpdates(
  subjects: readonly MutableStateSubject[],
  root: RuntimeTransactionRoot,
  role: "unlock-deferred" | "rollback-deferred",
): void {
  const recordCauses = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  if (subjects.length === 0 && !recordCauses) return;
  const owners = new Set<RuntimeModelInstance>();
  const rootKey = recordCauses ? getTransactionRootKey(root) : 0;
  const outerKey = recordCauses && root.outer !== undefined ? getTransactionScopeKey(root.outer) : rootKey;
  const txOpId = recordCauses ? currentOrAllocatedOperationId() : 0;
  const reason = recordCauses ? currentInspectionReason() : undefined;
  const txCauseOwners = new Set<RuntimeModelInstance>();
  for (const subject of subjects) {
    const owner = mutableObserver.owner(subject) as RuntimeModelInstance;
    if (recordCauses) {
      const deferred = drainDeferredSubjectCauses(root, subject);
      if (owner.status === "active") {
        for (const cause of deferred) {
          if (cause.kind === "state-update" || cause.kind === "reducer-dispatch") {
            pushPendingCause(owner, { ...cause, deferredByTransactionKey: rootKey });
          } else {
            pushPendingCause(owner, cause);
          }
        }
        if (!txCauseOwners.has(owner)) {
          txCauseOwners.add(owner);
          pushPendingCause(owner, {
            kind: "transaction",
            operationId: txOpId,
            transactionKey: outerKey,
            rootTransactionKey: rootKey,
            role,
            ...(reason !== undefined ? { reason } : {}),
          });
        }
      }
    }
    if (owner.status === "active") owners.add(owner);
  }
  for (const owner of owners) scheduleModel(owner, false);
}

function rollbackTransactionScope(
  scope: RuntimeTransactionScope,
  reason: "explicit" | "exception" | "owner-disposed" = "explicit",
  error?: unknown,
): void {
  if (scope.status !== "started") return;
  if (scope === scope.root.outer) {
    rollbackTransactionRoot(scope.root, reason, error);
    return;
  }
  scope.status = "rolledback";
  mutableObserver.discardScopeWrites(scope.root, scope);
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    emitInspectionEvent({
      type: "transaction-rolledback",
      modelId: scope.owner.id,
      transactionKey: getTransactionScopeKey(scope),
      rootTransactionKey: getTransactionRootKey(scope.root),
      nested: true,
      reason,
      ...(error !== undefined ? { error } : {}),
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  mutableObserver.releaseLocks(scope.root, scope.locks);
  unregisterTransactionScope(scope);
}

function rollbackTransactionRoot(
  root: RuntimeTransactionRoot,
  reason: "explicit" | "exception" | "owner-disposed" = "explicit",
  error?: unknown,
): void {
  if (root.status !== "started") return;
  root.status = "rolledback";
  for (const scope of root.scopes) {
    if (scope.status === "started" || scope.status === "committed") scope.status = "rolledback";
    scope.wrote = false;
    unregisterTransactionScope(scope);
    retireOwnedTransactionScope(scope);
  }
  const locks = root.cells ?? noLockedCells;
  root.cells = undefined;
  let rbOpId = 0;
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers() && root.outer !== undefined) {
    const parentOperationId = currentOperationId();
    rbOpId = allocateOperationId();
    emitInspectionEvent({
      type: "transaction-rolledback",
      modelId: root.outer.owner.id,
      transactionKey: getTransactionScopeKey(root.outer),
      rootTransactionKey: getTransactionRootKey(root),
      nested: false,
      reason,
      ...(error !== undefined ? { error } : {}),
      operationId: rbOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  if (rbOpId !== 0) {
    withOperationFrame(rbOpId, root.outer?.owner.id, () => releaseEndedTransactionRoot(root, locks, "rollback-deferred"));
  } else {
    releaseEndedTransactionRoot(root, locks, "rollback-deferred");
  }
}

function releaseEndedTransactionRoot(
  root: RuntimeTransactionRoot,
  locks: readonly StateCell[],
  role: "unlock-deferred" | "rollback-deferred",
): void {
  mutableObserver.releaseRoot(root, locks);
  scheduleUnlockedUpdates(mutableObserver.releaseRootDeferred(root), root, role);
  if (__BEHAVON_INSPECTOR__) clearDeferredRootCauses(root);
}

function completeTransactionRoot(root: RuntimeTransactionRoot): void {
  root.status = "committed";
  for (const scope of root.scopes) {
    scope.wrote = false;
    unregisterTransactionScope(scope);
    retireOwnedTransactionScope(scope);
  }
  const locks = root.cells ?? noLockedCells;
  root.cells = undefined;
  releaseEndedTransactionRoot(root, locks, "unlock-deferred");
}

function rollbackTransactionRootsOwnedBy(instance: RuntimeModelInstance): void {
  // Only an instance that has called transaction.start can own a scope or a lock: start locks the
  // caller's own states and creates this key.
  const key = instance.transactionOwnerKey;
  if (key === undefined) return;
  const roots = new Set<RuntimeTransactionRoot>();
  for (const scope of key.open) {
    if (scope.root.status === "started") roots.add(scope.root);
  }
  for (const hook of instance.hooks) {
    if (hook.kind !== "state") continue;
    const root = mutableObserver.lockRoot(hook) as RuntimeTransactionRoot | undefined;
    if (root !== undefined) roots.add(root);
  }
  for (const root of roots) rollbackTransactionRoot(root, "owner-disposed");
}

function isThenable(value: unknown): boolean {
  return (
    (typeof value === "object" && value !== null) || typeof value === "function"
  ) && typeof (value as { then?: unknown }).then === "function";
}

function assertDependencyShape(
  context: EvaluationContext,
  api: "useMemo" | "useCallback" | "useEffect",
  expected: number | undefined,
  received: number | undefined,
): void {
  if (expected === undefined || received === undefined) {
    if (expected !== received) {
      throw new Error(
        `Behavon.${api} dependency shape changed in Model#${context.instance.id} at hook index ${context.hookIndex}: ` +
        `expected ${formatDependencyShape(expected)}, received ${formatDependencyShape(received)}`,
      );
    }
    return;
  }
  if (expected !== received) {
    throw new Error(
      `Behavon.${api} dependency shape changed in Model#${context.instance.id} at hook index ${context.hookIndex}: ` +
      `expected array(length ${expected}), received array(length ${received})`,
    );
  }
}

function formatDependencyShape(length: number | undefined): string {
  return length === undefined ? "omitted" : `array(length ${length})`;
}

function sameDependencies(previous: DependencyList, next: DependencyList): boolean {
  const length = previous.length;
  for (let index = 0; index < length; index += 1) {
    if (!Object.is(previous[index], next[index])) return false;
  }
  return true;
}

function assertNonEmptyName(name: unknown, subject: "endpoint"): asserts name is string {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error(`Behavon ${subject} name must be a non-empty string`);
  }
}

function assertEndpointName(name: unknown): asserts name is string {
  assertNonEmptyName(name, "endpoint");
  if (reservedEndpointNames.has(name)) {
    throw new Error(`Behavon endpoint name is reserved: ${name}`);
  }
}

function requireContext(hookName: string): EvaluationContext {
  if (currentContext === undefined) {
    throw new Error(`Behavon.${hookName} must be called while evaluating a Model`);
  }
  if (restrictedHookContext === currentContext) {
    throw new Error(
      `Behavon.${hookName} cannot be called inside ${restrictedHookBoundary} ` +
      `while evaluating Model#${currentContext.instance.id}`,
    );
  }
  return currentContext;
}

function invokeUserFunction<Value>(boundary: string, invoke: () => Value): Value {
  const context = currentContext;
  if (context === undefined) return invoke();
  const previousContext = restrictedHookContext;
  const previousBoundary = restrictedHookBoundary;
  restrictedHookContext = context;
  restrictedHookBoundary = boundary;
  try {
    return invoke();
  } finally {
    restrictedHookContext = previousContext;
    restrictedHookBoundary = previousBoundary;
  }
}

function assertSetterEvaluationOwner(
  api: "useState" | "useArrayState" | "useReducer" | "useModel",
  target: RuntimeModelInstance,
): void {
  const source = currentContext?.instance;
  if (source !== undefined && source !== target) {
    throw new Error(
      `Behavon.${api} setter for target Model#${target.id} cannot be called while evaluating source Model#${source.id}`,
    );
  }
}

const HOOK_SITE_STACK_MAX_LINES = 16;
// null marks a composite Hook's internal slot sharing the previous call site.
const modelHookStacks = __BEHAVON_INSPECTOR__
  ? new WeakMap<Function, (string | null | undefined)[] & { complete?: boolean }>()
  : undefined;
let skipNextHookSiteCapture = false;

function recordModelHookStack(modelFn: Function, hookIndex: number): void {
  let list = modelHookStacks!.get(modelFn);
  if (list === undefined) {
    list = [];
    modelHookStacks!.set(modelFn, list);
  }
  if (skipNextHookSiteCapture) {
    skipNextHookSiteCapture = false;
    list[hookIndex] = null;
    return;
  }
  if (list[hookIndex] !== undefined) return;
  const raw = new Error().stack;
  if (typeof raw === "string" && raw.length > 0) {
    list[hookIndex] = raw.split("\n", HOOK_SITE_STACK_MAX_LINES).join("\n");
  }
}

function shouldCaptureModelHookSites(modelFn: Function, expectedHookCount: number | undefined): boolean {
  const recorded = modelHookStacks!.get(modelFn);
  if (recorded === undefined) return true;
  if (expectedHookCount === undefined) return recorded.complete !== true;
  if (recorded.length < expectedHookCount) return true;
  for (let i = 0; i < expectedHookCount; i += 1) {
    if (recorded[i] === undefined) return true;
  }
  return false;
}

function activeHook(context: EvaluationContext, kind: HookCell["kind"]): HookCell | undefined {
  if (__BEHAVON_INSPECTOR__ && context.captureHookSites) {
    recordModelHookStack(context.instance.model, context.hookIndex);
  }
  const hook = context.baseHooks[context.hookIndex];
  if (hook !== undefined && hook.kind !== kind) {
    throw new Error(
      `Behavon hook order changed in Model#${context.instance.id}: expected ${hook.kind}, received ${kind}`,
    );
  }
  return hook;
}

function requestRenderPhaseUpdate(
  context: EvaluationContext,
  api: "useState" | "useLabelState" | "useArrayState" | "useReducer" | "useModel",
): void {
  context.renderPhaseUpdateRequested = true;
  if (context.attempt !== renderPhaseEvaluationLimit || context.renderPhaseUpdateCause !== undefined) return;
  context.renderPhaseUpdateCause = new Error(
    `Behavon.${api} ${api === "useReducer" ? "dispatch" : "setter"} was called while Model#${context.instance.id} was being evaluated`,
  );
}

function enqueueStateUpdate<Value>(
  owner: RuntimeModelInstance,
  cell: StateCell,
  update: StateUpdate<Value>,
): void {
  if (cell.label !== undefined && mutableObserver.lockRoot(cell) !== undefined) {
    const scope = currentTransactionScope;
    if (scope !== undefined && scope.root.status === "started") {
      if (!scopeLocksCell(scope, cell)) {
        throw new Error(
          "Behavon.useLabelState setter requires its StateId in the active transaction.start lock list",
        );
      }
      // One write path inside run keeps what get sees unambiguous.
      throw new Error(
        "Behavon.useLabelState setter cannot change a locked state inside transaction.run; use set from the run body",
      );
    }
    throw new Error(
      "Behavon.useLabelState setter cannot change a locked state while a transaction holds its lock; use set inside transaction.run",
    );
  }
  const context = currentContext;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  if (context === undefined && currentTransactionScope === undefined && !observing) {
    mutableObserver.enqueueExternal(cell, update);
    scheduleModel(owner, false);
    return;
  }
  const hookKind = cell.label === undefined ? "state" : "labelState";
  const stateIdPath = observing && cell.label !== undefined ? getStateIdentityPath(cell.label) : undefined;
  if (context?.instance === owner) {
    recordStateQueueBaseline(context, cell);
    mutableObserver.enqueue(cell, update);
    if (observing) {
      const hookIndex = findInspectionHookIndex(owner, cell);
      const parentOperationId = currentOperationId();
      const opId = allocateOperationId();
      const reason = currentInspectionReason();
      emitInspectionEvent({
        type: "state-enqueued",
        modelId: owner.id,
        hookIndex,
        hookKind,
        ...(stateIdPath !== undefined ? { stateIdPath } : {}),
        payload: update,
        disposition: "render-phase",
        operationId: opId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
      pushRenderPhaseCause(owner, {
        kind: "state-update",
        operationId: opId,
        modelId: owner.id,
        hookIndex,
        hookKind,
        ...(stateIdPath !== undefined ? { stateIdPath } : {}),
        renderPhase: true,
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    requestRenderPhaseUpdate(context, cell.label === undefined ? "useState" : "useLabelState");
    return;
  }
  const scope = currentTransactionScope;
  if (scope !== undefined && scope.root.status === "started") {
    if (cell.label === undefined) {
      if (__BEHAVON_DEVELOPMENT__ && !warnedPlainTransactionState.has(cell)) {
        warnedPlainTransactionState.add(cell);
        try {
          console.warn(
            "Behavon.useState setter called inside transaction.run is nontransactional. " +
            "Use Behavon.useLabelState and include its StateId in transaction.start.",
          );
        } catch {
          // A development diagnostic must not replace the setter result.
        }
      }
      mutableObserver.deferUntilRootEnd(scope.root, cell, update);
      if (observing) {
        const hookIndex = findInspectionHookIndex(owner, cell);
        const parentOperationId = currentOperationId();
        const opId = allocateOperationId();
        const rootKey = getTransactionRootKey(scope.root);
        const reason = currentInspectionReason();
        emitInspectionEvent({
          type: "state-enqueued",
          modelId: owner.id,
          hookIndex,
          hookKind: "state",
          payload: update,
          disposition: "deferred-transaction",
          deferredByTransactionKey: rootKey,
          operationId: opId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: attachContextCauses(),
        });
        recordDeferredSubjectCause(scope.root, cell, {
          kind: "state-update",
          operationId: opId,
          modelId: owner.id,
          hookIndex,
          hookKind: "state",
          deferredByTransactionKey: rootKey,
          ...(reason !== undefined ? { reason } : {}),
        });
      }
      return;
    }
    if (!scopeLocksCell(scope, cell)) {
      throw new Error(
        "Behavon.useLabelState setter requires its StateId in the active transaction.start lock list",
      );
    }
    // One write path inside run keeps what get sees unambiguous.
    throw new Error(
      "Behavon.useLabelState setter cannot change a locked state inside transaction.run; use set from the run body",
    );
  }
  mutableObserver.enqueueExternal(cell, update);
  if (observing) {
    const hookIndex = findInspectionHookIndex(owner, cell);
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const reason = currentInspectionReason();
    emitInspectionEvent({
      type: "state-enqueued",
      modelId: owner.id,
      hookIndex,
      hookKind,
      ...(stateIdPath !== undefined ? { stateIdPath } : {}),
      payload: update,
      disposition: "queued",
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    for (const ext of attachContextCauses()) pushPendingCause(owner, ext);
    pushPendingCause(owner, {
      kind: "state-update",
      operationId: opId,
      modelId: owner.id,
      hookIndex,
      hookKind,
      ...(stateIdPath !== undefined ? { stateIdPath } : {}),
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  scheduleModel(owner, false);
}

function enqueueReducerAction(
  owner: RuntimeModelInstance,
  cell: ReducerCell,
  action: ReducerActionArgs,
): void {
  requireOutsideRules();
  assertSetterEvaluationOwner("useReducer", owner);
  if (owner.status === "disposing" || owner.status === "disposed") return;
  const context = currentContext;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const hasAction = action.length > 0;
  const actionPayload = hasAction ? action[0] : undefined;
  if (context?.instance === owner) {
    recordStateQueueBaseline(context, cell);
    mutableObserver.enqueue(cell, action);
    if (observing) {
      const hookIndex = findInspectionHookIndex(owner, cell);
      const parentOperationId = currentOperationId();
      const opId = allocateOperationId();
      const reason = currentInspectionReason();
      emitInspectionEvent({
        type: "state-enqueued",
        modelId: owner.id,
        hookIndex,
        hookKind: "reducer",
        payload: actionPayload,
        disposition: "render-phase",
        operationId: opId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
      pushRenderPhaseCause(owner, {
        kind: "reducer-dispatch",
        operationId: opId,
        modelId: owner.id,
        hookIndex,
        ...(hasAction ? { action: actionPayload } : {}),
        hasAction,
        renderPhase: true,
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    requestRenderPhaseUpdate(context, "useReducer");
    return;
  }
  const scope = currentTransactionScope;
  if (scope !== undefined && scope.root.status === "started") {
    if (__BEHAVON_DEVELOPMENT__ && !warnedPlainTransactionReducer.has(cell)) {
      warnedPlainTransactionReducer.add(cell);
      try {
        console.warn(
          "Behavon.useReducer dispatch called inside transaction.run is nontransactional. " +
          "The action is deferred until the transaction root ends.",
        );
      } catch {
        // A development diagnostic must not replace the dispatch result.
      }
    }
    mutableObserver.deferUntilRootEnd(scope.root, cell, action);
    if (observing) {
      const hookIndex = findInspectionHookIndex(owner, cell);
      const parentOperationId = currentOperationId();
      const opId = allocateOperationId();
      const rootKey = getTransactionRootKey(scope.root);
      const reason = currentInspectionReason();
      emitInspectionEvent({
        type: "state-enqueued",
        modelId: owner.id,
        hookIndex,
        hookKind: "reducer",
        payload: actionPayload,
        disposition: "deferred-transaction",
        deferredByTransactionKey: rootKey,
        operationId: opId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
      recordDeferredSubjectCause(scope.root, cell, {
        kind: "reducer-dispatch",
        operationId: opId,
        modelId: owner.id,
        hookIndex,
        ...(hasAction ? { action: actionPayload } : {}),
        hasAction,
        deferredByTransactionKey: rootKey,
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    return;
  }
  mutableObserver.enqueueExternal(cell, action);
  if (observing) {
    const hookIndex = findInspectionHookIndex(owner, cell);
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const reason = currentInspectionReason();
    emitInspectionEvent({
      type: "state-enqueued",
      modelId: owner.id,
      hookIndex,
      hookKind: "reducer",
      payload: actionPayload,
      disposition: "queued",
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    for (const ext of attachContextCauses()) pushPendingCause(owner, ext);
    pushPendingCause(owner, {
      kind: "reducer-dispatch",
      operationId: opId,
      modelId: owner.id,
      hookIndex,
      ...(hasAction ? { action: actionPayload } : {}),
      hasAction,
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  scheduleModel(owner, false);
}

function enqueueArrayStateUpdate(
  owner: RuntimeModelInstance,
  cell: ArrayStateCell,
  entry: ArrayStateQueueEntry,
): void {
  requireOutsideRules();
  assertSetterEvaluationOwner("useArrayState", owner);
  if (owner.status === "disposing" || owner.status === "disposed") return;
  const context = currentContext;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  if (context?.instance === owner) {
    recordStateQueueBaseline(context, cell);
    mutableObserver.enqueue(cell, entry);
    if (observing) {
      const hookIndex = findInspectionHookIndex(owner, cell);
      const parentOperationId = currentOperationId();
      const opId = allocateOperationId();
      const reason = currentInspectionReason();
      emitInspectionEvent({
        type: "state-enqueued",
        modelId: owner.id,
        hookIndex,
        hookKind: "arrayState",
        arrayPath: entry.path,
        payload: entry.update,
        disposition: "render-phase",
        operationId: opId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
      pushRenderPhaseCause(owner, {
        kind: "state-update",
        operationId: opId,
        modelId: owner.id,
        hookIndex,
        hookKind: "arrayState",
        arrayPath: entry.path,
        renderPhase: true,
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    requestRenderPhaseUpdate(context, "useArrayState");
    return;
  }
  const scope = currentTransactionScope;
  if (scope !== undefined && scope.root.status === "started") {
    if (__BEHAVON_DEVELOPMENT__ && !warnedPlainTransactionArrayState.has(cell)) {
      warnedPlainTransactionArrayState.add(cell);
      try {
        console.warn(
          "Behavon.useArrayState setter called inside transaction.run is nontransactional. " +
          "The update is deferred until the transaction root ends.",
        );
      } catch {
        // A development diagnostic must not replace the setter result.
      }
    }
    mutableObserver.deferUntilRootEnd(scope.root, cell, entry);
    if (observing) {
      const hookIndex = findInspectionHookIndex(owner, cell);
      const parentOperationId = currentOperationId();
      const opId = allocateOperationId();
      const rootKey = getTransactionRootKey(scope.root);
      const reason = currentInspectionReason();
      emitInspectionEvent({
        type: "state-enqueued",
        modelId: owner.id,
        hookIndex,
        hookKind: "arrayState",
        arrayPath: entry.path,
        payload: entry.update,
        disposition: "deferred-transaction",
        deferredByTransactionKey: rootKey,
        operationId: opId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
      recordDeferredSubjectCause(scope.root, cell, {
        kind: "state-update",
        operationId: opId,
        modelId: owner.id,
        hookIndex,
        hookKind: "arrayState",
        arrayPath: entry.path,
        deferredByTransactionKey: rootKey,
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    return;
  }
  mutableObserver.enqueueExternal(cell, entry);
  if (observing) {
    const hookIndex = findInspectionHookIndex(owner, cell);
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const reason = currentInspectionReason();
    emitInspectionEvent({
      type: "state-enqueued",
      modelId: owner.id,
      hookIndex,
      hookKind: "arrayState",
      arrayPath: entry.path,
      payload: entry.update,
      disposition: "queued",
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    for (const ext of attachContextCauses()) pushPendingCause(owner, ext);
    pushPendingCause(owner, {
      kind: "state-update",
      operationId: opId,
      modelId: owner.id,
      hookIndex,
      hookKind: "arrayState",
      arrayPath: entry.path,
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  scheduleModel(owner, false);
}

function createRetainedOperationTarget<Target extends RetainedOperationTarget>(
  owner: RuntimeModelInstance,
  target: Target,
): Target {
  (owner.retainedOperationTargets ??= new Set()).add(target);
  return target;
}

const DISPOSED_ACCESS_STACK_CAPTURES = 3;
const DISPOSED_ACCESS_STACK_FRAMES = 8;

function disposedAccessRecordOf(
  owner: RuntimeModelInstance,
  cell: StateCell | ReducerCell | ArrayStateCell,
  hookIndex = owner.hooks.indexOf(cell),
): DisposedAccessRecord {
  const meta = getInstanceInspectionMeta(owner);
  return {
    modelName: meta?.modelName ?? (owner.model.name || "AnonymousModel"),
    hookIndex,
    api: cell.kind === "state"
      ? (cell.label === undefined ? "useState" : "useLabelState")
      : cell.kind === "reducer" ? "useReducer" : "useArrayState",
    accessCount: 0,
  };
}

/** Reports a call the runtime is about to drop because its Model is disposing or disposed. */
function reportDisposedAccess(target: StateOperationTarget | ReducerOperationTarget | ArrayStateOperationTarget): void {
  if (!isDisposedAccessTrackingEnabled()) return;
  const owner = target.owner;
  const cell = target.cell;
  const record = target.disposedAccess ?? (cell !== undefined ? disposedAccessRecordOf(owner, cell) : undefined);
  if (record === undefined) return;
  target.disposedAccess = record;
  record.accessCount += 1;
  const count = record.accessCount;
  // A timer that keeps calling a dead handle would fill the buffer: report the first calls,
  // then only every power of two, each with the running count.
  if (count > DISPOSED_ACCESS_STACK_CAPTURES && (count & (count - 1)) !== 0) return;
  const callerStack = count <= DISPOSED_ACCESS_STACK_CAPTURES
    ? new Error().stack?.split("\n").slice(1, 1 + DISPOSED_ACCESS_STACK_FRAMES).map((line) => line.trim()).join("\n")
    : undefined;
  const parentOperationId = currentOperationId();
  emitInspectionEvent({
    type: "disposed-access",
    modelId: owner.id,
    modelName: record.modelName,
    api: record.api,
    hookIndex: record.hookIndex,
    phase: owner.status === "disposing" ? "disposing" : "disposed",
    accessCount: count,
    ...(callerStack !== undefined && callerStack !== "" ? { callerStack } : {}),
    operationId: allocateOperationId(),
    ...(parentOperationId !== undefined ? { parentOperationId } : {}),
    causes: attachContextCauses(),
  });
}

function isDroppingOwner(owner: RuntimeModelInstance): boolean {
  return owner.status === "disposing" || owner.status === "disposed";
}

function invokeRetainedModelUpdate<Value>(
  api: "useState",
  target: StateOperationTarget,
  update: StateUpdate<Value>,
): void {
  requireOutsideRules();
  assertSetterEvaluationOwner(api, target.owner);
  const cell = target.cell;
  if (cell === undefined || isDroppingOwner(target.owner)) {
    if (__BEHAVON_INSPECTOR__) reportDisposedAccess(target);
    return;
  }
  enqueueStateUpdate(target.owner, cell, update);
}

function invokeRetainedReducerDispatch(
  target: ReducerOperationTarget,
  action: ReducerActionArgs,
): void {
  requireOutsideRules();
  assertSetterEvaluationOwner("useReducer", target.owner);
  const cell = target.cell;
  if (cell === undefined || isDroppingOwner(target.owner)) {
    if (__BEHAVON_INSPECTOR__) reportDisposedAccess(target);
    return;
  }
  enqueueReducerAction(target.owner, cell, action);
}

function invokeRetainedArrayStateUpdate(
  target: ArrayStateOperationTarget,
  entry: ArrayStateQueueEntry,
): void {
  requireOutsideRules();
  assertSetterEvaluationOwner("useArrayState", target.owner);
  const cell = target.cell;
  if (cell === undefined || isDroppingOwner(target.owner)) {
    if (__BEHAVON_INSPECTOR__) reportDisposedAccess(target);
    return;
  }
  enqueueArrayStateUpdate(target.owner, cell, entry);
}

function requireLiveMutableCell(target: MutableOperationTarget): MutableCell {
  const cell = target.cell;
  if (cell === undefined) {
    throw new Error("Behavon.useMutable handle requires a live Model instance");
  }
  return cell;
}

function invokeMutableUpdate<State>(
  target: MutableOperationTarget,
  update: StateUpdate<State>,
): void {
  requireOutsideRules();
  const cell = requireLiveMutableCell(target);
  const previous = cell.value as State;
  const next = typeof update === "function"
    ? invokeUserFunction(
        "useMutable functional updater",
        () => (update as (value: State) => State)(previous),
      )
    : update;
  cell.value = next;
}

function scrubRetainedOperationTargets(instance: RuntimeModelInstance): void {
  if (instance.retainedOperationTargets === undefined) return;
  let hookIndexes: Map<HookCell, number> | undefined;
  for (const target of instance.retainedOperationTargets) {
    if (target.kind === "resourceController") {
      target.cell = undefined;
      target.owner = undefined;
      target.cleanupWindow = false;
    }
    else if (target.kind === "future" || target.kind === "machineController") {
      target.cell = undefined;
      target.owner = undefined;
    }
    else {
      if (
        (target.kind === "stateSetter" || target.kind === "reducerDispatch" || target.kind === "arrayStateSetter") &&
        target.cell !== undefined
      ) {
        // Keep what a later disposed-access event reports; the owner is already retained by the target.
        if (__BEHAVON_INSPECTOR__ && target.disposedAccess === undefined) {
          hookIndexes ??= new Map(instance.hooks.map((hook, index) => [hook, index]));
          target.disposedAccess = disposedAccessRecordOf(instance, target.cell, hookIndexes.get(target.cell) ?? -1);
        }
        mutableObserver.release(target.cell);
      }
      target.cell = undefined;
    }
  }
  instance.retainedOperationTargets.clear();
}

function createModelRelation(observerModelId: number): ModelInputOperationTarget {
  const relation: ModelInputOperationTarget = {
    kind: "modelInputSetter",
    setter: (update) => invokeModelInputUpdate(relation, update),
    status: "pending",
    instance: undefined,
  };
  registerRetainedOperationForTests(relation.setter, relation);
  if (__BEHAVON_INSPECTOR__) registerModelRelationOwner(relation, observerModelId);
  return relation;
}

// Keeps a released target out of other parents' reach; see heldModelTargets.
function holdReleasedModelTarget(target: RuntimeModelInstance, cell: ModelObservationCell): void {
  if (target.status === "disposing" || target.status === "disposed") return;
  heldModelTargets.set(target, cell);
}

// Runs after the observing Model's cleanup: from here the relation's setter throws.
function endModelRelation(relation: ModelInputOperationTarget, cell: ModelObservationCell): void {
  const target = relation.instance;
  relation.status = "ended";
  relation.instance = undefined;
  if (target !== undefined && !flushing && heldModelTargets.get(target) === cell) {
    heldModelTargets.delete(target);
  }
}

function endModelRelations(cells: readonly ModelObservationCell[]): void {
  for (const cell of cells) endModelRelation(cell.relation, cell);
}

function invokeModelInputUpdate(
  target: ModelInputOperationTarget,
  update: StateUpdate<unknown>,
): void {
  requireOutsideRules();
  if (target.status === "pending") {
    throw new Error(
      "Behavon.useModel input setter is not bound: the evaluation that returned it has not been committed",
    );
  }
  if (target.status === "ended") {
    throw new Error(
      "Behavon.useModel input setter is not bound: the Model that received it no longer observes that instance",
    );
  }
  const instance = target.instance;
  if (instance === undefined || instance.status === "disposing" || instance.status === "disposed") {
    throw new Error("Behavon.useModel input setter requires a live Model instance");
  }
  assertSetterEvaluationOwner("useModel", instance);
  const context = currentContext;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const sourceModelId = observing
    ? (getModelRelationOwner(target) ?? currentManagedOwner?.id)
    : undefined;
  if (context?.instance === instance) {
    recordInputQueueBaseline(context, instance.inputQueue);
    instance.inputQueue.push(update);
    if (observing) {
      const parentOperationId = currentOperationId();
      const opId = allocateOperationId();
      const reason = currentInspectionReason();
      emitInspectionEvent({
        type: "input-enqueued",
        modelId: instance.id,
        payload: update,
        disposition: "render-phase",
        ...(sourceModelId !== undefined ? { sourceModelId } : {}),
        operationId: opId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
      pushRenderPhaseCause(instance, {
        kind: "input-change",
        operationId: opId,
        modelId: instance.id,
        ...(sourceModelId !== undefined ? { sourceModelId } : {}),
        renderPhase: true,
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    requestRenderPhaseUpdate(context, "useModel");
    return;
  }
  instance.inputQueue.push(update);
  if (observing) {
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const reason = currentInspectionReason();
    emitInspectionEvent({
      type: "input-enqueued",
      modelId: instance.id,
      payload: update,
      disposition: "queued",
      ...(sourceModelId !== undefined ? { sourceModelId } : {}),
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    for (const ext of attachContextCauses()) pushPendingCause(instance, ext);
    pushPendingCause(instance, {
      kind: "input-change",
      operationId: opId,
      modelId: instance.id,
      ...(sourceModelId !== undefined ? { sourceModelId } : {}),
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  scheduleModel(instance, false);
}

function recordInputQueueBaseline(
  context: EvaluationContext,
  queue: AnyUpdateQueue,
): void {
  const baselines = (context.transaction.inputQueueBaselines ??= new Map());
  if (!baselines.has(queue)) {
    baselines.set(queue, queue.length);
  }
}

function recordStateQueueBaseline(
  context: EvaluationContext,
  cell: MutableStateSubject,
): void {
  const baselines = (context.transaction.stateQueueBaselines ??= new Map());
  if (!baselines.has(cell)) {
    baselines.set(cell, mutableObserver.queuedUpdateCount(cell));
  }
}

function discardInputQueueSuffixes(baselines: ReadonlyMap<AnyUpdateQueue, number>): void {
  for (const [queue, baseline] of baselines) {
    if (queue.length > baseline) queue.splice(baseline);
  }
}

function discardStateQueueSuffixes(baselines: ReadonlyMap<MutableStateSubject, number>): void {
  for (const [cell, baseline] of baselines) {
    mutableObserver.discardSuffix(cell, baseline);
  }
}

// Applies queue[start] to queue[end - 1] without copying them. While a Model is being
// evaluated its queues only grow: entries are removed by commit, abort and same-value discard,
// and those run from the flush microtask, createModel and transaction.commit, none of which
// can start during an evaluation. An updater that enqueues more leaves this range as it was.
function applyQueuedUpdates<Value>(
  value: Value,
  queue: readonly StateUpdate<Value>[],
  start: number,
  end: number,
  boundary: "useState functional updater" | "useModel input functional updater",
): Value {
  let next = value;
  for (let index = start; index < end; index += 1) {
    const update = queue[index] as StateUpdate<Value>;
    next = typeof update === "function"
      ? invokeUserFunction(boundary, () => (update as (previous: Value) => Value)(next))
      : update;
  }
  return next;
}

function applyUpdates<Value>(
  value: Value,
  queue: readonly StateUpdate<Value>[],
  boundary: "useState functional updater" | "useModel input functional updater",
): Value {
  let next = value;
  for (const update of queue) {
    next = typeof update === "function"
      ? invokeUserFunction(boundary, () => (update as (previous: Value) => Value)(next))
      : update;
  }
  return next;
}

function scheduleModel(instance: RuntimeModelInstance, independentActivationRequired: boolean): void {
  if (instance.status === "disposed" || instance.status === "disposing") return;
  const alreadyScheduled = instance.scheduled;
  instance.scheduled = true;
  if (independentActivationRequired) instance.independentActivationRequired = true;
  // scheduled is true only while the instance is in the sole slot or the set:
  // this is the one place that sets it, and every removal clears it.
  if (!alreadyScheduled) addScheduledModel(instance);
  if (!alreadyScheduled && __BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    emitInspectionEvent({
      type: "model-scheduled",
      modelId: instance.id,
      independentActivationRequired: instance.independentActivationRequired,
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  if (instance.status === "constructing" || instance.evaluating || dispatchDepth > 0 || flushing) return;
  queueFlush();
}

function queueFlush(): void {
  if (flushQueued) return;
  flushQueued = true;
  queueMicrotask(() => {
    flushQueued = false;
    try {
      flushScheduledModels();
    } catch (error: unknown) {
      // No caller can receive a scheduled reevaluation failure.
      reportUncaughtError(error);
    }
  });
}

function flushScheduledModels(): void {
  if (flushing) return;
  flushing = true;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const flushOpId = observing ? allocateOperationId() : 0;
  const flushStart = observing ? inspectionNow() : 0;
  if (observing) {
    const parentOperationId = currentOperationId();
    emitInspectionEvent({
      type: "flush-started",
      scheduledCount: scheduledModelCount(),
      operationId: flushOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: [],
    });
  }
  const runFlushLoop = (): void => {
    while (true) {
      const instance = dequeueScheduledModel();
      if (instance === undefined) break;
      instance.scheduled = false;
      const independentActivationRequired = instance.independentActivationRequired;
      instance.independentActivationRequired = false;
      if (instance.status !== "active") continue;
      const transaction = createTransaction();
      try {
        try {
          prepareModel(instance, instance.input, transaction);
          assertTransactionOwnersCommittable(transaction);
          if (!independentActivationRequired && isSameValueUpdateTransaction(transaction)) {
            if (__BEHAVON_INSPECTOR__) completeTransactionEvaluations(transaction, "discard");
            consumeSameValueUpdatePrefixes(transaction);
            abortTransaction(transaction);
          } else {
            // The owner check above still holds: the same-value test reads values only.
            commitTransaction(transaction, undefined, true);
          }
        } catch (error: unknown) {
          const evaluationFailure = transaction.phase === "evaluating";
          if (__BEHAVON_INSPECTOR__) completeTransactionEvaluations(transaction, "error", error);
          abortTransaction(transaction);
          if (!evaluationFailure) throw error;
          terminateModel(transaction.failureOwner ?? instance, error);
          throw error;
        }
      } finally {
        finalizeEvaluationTransaction(transaction);
      }
    }
  };
  try {
    if (observing) withOperationFrame(flushOpId, undefined, runFlushLoop);
    else runFlushLoop();
  } finally {
    if (observing) {
      emitInspectionEvent({
        type: "flush-completed",
        durationMs: Math.max(0, inspectionNow() - flushStart),
        operationId: flushOpId,
        causes: [],
      });
    }
    flushing = false;
    if (heldModelTargets.size > 0) heldModelTargets.clear();
    if (hasScheduledModels()) queueFlush();
  }
}

function terminateModel(instance: RuntimeModelInstance, error: unknown): void {
  instance.terminalError = error;
  instance.hasTerminalError = true;
  try {
    disposeInstance(instance, false);
  } catch {
    // The Model evaluation failure remains authoritative over terminal cleanup failures.
  }
}

function createTransaction(): EvaluationTransaction {
  return {
    drafts: undefined,
    soleInstance: undefined,
    soleDraft: undefined,
    order: undefined,
    // Reserve the lazy fields so first use keeps the same transaction shape.
    newInstances: undefined,
    provisionalSnapshots: undefined,
    provisionalResources: undefined,
    provisionalFutures: undefined,
    provisionalMachines: undefined,
    inputQueueBaselines: undefined,
    stateQueueBaselines: undefined,
    deferredFinalizations: undefined,
    failureOwner: undefined,
    phase: "evaluating",
  };
}

// Shared, never mutated: stands in for an empty checkpoint or an empty first-attempt view.
const emptySet: ReadonlySet<never> = new Set<never>();
const emptyMap: ReadonlyMap<never, never> = new Map<never, never>();

function draftOf(transaction: EvaluationTransaction, instance: RuntimeModelInstance): ModelDraft | undefined {
  return transaction.soleInstance === instance ? transaction.soleDraft : transaction.drafts?.get(instance);
}

function setDraft(transaction: EvaluationTransaction, instance: RuntimeModelInstance, draft: ModelDraft): void {
  if (transaction.drafts !== undefined) {
    transaction.drafts.set(instance, draft);
  } else if (transaction.soleInstance === undefined || transaction.soleInstance === instance) {
    transaction.soleInstance = instance;
    transaction.soleDraft = draft;
  } else {
    transaction.drafts = new Map([[transaction.soleInstance, transaction.soleDraft as ModelDraft], [instance, draft]]);
    transaction.soleInstance = undefined;
    transaction.soleDraft = undefined;
  }
}

function deleteDraft(transaction: EvaluationTransaction, instance: RuntimeModelInstance): void {
  if (transaction.drafts !== undefined) {
    transaction.drafts.delete(instance);
  } else if (transaction.soleInstance === instance) {
    transaction.soleInstance = undefined;
    transaction.soleDraft = undefined;
  }
}

function deferredFinalizationsOf(transaction: EvaluationTransaction): Set<RuntimeModelInstance> {
  return transaction.deferredFinalizations ??= new Set();
}

function recordTransactionDraft(
  transaction: EvaluationTransaction,
  instance: RuntimeModelInstance,
  draft: ModelDraft,
): void {
  if (transaction.order !== undefined) {
    transaction.order.push(draft);
    setDraft(transaction, instance, draft);
    return;
  }
  if (transaction.soleDraft === undefined && transaction.drafts === undefined) {
    transaction.soleInstance = instance;
    transaction.soleDraft = draft;
    return;
  }
  transaction.order = transaction.soleDraft !== undefined ? [transaction.soleDraft, draft] : [draft];
  setDraft(transaction, instance, draft);
}

function transactionDraftAt(transaction: EvaluationTransaction, index: number): ModelDraft | undefined {
  return transaction.order !== undefined
    ? transaction.order[index]
    : index === 0 ? transaction.soleDraft : undefined;
}

function isSameValueUpdateTransaction(transaction: EvaluationTransaction): boolean {
  if (transaction.order === undefined) {
    return transaction.soleDraft !== undefined && transaction.soleDraft.updateState === "same";
  }
  let hasUpdate = false;
  for (const draft of transaction.order) {
    if (draft.updateState === "changed") return false;
    if (draft.updateState === "same") hasUpdate = true;
  }
  return hasUpdate;
}

function consumeDraftSameValueUpdatePrefixes(draft: ModelDraft): void {
  if (draft.inputConsumed > 0) draft.instance.inputQueue.splice(0, draft.inputConsumed);
  for (const hook of draft.hooks) {
    if ((hook.kind === "state" || hook.kind === "reducer" || hook.kind === "arrayState") && hook.consumed > 0) {
      mutableObserver.consumePrefix(hook.cell, hook.consumed);
    }
  }
}

function consumeSameValueUpdatePrefixes(transaction: EvaluationTransaction): void {
  if (transaction.order === undefined) {
    if (transaction.soleDraft !== undefined) consumeDraftSameValueUpdatePrefixes(transaction.soleDraft);
    return;
  }
  for (const draft of transaction.order) {
    consumeDraftSameValueUpdatePrefixes(draft);
  }
}

// Sets overwritten drafts back to what their cells hold. Called for drafts dropped without a commit.
function releaseDraftContent(hooks: readonly DraftHook[]): void {
  for (const hook of hooks) {
    switch (hook.kind) {
      case "state":
      case "reducer":
        hook.value = hook.cell.value;
        hook.consumed = 0;
        break;
      case "memo":
        delete hook.commitRules;
        hook.value = hook.cell.value;
        hook.dependencies = hook.cell.dependencies;
        break;
      case "callback":
        hook.version = hook.cell.version;
        hook.dependencies = hook.cell.dependencies;
        break;
      case "arrayState":
        hook.value = hook.cell.value;
        hook.consumed = 0;
        hook.touched = undefined;
        hook.marks = undefined;
        break;
      case "resource":
        hook.input = hook.cell.input;
        break;
      case "future":
        hook.factory = hook.cell.factory;
        hook.snapshot = hook.cell.snapshot;
        hook.transitionVersion = undefined;
        break;
      case "usePort":
        hook.target = hook.cell.target;
        break;
      default:
        break;
    }
  }
}

function abortTransaction(transaction: EvaluationTransaction): void {
  if (transaction.phase === "evaluating") {
    if (transaction.inputQueueBaselines !== undefined) {
      discardInputQueueSuffixes(transaction.inputQueueBaselines);
    }
    if (transaction.stateQueueBaselines !== undefined) {
      discardStateQueueSuffixes(transaction.stateQueueBaselines);
    }
  }
  let orderIndex = 0;
  while (true) {
    const draft = transactionDraftAt(transaction, orderIndex++);
    if (draft === undefined) break;
    if (transaction.phase === "evaluating") releaseDraftContent(draft.hooks);
    for (const hook of draft.hooks) {
      if (hook.kind === "connect" && hook.cell.record.status === "provisional") {
        invalidateConnection(hook.cell.record, "invalid");
      }
    }
  }
  if (transaction.provisionalSnapshots !== undefined) {
    for (const lease of transaction.provisionalSnapshots) {
      if (lease.status !== "provisional") continue;
      lease.status = "released";
      abortSnapshotOwner(lease.family);
    }
    transaction.provisionalSnapshots.clear();
  }
  if (transaction.provisionalResources !== undefined) {
    for (const resource of transaction.provisionalResources) disposeResourceCell(resource);
    transaction.provisionalResources.clear();
  }
  if (transaction.provisionalFutures !== undefined) {
    for (const future of transaction.provisionalFutures) disposeFutureCell(future);
    transaction.provisionalFutures.clear();
  }
  if (transaction.provisionalMachines !== undefined) {
    for (const machine of transaction.provisionalMachines) disposeMachineCell(machine);
    transaction.provisionalMachines.clear();
  }
  if (transaction.newInstances !== undefined) {
    for (const instance of transaction.newInstances) {
      if (instance.status !== "constructing" && instance.status !== "active") continue;
      try {
        disposeInstance(instance, false, deferredFinalizationsOf(transaction));
      } catch {
        // Transaction abort preserves the error that caused the abort.
      }
    }
  }
}

function finalizeEvaluationTransaction(transaction: EvaluationTransaction): void {
  if (transaction.deferredFinalizations === undefined) return;
  for (const instance of transaction.deferredFinalizations) finalizeDisposedInstance(instance);
  transaction.deferredFinalizations.clear();
}

// Shared only before commit and after release. Never mutate these maps in place:
// registration writes to draft maps and commit replaces the instance fields.
const emptyModelMembers = new Map<string, never>();

function createModelInstance(model: UnknownModel, input: unknown, transaction: EvaluationTransaction): RuntimeModelInstance {
  const disposeFunction = () => disposeInstance(instance, true);
  const instance: RuntimeModelInstance = {
    id: nextModelId++,
    model,
    callbackProvenance: Object.freeze({}),
    status: "constructing" as Lifecycle,
    input,
    output: undefined,
    inputQueue: [],
    // Reserve both lazy Set fields so first use keeps the same instance shape.
    observers: undefined,
    terminalError: undefined,
    hasTerminalError: false,
    hooks: [],
    endpoints: emptyModelMembers,
    exports: emptyModelMembers,
    committedPortLayout: undefined,
    // Reserve the field so first registration preserves the instance shape.
    endpointCache: undefined,
    disposeFunction,
    scheduled: false,
    independentActivationRequired: false,
    evaluating: false,
    retainedOperationTargets: undefined,
    outboundConnections: undefined,
    inboundConnections: null,
    transactionOwnerKey: undefined,
    ref: undefined as unknown as AnyModelRef,
    // Reserve the lazy field before the first usePort.
    dependencyProxy: undefined,
  };
  const ref = createRefProxy(instance);
  (instance as { ref: AnyModelRef }).ref = ref;
  if (__BEHAVON_INSPECTOR__) onInspectionModelCreated(instance, instance.id, model, input);
  notifyModelInstanceCreationForTests(ref as object);
  (transaction.newInstances ??= new Set()).add(instance);
  return instance;
}

function finalizeDisposedInstance(instance: RuntimeModelInstance): void {
  if (__BEHAVON_INSPECTOR__) {
    onInspectionModelFinalizing(instance, instance.id, instance.hasTerminalError, instance.terminalError);
  }
  instance.status = "disposed";
  if (instance.transactionOwnerKey !== undefined) instance.transactionOwnerKey.disposed = true;
  scrubRetainedOperationTargets(instance);
  instance.model = disposedModel;
  instance.input = undefined;
  instance.output = undefined;
  instance.inputQueue.splice(0, instance.inputQueue.length);
  instance.observers?.clear();
  if (__BEHAVON_INSPECTOR__) {
    for (let index = 0; index < instance.hooks.length; index += 1) {
      const hook = instance.hooks[index]!;
      if (hook.kind === "future") hook.disposedHookIndex = index;
    }
  }
  instance.hooks = [];
  instance.endpoints = emptyModelMembers;
  instance.exports = emptyModelMembers;
  instance.committedPortLayout = undefined;
  instance.endpointCache?.clear();
  instance.outboundConnections?.clear();
  instance.scheduled = false;
  instance.independentActivationRequired = false;
  instance.evaluating = false;
}

function createRefProxy(instance: RuntimeModelInstance): AnyModelRef {
  const target = Object.create(null) as object;
  const proxy = new Proxy(target, {
    get(_target, property) {
      if (property === "dispose") return instance.disposeFunction;
      if (property === "then" || property === "toJSON" || property === "constructor") return undefined;
      if (property === Symbol.toStringTag) return "BehavonModelRef";
      if (property === inspectionSymbol) return undefined;
      if (typeof property === "symbol") return undefined;
      const exports = exportView(instance);
      if (exports.has(property)) {
        requireLiveInstance(instance, `public export lookup '${property}'`);
        return exports.get(property);
      }
      assertSignalExported(instance, property);
      return getEndpointHandle(instance, property).callable;
    },
  }) as AnyModelRef;
  registerInterfaceTarget(proxy as object, instance);
  return proxy;
}

function createDependencyProxy(instance: RuntimeModelInstance): DependencyProxy {
  const target = Object.create(null) as object;
  const proxy = new Proxy(target, {
    get(_target, property) {
      if (property === "then" || property === "toJSON" || property === "constructor") return undefined;
      if (property === Symbol.toStringTag) return "BehavonDependencyProxy";
      if (property === inspectionSymbol) return undefined;
      if (typeof property === "symbol") return undefined;
      const exports = exportView(instance);
      if (exports.has(property)) {
        requireLiveInstance(instance, `dependency export lookup '${property}'`);
        return exports.get(property);
      }
      // A same-name Slot stays connectable; its Signal part cannot be invoked from here.
      if ((endpointView(instance).get(property)?.slots.length ?? 0) === 0) {
        assertSignalExported(instance, property);
      }
      return getEndpointHandle(instance, property, "endpoint").callable;
    },
  }) as DependencyProxy;
  registerInterfaceTarget(proxy as object, instance);
  return proxy;
}

// Outside a Model, a Signal is reachable only after useExport opened it.
function assertSignalExported(instance: RuntimeModelInstance, name: string): void {
  if ((endpointView(instance).get(name)?.signals.length ?? 0) > 0) {
    throw new Error(`Behavon Model#${instance.id} Signal '${name}' is not exported`);
  }
}

function endpointView(instance: RuntimeModelInstance): Map<string, EndpointRecord> {
  const provisional = (currentContext === undefined ? undefined : draftOf(currentContext.transaction, instance));
  if (provisional === undefined) return instance.endpoints;
  return provisional.endpoints ?? materializePortDraft(provisional).endpoints;
}

function exportView(instance: RuntimeModelInstance): Map<string, unknown> {
  const provisional = (currentContext === undefined ? undefined : draftOf(currentContext.transaction, instance));
  if (provisional === undefined) return instance.exports;
  return provisional.exports ?? materializePortDraft(provisional).exports;
}

function requireLiveInstance(instance: RuntimeModelInstance, operation: string): void {
  const provisional = currentContext !== undefined && draftOf(currentContext.transaction, instance) !== undefined;
  if ((instance.status !== "active" && !provisional) || instance.status === "disposing" || instance.status === "disposed") {
    throw new Error(`Behavon Model#${instance.id} is disposed during ${operation}`);
  }
}

function getEndpointHandle(
  instance: RuntimeModelInstance,
  name: string,
  role: EndpointHandle["role"] = "signal",
): EndpointHandle {
  requireLiveInstance(instance, `endpoint lookup '${name}'`);
  if (!endpointView(instance).has(name)) {
    throw new Error(`Behavon Model#${instance.id} has no endpoint '${name}'`);
  }
  const cacheKey = `${role}:${name}`;
  const cached = instance.endpointCache?.get(cacheKey);
  if (cached !== undefined) return endpointHandleRecords.get(cached) as EndpointHandle;
  const callable: UnknownCallback = (...args: unknown[]) => {
    if (role === "signal") return dispatchSignal(instance, name, args);
    if (role === "slot") return dispatchSlot(instance, name, args);
    // "endpoint" handles come from usePort for names that were not exported.
    assertSignalExported(instance, name);
    return dispatchSignal(instance, name, args);
  };
  const handle = { model: instance, name, role, callable };
  (instance.endpointCache ??= new Map()).set(cacheKey, callable);
  endpointHandleRecords.set(callable, handle);
  return handle;
}

function invokeRaw(version: CallbackVersion, args: unknown[], receiver: unknown = undefined): unknown {
  const previousOwner = currentManagedOwner;
  currentManagedOwner = version.owner;
  try {
    return invokeUserFunction(
      "managed callback body",
      () => Reflect.apply(version.callback, receiver, args),
    );
  } finally {
    currentManagedOwner = previousOwner;
  }
}

function invokeEndpointRaw(
  owner: RuntimeModelInstance,
  version: CallbackVersion,
  operation: string,
  args: unknown[],
): unknown {
  requireLiveInstance(owner, operation);
  return invokeRaw(version, args);
}

function stripInboundMeta(args: unknown[]): unknown[] {
  if (args.length === 0) return args;
  const last = args[args.length - 1];
  if (typeof last === "object" && last !== null && connectionMetaRecords.has(last)) {
    return args.slice(0, -1);
  }
  return args;
}

function invokeManaged(version: CallbackVersion, receiver: unknown, args: unknown[]): unknown {
  let result: unknown;
  let failure: unknown;
  let failed = false;
  dispatchDepth += 1;
  try {
    result = invokeRaw(version, args, receiver);
  } catch (error: unknown) {
    failed = true;
    failure = error;
  } finally {
    dispatchDepth -= 1;
    if (dispatchDepth === 0 && hasScheduledModels()) queueFlush();
  }
  if (failed) throw failure;
  return result;
}

function constructManaged(
  version: CallbackVersion,
  args: unknown[],
  newTarget: Function,
): object {
  let result: object | undefined;
  let failure: unknown;
  let failed = false;
  const previousOwner = currentManagedOwner;
  currentManagedOwner = version.owner;
  dispatchDepth += 1;
  try {
    result = invokeUserFunction(
      "managed callback body",
      () => Reflect.construct(version.callback, args, newTarget),
    ) as object;
  } catch (error: unknown) {
    failed = true;
    failure = error;
  } finally {
    currentManagedOwner = previousOwner;
    dispatchDepth -= 1;
    if (dispatchDepth === 0 && hasScheduledModels()) queueFlush();
  }
  if (failed) throw failure;
  return result as object;
}

function invokeEndpointManaged(
  owner: RuntimeModelInstance,
  version: CallbackVersion,
  operation: string,
  args: unknown[],
): unknown {
  requireLiveInstance(owner, operation);
  return invokeManaged(version, undefined, args);
}

function warnEvaluationOperation(
  api:
    | "useSnapshot.publish"
    | "useResource command"
    | "useResource action"
    | "useFuture command"
    | "useMachine command"
    | "useMachine read"
    | "useRules"
    | "Signal"
    | "Slot",
  operation: string,
  key: string,
): void {
  requireOutsideRules();
  if (!__BEHAVON_DEVELOPMENT__ || currentContext === undefined || typeof console === "undefined") return;
  const evaluator = currentContext.instance;
  const warned = evaluationOperationWarnings.get(evaluator) ?? new Set<string>();
  if (warned.has(key)) return;
  warned.add(key);
  evaluationOperationWarnings.set(evaluator, warned);
  try {
    console.warn(
      `Behavon Model#${evaluator.id} called ${api} ${operation} while evaluating. ` +
      "Move this operation to Behavon.useEffect or invoke it from a managed callback after evaluation.",
    );
  } catch {
    // A development diagnostic must not replace the operation's runtime result.
  }
}

function dispatchSignal(
  instance: RuntimeModelInstance,
  name: string,
  args: unknown[],
  out?: { operationId?: OperationId },
): undefined {
  let failure: unknown;
  let failed = false;
  dispatchDepth += 1;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  let signalOpId = 0;
  let signalStart = 0;
  const parentOperationId = observing ? currentOperationId() : undefined;
  try {
    warnEvaluationOperation("Signal", `'${name}' on Model#${instance.id}`, `signal:${instance.id}:${name}`);
    requireLiveInstance(instance, `Signal '${name}' dispatch`);
    const endpoint = endpointView(instance).get(name);
    if (endpoint === undefined) throw new Error(`Behavon Model#${instance.id} has no endpoint '${name}'`);
    if (endpoint.signals.length === 0) {
      throw new Error(`Behavon Model#${instance.id} endpoint '${name}' has no Signal registration`);
    }
    if (__BEHAVON_INSPECTOR__) recordEndpointInvocationsByKind(instance, "signal", name);
    const strippedArgs = stripInboundMeta(args);
    if (observing) {
      signalOpId = allocateOperationId();
      if (out !== undefined) out.operationId = signalOpId;
      signalStart = inspectionNow();
      emitInspectionEvent({
        type: "signal-invoked",
        modelId: instance.id,
        signal: name,
        args: strippedArgs,
        operationId: signalOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
    }
    const runSignal = (): void => {
      if (endpoint.signals.length === 1) {
        invokeEndpointRaw(instance, endpoint.signals[0], `Signal '${name}' dispatch`, args);
      } else {
        const bodies = endpoint.signals.slice();
        for (const body of bodies) invokeEndpointRaw(instance, body, `Signal '${name}' dispatch`, args);
      }
      if (__BEHAVON_INSPECTOR__ && signalOpId !== 0) {
        stageObservedSignal(instance, name, strippedArgs, signalOpId, parentOperationId);
      } else stageSignal(instance, name, strippedArgs);
      dispatchConnections(instance, name, strippedArgs);
    };
    if (signalOpId !== 0) withOperationFrame(signalOpId, instance.id, runSignal);
    else runSignal();
  } catch (error: unknown) {
    failed = true;
    failure = error;
  } finally {
    if (signalOpId !== 0) {
      const durationMs = Math.max(0, inspectionNow() - signalStart);
      if (failed) {
        emitInspectionEvent({
          type: "signal-thrown",
          modelId: instance.id,
          signal: name,
          durationMs,
          error: failure,
          operationId: signalOpId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: [],
        });
      } else {
        emitInspectionEvent({
          type: "signal-returned",
          modelId: instance.id,
          signal: name,
          durationMs,
          operationId: signalOpId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: [],
        });
      }
    }
    dispatchDepth -= 1;
    if (dispatchDepth === 0 && hasScheduledModels()) queueFlush();
  }
  if (failed) throw failure;
  return undefined;
}

// A Slot is called through a connection. Calling one directly is a misuse; the body still runs.
function warnDirectSlotCall(instance: RuntimeModelInstance, name: string): void {
  if (!__BEHAVON_DEVELOPMENT__ || typeof console === "undefined") return;
  const warned = directSlotCallWarnings.get(instance) ?? new Set<string>();
  if (warned.has(name)) return;
  warned.add(name);
  directSlotCallWarnings.set(instance, warned);
  try {
    console.warn(
      `Behavon Slot '${name}' on Model#${instance.id} was called directly. ` +
      "A Slot is called through Behavon.useConnect; to run its work inside the Model, call the callback passed to Behavon.useSlot.",
    );
  } catch {
    // A development diagnostic must not replace the operation's runtime result.
  }
}

function makeVirtualConnectionMeta(destination: RuntimeModelInstance, slot: string): ConnectionMeta {
  const virtualSource = Object.freeze({
    dispose: () => undefined,
  }) as AnyModelRef;
  const meta = {
    source: virtualSource,
    signal: slot,
    destination: destination.ref,
    slot,
    connection: Object.freeze({}) as Connection,
  } as ConnectionMeta;
  connectionMetaRecords.add(meta);
  return Object.freeze(meta);
}

function dispatchSlot(instance: RuntimeModelInstance, name: string, args: unknown[]): undefined {
  let failure: unknown;
  let failed = false;
  dispatchDepth += 1;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  let slotOpId = 0;
  let slotStart = 0;
  const parentOperationId = observing ? currentOperationId() : undefined;
  try {
    warnEvaluationOperation("Slot", `'${name}' on Model#${instance.id}`, `slot:${instance.id}:${name}`);
    requireLiveInstance(instance, `Slot '${name}' dispatch`);
    const endpoint = endpointView(instance).get(name);
    if (endpoint === undefined) throw new Error(`Behavon Model#${instance.id} has no endpoint '${name}'`);
    if (endpoint.slots.length === 0) {
      throw new Error(`Behavon Model#${instance.id} endpoint '${name}' has no Slot registration`);
    }
    if (__BEHAVON_INSPECTOR__) recordEndpointInvocationsByKind(instance, "slot", name);
    warnDirectSlotCall(instance, name);
    const payload = stripInboundMeta(args);
    const meta = makeVirtualConnectionMeta(instance, name);
    if (observing) {
      slotOpId = allocateOperationId();
      slotStart = inspectionNow();
      emitInspectionEvent({
        type: "slot-delivered",
        modelId: instance.id,
        slot: name,
        args: payload,
        delivery: "direct",
        operationId: slotOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
    }
    const runDirectSlots = (): void => {
      for (const slot of endpoint.slots.slice()) {
        const result = invokeEndpointManaged(instance, slot, `Slot '${name}' dispatch`, [...payload, meta]);
        observeConnectedPromise(result);
      }
    };
    if (slotOpId !== 0) withOperationFrame(slotOpId, instance.id, runDirectSlots);
    else runDirectSlots();
  } catch (error: unknown) {
    failed = true;
    failure = error;
  } finally {
    if (slotOpId !== 0) {
      const durationMs = Math.max(0, inspectionNow() - slotStart);
      if (failed) {
        emitInspectionEvent({
          type: "slot-thrown",
          modelId: instance.id,
          slot: name,
          delivery: "direct",
          durationMs,
          error: failure,
          operationId: slotOpId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: [],
        });
      } else {
        emitInspectionEvent({
          type: "slot-returned",
          modelId: instance.id,
          slot: name,
          delivery: "direct",
          durationMs,
          operationId: slotOpId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: [],
        });
      }
    }
    dispatchDepth -= 1;
    if (dispatchDepth === 0 && hasScheduledModels()) queueFlush();
  }
  if (failed) throw failure;
  return undefined;
}

function makeConnectionMeta(record: ConnectionRecord): ConnectionMeta {
  const source = record.source as EndpointHandle;
  const destination = record.destination as EndpointHandle;
  const meta = {
    source: source.model.ref,
    signal: source.name,
    destination: destination.model.ref,
    slot: destination.name,
    connection: record.publicIdentity,
  } as ConnectionMeta;
  connectionMetaRecords.add(meta);
  return Object.freeze(meta);
}

function observeConnectedPromise(result: unknown): void {
  if ((typeof result !== "object" || result === null) && typeof result !== "function") return;
  // Read then once, as Promise resolution would. A non-thenable needs no Promise at all.
  let then: unknown;
  let readFailed = false;
  let readError: unknown;
  try {
    then = (result as { then?: unknown }).then;
  } catch (error: unknown) {
    readFailed = true;
    readError = error;
  }
  if (!readFailed && typeof then !== "function") return;
  const observed = new Promise<unknown>((resolve, reject) => {
    if (readFailed) {
      reject(readError);
      return;
    }
    queueMicrotask(() => {
      try {
        Reflect.apply(then as (...args: unknown[]) => unknown, result, [resolve, reject]);
      } catch (error: unknown) {
        reject(error);
      }
    });
  });
  void observed.then(
    () => undefined,
    (reason: unknown) => {
      throw reason;
    },
  );
}

/** Runs one Listener delivery of an observed Signal call, under an operation of its own. */
function deliverObservedListener(
  record: ConnectionRecord,
  listener: CallbackVersion,
  sourceModel: RuntimeModelInstance,
  signal: string,
  payload: unknown[],
  signalOpId: OperationId | undefined,
): void {
  const operationId = allocateOperationId();
  const startTime = inspectionNow();
  const reason = currentInspectionReason();
  const base = {
    modelId: record.owner.id,
    callbackName: listener.callback.name || "anonymous",
    connectionId: record.id,
    operationId,
    ...(signalOpId !== undefined ? { parentOperationId: signalOpId } : {}),
  };
  emitInspectionEvent({
    ...base,
    type: "listener-delivered",
    args: payload,
    sourceModelId: sourceModel.id,
    signal,
    causes: signalOpId !== undefined
      ? [{
          kind: "signal-delivery",
          operationId: signalOpId,
          sourceModelId: sourceModel.id,
          signal,
          connectionId: record.id,
          ...(reason !== undefined ? { reason } : {}),
        }]
      : attachContextCauses(),
  });
  try {
    withOperationFrame(operationId, record.owner.id, () => {
      observeConnectedPromise(invokeEndpointManaged(record.owner, listener, "useListen", payload));
    });
  } catch (error: unknown) {
    const durationMs = Math.max(0, inspectionNow() - startTime);
    emitInspectionEvent({ ...base, type: "listener-thrown", durationMs, error, causes: [] });
    throw error;
  }
  const durationMs = Math.max(0, inspectionNow() - startTime);
  emitInspectionEvent({ ...base, type: "listener-returned", durationMs, causes: [] });
}

function dispatchConnections(sourceModel: RuntimeModelInstance, signal: string, payload: unknown[]): void {
  if (activeConnections.size === 0) return;
  const bucket = sourceModel.outboundConnections?.get(signal);
  const records = bucket === undefined || bucket.length === 0
    ? undefined
    : bucket.length === 1 ? bucket : bucket.slice();
  if (records === undefined) return;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const signalOpId = observing ? currentOperationId() : undefined;
  // A sole recipient may append a new listener during delivery.
  const count = records.length;
  for (let index = 0; index < count; index++) {
    const record = records[index];
    if (record.status !== "active") continue;
    if (record.listener) {
      if (record.owner.status === "active") {
        if (__BEHAVON_INSPECTOR__ && observing) {
          deliverObservedListener(record, record.listener, sourceModel, signal, payload, signalOpId);
        } else observeConnectedPromise(invokeEndpointManaged(record.owner, record.listener, "useListen", payload));
      }
      continue;
    }
    const source = record.source as EndpointHandle;
    requireLiveInstance(source.model, `connection source '${source.name}'`);
    const meta = makeConnectionMeta(record);
    const destination = record.destination as EndpointHandle;
    if (destination.model.status !== "active") {
      invalidateConnection(record, "invalid");
      continue;
    }
    const endpoint = destination.model.endpoints.get(destination.name);
    if (endpoint === undefined) {
      invalidateConnection(record, "invalid");
      continue;
    }
    const slots = endpoint.slots.slice();
    if (slots.length > 0 && __BEHAVON_INSPECTOR__) {
      recordEndpointInvocationsByKind(destination.model, "slot", destination.name);
    }
    if (!observing) {
      for (const slot of slots) {
        const result = invokeEndpointManaged(
          destination.model,
          slot,
          `connection destination '${destination.name}'`,
          [...payload, meta],
        );
        observeConnectedPromise(result);
      }
      continue;
    }
    const slotOpId = allocateOperationId();
    const slotStart = inspectionNow();
    const reason = currentInspectionReason();
    const causes: ExecutionCause[] = signalOpId !== undefined
      ? [{
          kind: "signal-delivery",
          operationId: signalOpId,
          sourceModelId: sourceModel.id,
          signal,
          connectionId: record.id,
          ...(reason !== undefined ? { reason } : {}),
        }]
      : attachContextCauses();
    emitInspectionEvent({
      type: "slot-delivered",
      modelId: destination.model.id,
      slot: destination.name,
      args: payload,
      delivery: "connected",
      connectionId: record.id,
      sourceModelId: sourceModel.id,
      signal,
      operationId: slotOpId,
      ...(signalOpId !== undefined ? { parentOperationId: signalOpId } : {}),
      causes,
    });
    let slotFailed = false;
    let slotError: unknown;
    try {
      withOperationFrame(slotOpId, destination.model.id, () => {
        for (const slot of slots) {
          const result = invokeEndpointManaged(
            destination.model,
            slot,
            `connection destination '${destination.name}'`,
            [...payload, meta],
          );
          observeConnectedPromise(result);
        }
      });
    } catch (error: unknown) {
      slotFailed = true;
      slotError = error;
    }
    const durationMs = Math.max(0, inspectionNow() - slotStart);
    if (slotFailed) {
      emitInspectionEvent({
        type: "slot-thrown",
        modelId: destination.model.id,
        slot: destination.name,
        delivery: "connected",
        connectionId: record.id,
        durationMs,
        error: slotError,
        operationId: slotOpId,
        ...(signalOpId !== undefined ? { parentOperationId: signalOpId } : {}),
        causes: [],
      });
      throw slotError;
    }
    emitInspectionEvent({
      type: "slot-returned",
      modelId: destination.model.id,
      slot: destination.name,
      delivery: "connected",
      connectionId: record.id,
      durationMs,
      operationId: slotOpId,
      ...(signalOpId !== undefined ? { parentOperationId: signalOpId } : {}),
      causes: [],
    });
  }
}

// A checkpoint is only read. An empty one needs no copy of its own.
function checkpointSet<Value>(source: ReadonlySet<Value> | undefined): ReadonlySet<Value> {
  return source === undefined || source.size === 0 ? emptySet : new Set(source);
}

function captureEvaluationAttempt(transaction: EvaluationTransaction): EvaluationAttemptCheckpoint {
  return {
    orderLength: transaction.order !== undefined
      ? transaction.order.length
      : transaction.soleDraft !== undefined ? 1 : 0,
    newInstances: checkpointSet(transaction.newInstances),
    provisionalSnapshots: checkpointSet(transaction.provisionalSnapshots),
    provisionalResources: checkpointSet(transaction.provisionalResources),
    provisionalFutures: checkpointSet(transaction.provisionalFutures),
    provisionalMachines: checkpointSet(transaction.provisionalMachines),
    failureOwner: transaction.failureOwner,
  };
}

function discardEvaluationAttempt(
  transaction: EvaluationTransaction,
  checkpoint: EvaluationAttemptCheckpoint,
  retainedHooks: ReadonlySet<HookCell>,
  // The Model about to be evaluated again. Its next attempt reads this attempt's drafts.
  retrying: RuntimeModelInstance | undefined,
): void {
  const discardedDrafts = transaction.order !== undefined
    ? transaction.order.slice(checkpoint.orderLength)
    : checkpoint.orderLength === 0 && transaction.soleDraft !== undefined
      ? [transaction.soleDraft]
      : [];
  const retainedSnapshotLeases = new Set<SnapshotLease>();
  for (const hook of retainedHooks) {
    if (hook.kind === "snapshot") retainedSnapshotLeases.add(hook.lease);
  }

  for (const draft of discardedDrafts) {
    if (draft.instance !== retrying) releaseDraftContent(draft.hooks);
    for (const hook of draft.hooks) {
      if (
        hook.kind === "connect" &&
        hook.cell.record.status === "provisional" &&
        !retainedHooks.has(hook.cell)
      ) {
        invalidateConnection(hook.cell.record, "invalid");
      }
    }
    deleteDraft(transaction, draft.instance);
  }
  if (transaction.order !== undefined) transaction.order.splice(checkpoint.orderLength);

  for (const lease of [...(transaction.provisionalSnapshots ?? emptySet)]) {
    if (checkpoint.provisionalSnapshots.has(lease) || retainedSnapshotLeases.has(lease)) continue;
    transaction.provisionalSnapshots?.delete(lease);
    if (lease.status !== "provisional") continue;
    lease.status = "released";
    abortSnapshotOwner(lease.family);
  }

  const retainedResources = new Set<ResourceCell>();
  for (const hook of retainedHooks) {
    if (hook.kind === "resource") retainedResources.add(hook);
  }
  for (const resource of [...(transaction.provisionalResources ?? emptySet)]) {
    if (checkpoint.provisionalResources.has(resource) || retainedResources.has(resource)) continue;
    transaction.provisionalResources?.delete(resource);
    disposeResourceCell(resource);
  }

  for (const machine of [...(transaction.provisionalMachines ?? emptySet)]) {
    if (checkpoint.provisionalMachines.has(machine) || retainedHooks.has(machine)) continue;
    transaction.provisionalMachines?.delete(machine);
    disposeMachineCell(machine);
  }

  const retainedFutures = new Set<FutureCell>();
  for (const hook of retainedHooks) {
    if (hook.kind === "future") retainedFutures.add(hook);
  }
  for (const future of [...(transaction.provisionalFutures ?? emptySet)]) {
    if (checkpoint.provisionalFutures.has(future) || retainedFutures.has(future)) continue;
    transaction.provisionalFutures?.delete(future);
    disposeFutureCell(future);
  }

  for (const candidate of [...(transaction.newInstances ?? emptySet)]) {
    if (checkpoint.newInstances.has(candidate)) continue;
    transaction.newInstances?.delete(candidate);
    if (candidate.status !== "constructing" && candidate.status !== "active") continue;
    try {
      disposeInstance(candidate, false, deferredFinalizationsOf(transaction));
    } catch {
      // A discarded candidate cannot replace the evaluation result with disposal failure.
    }
  }
}

function prepareModel(instance: RuntimeModelInstance, input: unknown, transaction: EvaluationTransaction): ModelDraft {
  const existing = draftOf(transaction, instance);
  if (existing !== undefined) return existing;
  if (instance.status === "disposed" || instance.status === "disposing") {
    throw new Error(`Behavon Model#${instance.id} is disposed during evaluation`);
  }

  const previousContext = currentContext;
  const previousLastCreatedVersion = lastCreatedVersion;
  lastCreatedVersion = undefined;
  const constructing = instance.status === "constructing";
  let baseHooks: readonly HookCell[] = instance.hooks;
  let provisionalHooks: ReadonlySet<HookCell> = emptySet;
  let previousAttemptHooks: readonly DraftHook[] | undefined;
  let stateProgress: ReadonlyMap<MutableStateSubject, StateProgress> = emptyMap;
  let inputProgress = input;
  let inputConsumed = 0;
  let expectedHookCount = constructing ? undefined : instance.hooks.length;
  instance.evaluating = true;
  let attemptCauses: ExecutionCause[] = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers()
    ? drainPendingCauses(instance, constructing)
    : [];
  let activeAttemptDraft: ModelDraft | undefined;
  let activeAttemptCounted = false;
  try {
    for (let attempt = 1; attempt <= renderPhaseEvaluationLimit; attempt += 1) {
      const checkpoint = captureEvaluationAttempt(transaction);
      const layout = constructing ? undefined : instance.committedPortLayout;
      const draft: ModelDraft = {
        instance,
        input: inputProgress,
        inputConsumed,
        output: instance.output,
        hooks: [],
        endpoints: layout === undefined ? new Map() : undefined,
        exports: layout === undefined ? new Map() : undefined,
        port: undefined,
        portMembers: layout === undefined ? new Set() : undefined,
        portLayout: layout,
        portCursor: 0,
        hasEndpointChanges: false,
        hasModelHooks: false,
        updateState: "none",
        soleChangedEntry: undefined,
        soleChangedCallback: undefined,
      };
      activeAttemptDraft = draft;
      activeAttemptCounted = false;
      recordTransactionDraft(transaction, instance, draft);
      const captureHookSites = __BEHAVON_INSPECTOR__
        && isHookSiteTrackingEnabled()
        && shouldCaptureModelHookSites(instance.model, expectedHookCount);
      const context: EvaluationContext = {
        instance,
        draft,
        transaction,
        baseHooks,
        provisionalHooks,
        previousAttemptHooks,
        stateProgress,
        attempt,
        renderPhaseUpdateRequested: false,
        renderPhaseUpdateCause: undefined,
        hookIndex: 0,
        ...(captureHookSites ? { captureHookSites: true } : {}),
      };
      currentContext = context;
      const consumedInput = instance.inputQueue.length;
      if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
        const evalOpId = allocateOperationId();
        const attemptStart = inspectionNow();
        setDraftEvalOperation(draft, evalOpId, attempt, attemptStart);
        const modelName = getInstanceInspectionMeta(instance)?.modelName ?? (instance.model.name || "AnonymousModel");
        const parentOperationId = currentOperationId();
        emitInspectionEvent({
          type: "evaluation-started",
          modelId: instance.id,
          modelName,
          attempt,
          input: inputProgress,
          operationId: evalOpId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: attemptCauses,
        });
      }
      // No queued input update: the input stays as it is and no copy is needed.
      draft.input = consumedInput === inputConsumed
        ? inputProgress
        : applyQueuedUpdates(
            inputProgress,
            instance.inputQueue,
            inputConsumed,
            consumedInput,
            "useModel input functional updater",
          );
      draft.inputConsumed = consumedInput;
      if (consumedInput > 0) {
        draft.updateState = Object.is(draft.input, instance.input) ? "same" : "changed";
      }
      draft.output = instance.model(draft.input);
      assertPortDeclarationComplete(draft);
      if (expectedHookCount !== undefined && context.hookIndex !== expectedHookCount) {
        throw new Error(
          `Behavon hook count changed in Model#${instance.id}: expected ${expectedHookCount}, received ${context.hookIndex}`,
        );
      }
      if (__BEHAVON_INSPECTOR__) {
        recordEvaluationCount(instance);
        activeAttemptCounted = true;
      }
      if (!context.renderPhaseUpdateRequested) {
        if (__BEHAVON_INSPECTOR__ && captureHookSites) {
          const sites = modelHookStacks!.get(instance.model);
          if (sites !== undefined) sites.complete = true;
        }
        return draft;
      }

      const attemptHooks = draft.hooks.map((hook) => hook.cell);
      const canRetry = attempt < renderPhaseEvaluationLimit;
      if (__BEHAVON_INSPECTOR__ && canRetry) {
        completeDraftEvaluation(draft, "retry");
        attemptCauses = drainRenderPhaseCauses(instance);
      }
      const retainedHooks = constructing && canRetry
        ? new Set<HookCell>(attemptHooks)
        : new Set<HookCell>();
      const nextStateProgress = new Map<MutableStateSubject, StateProgress>();
      for (const hook of draft.hooks) {
        if (hook.kind === "state" || hook.kind === "reducer") {
          nextStateProgress.set(hook.cell, { value: hook.value, consumed: hook.consumed });
        } else if (hook.kind === "arrayState") {
          nextStateProgress.set(hook.cell, {
            value: hook.value,
            consumed: hook.consumed,
            touched: hook.touched,
            marks: hook.marks,
          });
        }
      }
      inputProgress = draft.input;
      inputConsumed = draft.inputConsumed;
      discardEvaluationAttempt(transaction, checkpoint, retainedHooks, canRetry ? instance : undefined);
      if (!canRetry) {
        throw new Error(
          `Behavon Model#${instance.id} exceeded ${renderPhaseEvaluationLimit} render-phase evaluation attempts`,
          context.renderPhaseUpdateCause !== undefined ? { cause: context.renderPhaseUpdateCause } : undefined,
        );
      }

      if (constructing) {
        baseHooks = attemptHooks;
        provisionalHooks = new Set(attemptHooks);
        expectedHookCount = attemptHooks.length;
      }
      previousAttemptHooks = draft.hooks;
      stateProgress = nextStateProgress;
    }
    throw new Error(`Behavon Model#${instance.id} exceeded the render-phase evaluation limit`);
  } catch (error: unknown) {
    if (__BEHAVON_INSPECTOR__) {
      if (!activeAttemptCounted) recordEvaluationCount(instance);
      if (activeAttemptDraft !== undefined) completeDraftEvaluation(activeAttemptDraft, "error", error);
      drainRenderPhaseCauses(instance);
    }
    if (transaction.failureOwner === undefined) transaction.failureOwner = instance;
    throw error;
  } finally {
    currentContext = previousContext;
    lastCreatedVersion = previousLastCreatedVersion;
    instance.evaluating = false;
  }
}

function assertDraftCommittable(
  transaction: EvaluationTransaction,
  draft: ModelDraft,
): void {
  assertModelDraftCommittable(transaction, draft);
  if (!draft.hasModelHooks) return;
  for (const hook of draft.hooks) {
    if (hook.kind === "model" && (
      hook.target.status === "disposing" || hook.target.status === "disposed"
    )) {
      transaction.failureOwner = draft.instance;
      throw new Error(
        `Behavon.useModel target Model#${hook.target.id} was disposed during evaluation`,
      );
    }
  }
}

function assertTransactionOwnersCommittable(transaction: EvaluationTransaction): void {
  if (transaction.order === undefined) {
    if (transaction.soleDraft !== undefined) assertDraftCommittable(transaction, transaction.soleDraft);
    return;
  }
  for (const draft of transaction.order) {
    assertDraftCommittable(transaction, draft);
  }
}

function assertModelDraftCommittable(
  transaction: EvaluationTransaction,
  draft: ModelDraft,
): void {
  if (draft.instance.status === "disposing" || draft.instance.status === "disposed") {
    transaction.failureOwner = draft.instance;
    throw new Error(
      `Behavon Model#${draft.instance.id} was disposed during evaluation and cannot be committed`,
    );
  }
}

function assertProvisionalSnapshotCommittable(
  transaction: EvaluationTransaction,
  lease: SnapshotLease,
): void {
  try {
    assertSnapshotOwnerCommittable(lease.family);
  } catch (error: unknown) {
    transaction.failureOwner = lease.owner;
    throw error;
  }
}

interface PendingSnapshotNotification { readonly before: unknown; operationId: number; ownerId: number; }
// transaction.commit 이 진행되는 동안만 true 다. 그동안의 발행은 값만 바꾸고 알림을 아래 목록에 적는다.
let deferringSnapshotNotifications = false;
// 노드마다 한 칸. before 는 그 노드가 처음 미뤄졌을 때의 값, operationId 는 마지막 발행의 Inspector operation 이다.
const pendingSnapshotNotifications = new Map<SnapshotNodeRecord, PendingSnapshotNotification>();
function deliverSnapshotNotification(node: SnapshotNodeRecord, operationId: number, ownerId: number): void {
  if (operationId !== 0) withOperationFrame(operationId, ownerId, () => notifySnapshotNode(node));
  else notifySnapshotNode(node);
}
function notifySnapshotOrDefer(node: SnapshotNodeRecord, before: unknown, operationId: number, ownerId: number): void {
  if (!deferringSnapshotNotifications) {
    invokeUserFunction("useSnapshot subscriber notification", () => deliverSnapshotNotification(node, operationId, ownerId));
    return;
  }
  const pending = pendingSnapshotNotifications.get(node);
  if (pending === undefined) pendingSnapshotNotifications.set(node, { before, operationId, ownerId });
  else { pending.operationId = operationId; pending.ownerId = ownerId; }
}
// commit 을 실행하고, 끝난 뒤(정상이든 오류든) 미뤄 둔 알림을 노드마다 한 번 보낸다.
// 이미 미루는 중이면(바깥 commit 의 Effect 안에서 불린 commit) 바깥 commit 에 맡긴다.
function runCommitWithDeferredSnapshotNotifications(commit: () => void): void {
  if (deferringSnapshotNotifications) { commit(); return; }
  deferringSnapshotNotifications = true;
  let errors: unknown[] | undefined;
  try { commit(); } catch (error: unknown) { errors = [error]; } finally { deferringSnapshotNotifications = false; }
  // 목록은 하나를 함께 쓴다. 알림 도중 listener 가 다른 commit 을 끝내면 그 commit 이 남은 칸까지 보내고,
  // 이 반복은 남은 것이 없어 끝난다. 그래서 한 노드가 같은 값으로 두 번 불리지 않는다.
  for (const [node, pending] of pendingSnapshotNotifications) {
    pendingSnapshotNotifications.delete(node);
    if (Object.is(node.current, pending.before)) continue;
    try { deliverSnapshotNotification(node, pending.operationId, pending.ownerId); }
    catch (error: unknown) { (errors ??= []).push(error); }
  }
  if (errors === undefined) return;
  if (errors.length === 1) throw errors[0];
  const flattened: unknown[] = [];
  for (const error of errors) {
    if (error instanceof AggregateError) flattened.push(...error.errors);
    else flattened.push(error);
  }
  throw projectCommitPhaseErrors(flattened);
}
function commitTransaction(
  transaction: EvaluationTransaction,
  afterActivation?: () => void,
  // True only when the caller ran the owner check itself and nothing ran since.
  ownersChecked = false,
): void {
  if (!ownersChecked) assertTransactionOwnersCommittable(transaction);
  if (transaction.provisionalSnapshots !== undefined) {
    for (const lease of transaction.provisionalSnapshots) {
      if (lease.status === "provisional") assertProvisionalSnapshotCommittable(transaction, lease);
    }
  }
  if (__BEHAVON_INSPECTOR__) completeTransactionEvaluations(transaction, "commit");

  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  let changedEffects: EffectActivation[] | undefined;
  let cleanupSources: CommitPhaseCleanupSource[] | undefined;
  let observersToSchedule: Set<RuntimeModelInstance> | undefined;
  let futureTransitions: Array<readonly [FutureCell, FutureTransition]> | undefined;
  let endedModelRelations: Array<readonly [ModelInputOperationTarget, ModelObservationCell]> | undefined;
  const recordedOutputCauses = observing ? new Set<string>() : undefined;
  let ruleChanges: Array<readonly [ModelDraft, RuleBindingsChange]> | undefined;
  const commitOpByOwner = observing ? new Map<RuntimeModelInstance, number>() : undefined;
  // Set while committing each draft's hooks. The later passes walk the same
  // drafts again only for a kind of hook that this pass has seen.
  let hasModelHooks = false;
  let hasConnectHooks = false;
  let hasSetupHooks = false;

  let orderIndex = 0;
  while (true) {
    const draft = transactionDraftAt(transaction, orderIndex++);
    if (draft === undefined) break;
    const instance = draft.instance;
    const previousOutput = instance.output;
    // The committed cells in Hook order. A new array is built only from the first
    // position where they differ from the array the instance already holds.
    const previousHooks = instance.hooks;
    let committedHooks: HookCell[] | undefined;
    let committedCount = 0;
    for (const hook of draft.hooks) {
      switch (hook.kind) {
        case "state":
          mutableObserver.commit(hook.cell, hook.value, hook.consumed);
          break;
        case "reducer":
          mutableObserver.commit(hook.cell, hook.value, hook.consumed);
          break;
        case "arrayState":
          mutableObserver.commit(hook.cell, hook.value, hook.consumed);
          hook.cell.hasCommitted = true;
          break;
        case "mutable":
          break;
        case "memo":
          if (hook.commitRules !== undefined) {
            const change = hook.commitRules(observing);
            // The Model has no commit operation yet. The event goes out with the connection changes.
            if (__BEHAVON_INSPECTOR__ && change !== undefined) (ruleChanges ??= []).push([draft, change]);
          }
          delete hook.commitRules;
          hook.cell.value = hook.value;
          hook.cell.dependencies = hook.dependencies;
          break;
        case "callback":
          hook.cell.version = hook.version;
          hook.cell.dependencies = hook.dependencies;
          break;
        case "effect":
          if (hook.changed && hook.cell.cleanup !== undefined) {
            (cleanupSources ??= []).push({ kind: "effect", cell: hook.cell, lease: hook.cell.cleanup });
          }
          hook.cell.effect = hook.effect;
          hook.cell.dependencies = hook.dependencies;
          if (hook.changed) {
            hasSetupHooks = true;
            const attempt: EffectActivationAttempt = {
              generation: hook.cell.nextAttemptGeneration,
              status: "pending",
            };
            hook.cell.nextAttemptGeneration += 1;
            hook.cell.attempt = attempt;
            (changedEffects ??= []).push({ cell: hook.cell, attempt });
          }
          break;
        case "externalStore":
          if (hook.subscriptionChanged && hook.cell.subscription !== undefined) {
            (cleanupSources ??= []).push({
              kind: "externalStore",
              cell: hook.cell,
              lease: hook.cell.subscription,
            });
          }
          if (hook.subscriptionChanged) hasSetupHooks = true;
          hook.cell.subscribe = hook.subscribe;
          hook.cell.getSnapshot = hook.getSnapshot;
          hook.cell.value = hook.value;
          break;
        case "resource":
          hook.cell.input = hook.input;
          transaction.provisionalResources?.delete(hook.cell);
          break;
        case "machine":
          transaction.provisionalMachines?.delete(hook.cell);
          break;
        case "future": {
          hook.cell.factory = hook.factory;
          transaction.provisionalFutures?.delete(hook.cell);
          hook.cell.snapshot = hook.snapshot;
          const transition = hook.cell.transition;
          if (transition !== undefined && transition.version === hook.transitionVersion) {
            (futureTransitions ??= []).push([hook.cell, transition]);
          }
          break;
        }
        case "model": {
          hasModelHooks = true;
          const relation = hook.relation;
          if (relation.status === "pending") {
            const previous = hook.cell.relation;
            if (previous !== relation) {
              // The previous relation stays usable until this commit's cleanups have run.
              if (hook.cell.target.observers?.delete(hook.cell)) {
                holdReleasedModelTarget(hook.cell.target, hook.cell);
              }
              (endedModelRelations ??= []).push([previous, hook.cell]);
              hook.cell.relation = relation;
            }
            hook.cell.target = hook.target;
            relation.instance = hook.target;
            relation.status = "active";
          }
          hook.cell.output = hook.output;
          (hook.target.observers ??= new Set()).add(hook.cell);
          if (heldModelTargets.get(hook.target) === hook.cell) heldModelTargets.delete(hook.target);
          break;
        }
        case "usePort":
          hook.cell.target = hook.target;
          break;
        case "connect": {
          hasConnectHooks = true;
          const record = hook.cell.record;
          if (hook.listener) record.listener = hook.listener;
          const previousSource = record.source;
          const previousDestination = record.destination;
          const retargetedSource = record.status === "active" && (
            previousSource?.model !== hook.source.model || previousSource.name !== hook.source.name
          );
          const retargetedDestination = hook.destination !== null && record.status === "active" && (
            previousDestination?.model !== hook.destination.model || previousDestination.name !== hook.destination.name
          );
          if ((retargetedSource || retargetedDestination) && previousSource !== null && previousDestination !== null) {
            hook.retargetedFrom = { source: previousSource, destination: previousDestination };
          }
          if (retargetedSource) removeIndexedConnection(previousSource, record);
          const movedDestination = record.status === "active" && previousDestination?.model !== hook.destination?.model;
          if (movedDestination) unlinkInboundConnection(previousDestination, record);
          record.source = hook.source;
          record.destination = hook.destination;
          if (retargetedSource) addIndexedConnection(record);
          if (movedDestination) linkInboundConnection(record);
          break;
        }
        case "snapshot":
          if (hook.cell.lease.status === "provisional") {
            commitSnapshotOwner(hook.family);
            hook.cell.lease.status = "active";
            transaction.provisionalSnapshots?.delete(hook.cell.lease);
          }
          hook.cell.root = hook.root;
          hook.cell.family = hook.family;
          break;
        case "signal":
        case "slot":
          hook.cell.name = hook.name;
          hook.cell.callback = hook.callback;
          hook.cell.draft = hook;
          break;
        case "export":
          break;
      }
      if (committedHooks !== undefined) committedHooks.push(hook.cell);
      else if (previousHooks[committedCount] !== hook.cell) {
        committedHooks = previousHooks.slice(0, committedCount);
        committedHooks.push(hook.cell);
      }
      committedCount += 1;
    }
    if (committedHooks === undefined && committedCount !== previousHooks.length) {
      committedHooks = previousHooks.slice(0, committedCount);
    }
    instance.input = draft.input;
    instance.inputQueue.splice(0, draft.inputConsumed);
    instance.output = draft.output;
    instance.hooks = committedHooks ?? previousHooks;
    const fastLayout = draft.portLayout;
    if (fastLayout !== undefined) {
      if (draft.hasEndpointChanges) commitFastPathEndpoints(instance, draft, fastLayout);
    } else {
      instance.endpoints = draft.endpoints as Map<string, EndpointRecord>;
      instance.exports = draft.exports as Map<string, unknown>;
      instance.committedPortLayout = buildCommittedPortLayout(draft);
    }
    instance.status = "active";
    if (__BEHAVON_INSPECTOR__) recordCommitCount(instance);
    const outputChanged = !Object.is(previousOutput, draft.output);
    let commitOpId = 0;
    if (observing) {
      commitOpId = allocateOperationId();
      setDraftCommitOperation(draft, commitOpId);
      commitOpByOwner?.set(instance, commitOpId);
      const evalInfo = getDraftEvalOperation(draft);
      const parentOperationId = currentOperationId();
      const modelName = getInstanceInspectionMeta(instance)?.modelName ?? (instance.model.name || "AnonymousModel");
      const reason = currentInspectionReason();
      const causes: ExecutionCause[] = evalInfo !== undefined
        ? [{
            kind: "evaluation",
            operationId: evalInfo.operationId,
            modelId: instance.id,
            attempt: evalInfo.attempt,
            ...(reason !== undefined ? { reason } : {}),
          }]
        : [];
      emitInspectionEvent({
        type: "model-committed",
        modelId: instance.id,
        modelName,
        evaluationOperationId: evalInfo?.operationId ?? commitOpId,
        input: draft.input,
        previousOutput,
        output: draft.output,
        outputChanged,
        operationId: commitOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes,
      });
    }
    if (outputChanged && instance.observers !== undefined) {
      for (const observer of instance.observers) {
        if (observer.owner.status === "active") {
          (observersToSchedule ??= new Set()).add(observer.owner);
          if (observing) {
            const pairKey = `${observer.owner.id}:${instance.id}`;
            recordedOutputCauses?.add(pairKey);
            const hookIdx = observer.owner.hooks.indexOf(observer);
            const reason = currentInspectionReason();
            pushPendingCause(observer.owner, {
              kind: "model-output",
              operationId: commitOpId,
              sourceModelId: instance.id,
              ...(hookIdx >= 0 ? { hookIndex: hookIdx } : {}),
              previousOutput,
              nextOutput: draft.output,
              ...(reason !== undefined ? { reason } : {}),
            });
          }
        }
      }
    }
  }
  transaction.phase = "committed";

  if (hasModelHooks) {
    let modelOrderIndex = 0;
    while (true) {
      const draft = transactionDraftAt(transaction, modelOrderIndex++);
      if (draft === undefined) break;
      for (const hook of draft.hooks) {
        if (
          hook.kind === "model" &&
          hook.target.status === "active" &&
          !Object.is(hook.output, hook.target.output)
        ) {
          (observersToSchedule ??= new Set()).add(hook.cell.owner);
          if (observing) {
            const pairKey = `${hook.cell.owner.id}:${hook.target.id}`;
            if (!recordedOutputCauses?.has(pairKey)) {
              recordedOutputCauses?.add(pairKey);
              const targetCommitOpId = commitOpByOwner?.get(hook.target) ?? currentOrAllocatedOperationId();
              const hookIdx = hook.cell.owner.hooks.indexOf(hook.cell);
              const reason = currentInspectionReason();
              pushPendingCause(hook.cell.owner, {
                kind: "model-output",
                operationId: targetCommitOpId,
                sourceModelId: hook.target.id,
                ...(hookIdx >= 0 ? { hookIndex: hookIdx } : {}),
                previousOutput: hook.output,
                nextOutput: hook.target.output,
                ...(reason !== undefined ? { reason } : {}),
              });
            }
          }
        }
      }
    }
  }
  if (observersToSchedule !== undefined) {
    for (const observer of observersToSchedule) scheduleModel(observer, true);
  }

  if (__BEHAVON_INSPECTOR__ && ruleChanges !== undefined) {
    for (const [draft, change] of ruleChanges) {
      emitInspectionEvent({
        type: "rule-bindings-changed",
        modelId: draft.instance.id,
        ...change,
        operationId: getDraftCommitOperation(draft) ?? allocateOperationId(),
        causes: [],
      });
    }
  }

  if (hasConnectHooks) {
    let connectOrderIndex = 0;
    while (true) {
      const draft = transactionDraftAt(transaction, connectOrderIndex++);
      if (draft === undefined) break;
      for (const hook of draft.hooks) {
        if (hook.kind !== "connect") continue;
        const record = hook.cell.record;
        if (
          record.status === "provisional"
        ) {
          record.status = "active";
          activeConnections.add(record);
          record.activationOrder = nextConnectionActivationOrder++;
          addIndexedConnection(record);
          linkInboundConnection(record);
          if (observing && record.source !== null && record.destination !== null) {
            const ownerCommitOpId = getDraftCommitOperation(draft);
            const connOpId = allocateOperationId();
            emitInspectionEvent({
              type: "connection-changed",
              modelId: record.owner.id,
              connectionId: record.id,
              ownerModelId: record.owner.id,
              sourceModelId: record.source.model.id,
              signal: record.source.name,
              destinationModelId: record.destination.model.id,
              slot: record.destination.name,
              change: "connected",
              status: record.status,
              operationId: connOpId,
              ...(ownerCommitOpId !== undefined ? { parentOperationId: ownerCommitOpId } : {}),
              causes: [],
            });
          }
        } else if (
          observing &&
          hook.retargetedFrom !== undefined &&
          record.status === "active" &&
          record.source !== null &&
          record.destination !== null
        ) {
          const ownerCommitOpId = getDraftCommitOperation(draft);
          const disconnectOpId = allocateOperationId();
          emitInspectionEvent({
            type: "connection-changed",
            modelId: record.owner.id,
            connectionId: record.id,
            ownerModelId: record.owner.id,
            sourceModelId: hook.retargetedFrom.source.model.id,
            signal: hook.retargetedFrom.source.name,
            destinationModelId: hook.retargetedFrom.destination.model.id,
            slot: hook.retargetedFrom.destination.name,
            change: "disconnected",
            status: record.status,
            operationId: disconnectOpId,
            ...(ownerCommitOpId !== undefined ? { parentOperationId: ownerCommitOpId } : {}),
            causes: [],
          });
          const connectOpId = allocateOperationId();
          emitInspectionEvent({
            type: "connection-changed",
            modelId: record.owner.id,
            connectionId: record.id,
            ownerModelId: record.owner.id,
            sourceModelId: record.source.model.id,
            signal: record.source.name,
            destinationModelId: record.destination.model.id,
            slot: record.destination.name,
            change: "connected",
            status: record.status,
            operationId: connectOpId,
            ...(ownerCommitOpId !== undefined ? { parentOperationId: ownerCommitOpId } : {}),
            causes: [],
          });
        }
      }
    }
  }

  afterActivation?.();

  let pass: CommitPhasePass | undefined;
  if (cleanupSources !== undefined || hasSetupHooks) {
    pass = { cleanups: undefined, setups: undefined, failures: undefined, finalizations: undefined };
    if (cleanupSources !== undefined) {
      const cleanups: CommitPhaseOperation[] = [];
      for (const source of cleanupSources) {
        if (source.kind === "effect") {
          const parentCommitOpId = commitOpByOwner?.get(source.cell.owner);
          cleanups.push({
            owner: source.cell.owner,
            run: () => consumeEffectCleanup(source.cell, source.lease, parentCommitOpId),
          });
        } else {
          cleanups.push({
            owner: source.cell.owner,
            run: () => consumeExternalStoreLease(source.cell, source.lease),
          });
        }
      }
      pass.cleanups = cleanups;
    }
    // Replay the same draft/hook order as the commit pass. Keep its captured
    // attempts even if a nested commit replaces a cell's current attempt.
    if (hasSetupHooks) {
      const setups: CommitPhaseOperation[] = [];
      let effectIndex = 0;
      let setupOrderIndex = 0;
      while (true) {
        const draft = transactionDraftAt(transaction, setupOrderIndex++);
        if (draft === undefined) break;
        for (const hook of draft.hooks) {
          if (hook.kind === "externalStore" && hook.subscriptionChanged) {
            setups.push({ owner: hook.cell.owner, run: () => activateExternalStore(hook.cell, true) });
          } else if (hook.kind === "effect" && hook.changed) {
            const activation = (changedEffects as EffectActivation[])[effectIndex++];
            const parentCommitOpId = commitOpByOwner?.get(activation.cell.owner);
            setups.push({
              owner: activation.cell.owner,
              run: () => activateEffect(activation.cell, activation.attempt, parentCommitOpId),
            });
          }
        }
      }
      pass.setups = setups;
    }
  }
  let commitErrors: unknown[] | undefined;
  if (pass !== undefined || endedModelRelations !== undefined || futureTransitions !== undefined) {
    try {
      if (pass !== undefined) runCommitPhasePass(pass);
    } catch (error: unknown) {
      (commitErrors ??= []).push(error);
    } finally {
      if (endedModelRelations !== undefined) {
        for (const [relation, cell] of endedModelRelations) endModelRelation(relation, cell);
      }
      if (futureTransitions !== undefined) {
        for (const [cell, transition] of futureTransitions) {
          try {
            publishFutureTransition(cell, transition);
          } catch (error: unknown) {
            (commitErrors ??= []).push(error);
          }
        }
      }
      if (transaction.newInstances !== undefined) {
        for (const instance of transaction.newInstances) {
          if (!isScheduledModel(instance)) instance.scheduled = false;
        }
      }
      if (hasScheduledModels() && dispatchDepth === 0 && !flushing) queueFlush();
    }
  } else {
    if (transaction.newInstances !== undefined) {
      for (const instance of transaction.newInstances) {
        if (!isScheduledModel(instance)) instance.scheduled = false;
      }
    }
    if (hasScheduledModels() && dispatchDepth === 0 && !flushing) queueFlush();
  }
  if (commitErrors !== undefined && commitErrors.length > 0) {
    if (commitErrors.length === 1) throw commitErrors[0];
    const flattened: unknown[] = [];
    for (const error of commitErrors) {
      if (error instanceof AggregateError) flattened.push(...error.errors);
      else flattened.push(error);
    }
    throw projectCommitPhaseErrors(flattened);
  }
}

function activateEffect(
  cell: EffectCell,
  attempt: EffectActivationAttempt,
  causeCommitOpId?: number,
): void {
  if (!isCurrentEffectAttempt(cell, attempt)) {
    attempt.status = "skipped";
    return;
  }

  if (!isCurrentEffectAttempt(cell, attempt)) {
    attempt.status = "skipped";
    return;
  }

  if (__BEHAVON_INSPECTOR__) recordEffectExecution(cell);
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const effectOpId = observing ? allocateOperationId() : 0;
  const effectStart = observing ? inspectionNow() : 0;
  const parentOperationId = observing ? (causeCommitOpId ?? currentOperationId()) : undefined;
  const hookIndex = observing ? findInspectionHookIndex(cell.owner, cell) : -1;

  let cleanup: void | (() => void);
  try {
    cleanup = effectOpId !== 0
      ? withOperationFrame(effectOpId, cell.owner.id, () => invokeUserFunction("useEffect setup", cell.effect))
      : invokeUserFunction("useEffect setup", cell.effect);
  } catch (error: unknown) {
    attempt.status = "setupFailed";
    if (effectOpId !== 0) {
      emitInspectionEvent({
        type: "effect-executed",
        modelId: cell.owner.id,
        hookIndex,
        phase: "setup",
        durationMs: Math.max(0, inspectionNow() - effectStart),
        error,
        operationId: effectOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: [],
      });
    }
    throw error;
  }

  if (effectOpId !== 0) {
    emitInspectionEvent({
      type: "effect-executed",
      modelId: cell.owner.id,
      hookIndex,
      phase: "setup",
      durationMs: Math.max(0, inspectionNow() - effectStart),
      operationId: effectOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: [],
    });
  }

  attempt.status = "applied";
  if (typeof cleanup !== "function") {
    if (!isCurrentEffectAttempt(cell, attempt)) attempt.status = "released";
    return;
  }

  const lease: EffectCleanupLease = {
    attempt,
    cleanup,
    status: "active",
  };
  if (!isCurrentEffectAttempt(cell, attempt)) {
    consumeEffectCleanup(cell, lease, causeCommitOpId);
    return;
  }
  cell.cleanup = lease;
}

function consumeEffectCleanup(
  cell: EffectCell,
  lease: EffectCleanupLease,
  causeCommitOpId?: number,
): void {
  if (lease.status === "released") return;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const hookIndex = observing ? findInspectionHookIndex(cell.owner, cell) : -1;
  releaseEffectCleanupLease(cell, lease);
  if (!observing) {
    invokeUserFunction("useEffect cleanup", lease.cleanup);
    return;
  }
  const cleanupOpId = allocateOperationId();
  const cleanupStart = inspectionNow();
  const parentOperationId = causeCommitOpId ?? currentOperationId();
  try {
    withOperationFrame(cleanupOpId, cell.owner.id, () => {
      invokeUserFunction("useEffect cleanup", lease.cleanup);
    });
  } catch (error: unknown) {
    emitInspectionEvent({
      type: "effect-executed",
      modelId: cell.owner.id,
      hookIndex,
      phase: "cleanup",
      durationMs: Math.max(0, inspectionNow() - cleanupStart),
      error,
      operationId: cleanupOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: [],
    });
    throw error;
  }
  emitInspectionEvent({
    type: "effect-executed",
    modelId: cell.owner.id,
    hookIndex,
    phase: "cleanup",
    durationMs: Math.max(0, inspectionNow() - cleanupStart),
    operationId: cleanupOpId,
    ...(parentOperationId !== undefined ? { parentOperationId } : {}),
    causes: [],
  });
}

function releaseEffectCleanupLease(cell: EffectCell, lease: EffectCleanupLease): void {
  lease.status = "released";
  if (cell.cleanup === lease) cell.cleanup = undefined;
  lease.attempt.status = "released";
}

function activateExternalStore(cell: ExternalStoreCell, changed: boolean): void {
  if (!changed || !isCurrentCommittedHook(cell)) return;
  const generation = cell.nextGeneration;
  cell.nextGeneration += 1;
  const operationTarget = cell.operationTarget;
  const listener = () => {
    const activeCell = operationTarget.cell;
    if (
      activeCell === undefined ||
      operationTarget.owner.status !== "active" ||
      activeCell.generation !== generation ||
      activeCell.subscription?.generation !== generation ||
      activeCell.subscription.status !== "active"
    ) return;
    let changedSnapshot = true;
    try {
      const next = invokeUserFunction(
        "useSyncExternalStore notification getSnapshot",
        activeCell.getSnapshot,
      );
      changedSnapshot = !Object.is(next, activeCell.value);
    } catch {
      // A changed-check failure requests an authoritative evaluation read.
    }
    if (changedSnapshot) {
      if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
        const hookIndex = findInspectionHookIndex(operationTarget.owner, activeCell);
        const snapshotPath = getSnapshotNodeBySubscribe(activeCell.subscribe)?.path;
        const externalSource = currentExternalCauseDescriptor();
        const activeOpId = currentOperationId() ?? collectExternalUpstreamOperationIds(externalSource)[0];
        const reason = currentInspectionReason();
        pushPendingCause(operationTarget.owner, {
          kind: "external-store",
          ...(activeOpId !== undefined ? { operationId: activeOpId } : {}),
          modelId: operationTarget.owner.id,
          hookIndex,
          ...(snapshotPath !== undefined ? { snapshotPath } : {}),
          ...(externalSource !== undefined ? { externalSource } : {}),
          ...(reason !== undefined ? { reason } : {}),
        });
      }
      scheduleModel(operationTarget.owner, true);
    }
  };
  registerRetainedOperationForTests(listener, operationTarget);
  const unsubscribe = invokeUserFunction(
    "useSyncExternalStore subscribe",
    () => cell.subscribe(listener),
  );
  const subscription: ExternalStoreLease = {
    generation,
    unsubscribe,
    status: "pending",
  };
  if (!isCurrentCommittedHook(cell)) {
    consumeExternalStoreLease(cell, subscription);
    return;
  }
  cell.subscription = subscription;
  let changedSnapshot = true;
  try {
    const after = invokeUserFunction(
      "useSyncExternalStore post-subscribe getSnapshot",
      cell.getSnapshot,
    );
    changedSnapshot = !Object.is(after, cell.value);
  } catch {
    // A changed-check failure keeps the active lease and requests an authoritative evaluation read.
  }
  subscription.status = "active";
  cell.generation = generation;
  if (changedSnapshot) {
    if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
      const hookIndex = findInspectionHookIndex(cell.owner, cell);
      const snapshotPath = getSnapshotNodeBySubscribe(cell.subscribe)?.path;
      const externalSource = currentExternalCauseDescriptor();
      const reason = currentInspectionReason();
      pushPendingCause(cell.owner, {
        kind: "external-store",
        operationId: currentOrAllocatedOperationId(),
        modelId: cell.owner.id,
        hookIndex,
        ...(snapshotPath !== undefined ? { snapshotPath } : {}),
        ...(externalSource !== undefined ? { externalSource } : {}),
        ...(reason !== undefined ? { reason } : {}),
      });
    }
    scheduleModel(cell.owner, true);
  }
}

function consumeExternalStoreLease(cell: ExternalStoreCell, subscription: ExternalStoreLease): void {
  if (subscription.status === "released") return;
  subscription.status = "released";
  if (cell.subscription === subscription) cell.subscription = undefined;
  invokeUserFunction("useSyncExternalStore unsubscribe", subscription.unsubscribe);
}

function isCurrentCommittedHook(cell: EffectCell | ExternalStoreCell): boolean {
  return cell.owner.status === "active" && cell.owner.hooks.includes(cell);
}

function isCurrentEffectAttempt(cell: EffectCell, attempt: EffectActivationAttempt): boolean {
  return cell.attempt === attempt && isCurrentCommittedHook(cell);
}

// Detaches the instance from the targets it observes and returns those cells. Their setters keep working
// until the caller ends the relations, which it does after the instance's cleanup has run.
function releaseModelObservations(instance: RuntimeModelInstance): ModelObservationCell[] {
  const released: ModelObservationCell[] = [];
  for (const hook of instance.hooks) {
    if (hook.kind !== "model") continue;
    if (hook.target.observers?.delete(hook)) holdReleasedModelTarget(hook.target, hook);
    released.push(hook);
  }
  return released;
}

function invalidateModelObservers(instance: RuntimeModelInstance): void {
  if (instance.observers === undefined) {
    heldModelTargets.delete(instance);
    return;
  }
  const observers = [...instance.observers];
  instance.observers.clear();
  heldModelTargets.delete(instance);
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const opId = observing ? currentOrAllocatedOperationId() : 0;
  const reason = observing ? currentInspectionReason() : undefined;
  for (const observer of observers) {
    // The target is gone, so nothing is left for the relation's setter to reach.
    endModelRelation(observer.relation, observer);
    if (observer.owner.status === "active") {
      if (observing) {
        pushPendingCause(observer.owner, {
          kind: "model-disposed",
          operationId: opId,
          sourceModelId: instance.id,
          ...(reason !== undefined ? { reason } : {}),
        });
      }
      scheduleModel(observer.owner, true);
    }
  }
}

function runCommitPhaseOperation(operation: CommitPhaseOperation, pass: CommitPhasePass): void {
  const previousPass = currentCommitPhasePass;
  currentCommitPhasePass = pass;
  try {
    operation.run();
  } catch (error: unknown) {
    (pass.failures ??= []).push({ owner: operation.owner, error });
  } finally {
    currentCommitPhasePass = previousPass;
  }
}

function runCommitPhasePass(pass: CommitPhasePass): void {
  if (pass.cleanups !== undefined) {
    for (const operation of pass.cleanups) runCommitPhaseOperation(operation, pass);
  }
  if (pass.setups !== undefined) {
    for (const operation of pass.setups) runCommitPhaseOperation(operation, pass);
  }
  try {
    if (pass.failures !== undefined) routeCommitPhaseFailures(pass.failures);
  } finally {
    finalizeCommitPhaseInstances(pass);
  }
}

function finalizeCommitPhaseInstances(pass: CommitPhasePass): void {
  if (pass.finalizations === undefined || pass.finalizations.length === 0) return;
  for (const instance of new Set(pass.finalizations)) finalizeDisposedInstance(instance);
  pass.finalizations.splice(0);
}

function collectCommitPhaseDisposal(instance: RuntimeModelInstance, pass: CommitPhasePass): void {
  if (instance.status === "disposed" || instance.status === "disposing") return;
  rollbackTransactionRootsOwnedBy(instance);
  instance.status = "disposing";
  removeScheduledModel(instance);
  instance.scheduled = false;
  instance.independentActivationRequired = false;
  const releasedObservations = releaseModelObservations(instance);
  invalidateModelObservers(instance);

  invalidateModelConnections(instance);

  const effects: { cell: EffectCell; cleanup: EffectCleanupLease }[] = [];
  const resources: ResourceCell[] = [];
  const futures: FutureCell[] = [];
  const machines: MachineCell[] = [];
  const snapshots: SnapshotCell[] = [];
  for (const hook of instance.hooks) {
    if (hook.kind === "externalStore") {
      hook.generation = hook.nextGeneration;
      hook.nextGeneration += 1;
      const subscription = hook.subscription;
      hook.subscription = undefined;
      if (subscription !== undefined && subscription.status !== "released") {
        (pass.cleanups ??= []).push({
          owner: instance,
          run: () => consumeExternalStoreLease(hook, subscription),
        });
      }
    } else if (hook.kind === "resource") {
      hook.operationTarget.cleanupWindow = true;
      resources.push(hook);
    } else if (hook.kind === "future") {
      futures.push(hook);
    } else if (hook.kind === "machine") {
      machines.push(hook);
    } else if (hook.kind === "effect" && hook.cleanup !== undefined) {
      effects.push({ cell: hook, cleanup: hook.cleanup });
    } else if (hook.kind === "snapshot" && hook.lease.status === "active") {
      snapshots.push(hook);
    }
  }

  for (const { cell, cleanup } of effects) {
    (pass.cleanups ??= []).push({
      owner: instance,
      run: () => consumeEffectCleanup(cell, cleanup),
    });
  }
  for (const resource of resources) {
    (pass.cleanups ??= []).push({
      owner: instance,
      run: () => {
        emitResourceOwnerDisposeAbort(resource);
        disposeResourceCell(resource);
      },
    });
  }
  for (const future of futures) {
    (pass.cleanups ??= []).push({
      owner: instance,
      run: () => {
        emitFutureOwnerDisposeCancellations(future);
        disposeFutureCell(future);
      },
    });
  }
  for (const machine of machines) {
    (pass.cleanups ??= []).push({ owner: instance, run: () => disposeMachineCell(machine) });
  }
  // Release snapshots, end useModel relations, and transition to "disposed" after all cleanups complete.
  (pass.cleanups ??= []).push({
    owner: instance,
    run: () => {
      for (const hook of snapshots) {
        if (hook.lease.status === "active") {
          hook.lease.status = "released";
          releaseSnapshotOwner(hook.family);
        }
      }
      endModelRelations(releasedObservations);
      instance.endpoints = emptyModelMembers;
      instance.committedPortLayout = undefined;
      instance.status = "disposed";
    },
  });

  (pass.finalizations ??= []).push(instance);
}

interface CommitPhaseFailureGroup {
  readonly root: RuntimeModelInstance;
  readonly errors: unknown[];
  processed: boolean;
}

function projectCommitPhaseErrors(errors: readonly unknown[]): unknown {
  if (errors.length === 1) return errors[0];
  return new AggregateError(errors, "Multiple Behavon commit-phase lifecycle errors");
}

function routeCommitPhaseFailures(failures: readonly CommitPhaseFailure[]): void {
  if (failures.length === 0) return;
  const groups: CommitPhaseFailureGroup[] = [];
  const addFailure = ({ owner, error }: CommitPhaseFailure): void => {
    let group = groups.find((candidate) => candidate.root === owner);
    if (group === undefined) {
      group = { root: owner, errors: [], processed: false };
      groups.push(group);
    }
    group.errors.push(error);
  };
  for (const failure of failures) addFailure(failure);

  let rootFailure: unknown;
  let hasRootFailure = false;
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (group.processed) continue;
    group.processed = true;
    const disposalPass: CommitPhasePass = {
      cleanups: undefined,
      setups: undefined,
      failures: undefined,
      finalizations: undefined,
    };
    group.root.terminalError = projectCommitPhaseErrors(group.errors);
    group.root.hasTerminalError = true;
    try {
      collectCommitPhaseDisposal(group.root, disposalPass);
      if (disposalPass.cleanups !== undefined) {
        for (const operation of disposalPass.cleanups) runCommitPhaseOperation(operation, disposalPass);
      }
      if (disposalPass.failures !== undefined) {
        for (const failure of disposalPass.failures) group.errors.push(failure.error);
      }
    } finally {
      finalizeCommitPhaseInstances(disposalPass);
    }
    const projected = projectCommitPhaseErrors(group.errors);
    group.root.terminalError = projected;
    if (!hasRootFailure) {
      hasRootFailure = true;
      rootFailure = projected;
    } else {
      const prior = rootFailure instanceof AggregateError ? [...rootFailure.errors] : [rootFailure];
      const next = projected instanceof AggregateError ? [...projected.errors] : [projected];
      rootFailure = projectCommitPhaseErrors([...prior, ...next]);
    }
  }
  if (hasRootFailure) throw rootFailure;
}

// `stale`, when given, collects the source bucket of the connection instead of taking the connection
// out of it; the caller sweeps the collected buckets.
function invalidateConnection(
  record: ConnectionRecord,
  status: ConnectionRecord["status"],
  stale?: Map<ConnectionRecord[], EndpointHandle>,
): void {
  const wasActive = record.status === "active";
  if (wasActive) {
    activeConnections.delete(record);
    if (stale === undefined) removeIndexedConnection(record.source, record);
    else {
      const source = record.source;
      const bucket = source?.model.outboundConnections?.get(source.name);
      if (source !== null && bucket !== undefined) stale.set(bucket, source);
    }
    unlinkInboundConnection(record.destination, record);
  }
  if (record.status === "provisional" || record.status === "active") record.status = status;
  if (
    wasActive &&
    __BEHAVON_INSPECTOR__ &&
    hasInspectionSubscribers() &&
    record.source !== null &&
    record.destination !== null
  ) {
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    emitInspectionEvent({
      type: "connection-changed",
      modelId: record.owner.id,
      connectionId: record.id,
      ownerModelId: record.owner.id,
      sourceModelId: record.source.model.id,
      signal: record.source.name,
      destinationModelId: record.destination.model.id,
      slot: record.destination.name,
      change: "disconnected",
      status: record.status,
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
}

function disposeInstance(
  instance: RuntimeModelInstance,
  publicCall: boolean,
  deferredFinalizations?: Set<RuntimeModelInstance>,
): void {
  if (publicCall) requireOutsideRules();
  if (instance.status === "disposed" || instance.status === "disposing") {
    if (publicCall) throw new Error(`Behavon Model#${instance.id} dispose() called more than once`);
    return;
  }
  rollbackTransactionRootsOwnedBy(instance);
  instance.status = "disposing";
  const transactionFinalizations = deferredFinalizations ?? (
    currentContext?.transaction.phase === "evaluating"
      ? deferredFinalizationsOf(currentContext.transaction)
      : undefined
  );
  removeScheduledModel(instance);
  instance.scheduled = false;
  instance.independentActivationRequired = false;
  const releasedObservations = releaseModelObservations(instance);
  invalidateModelObservers(instance);

  invalidateModelConnections(instance);

  const cleanupErrors: unknown[] = [];
  const capture = (operation: () => void): void => {
    try {
      operation();
    } catch (error: unknown) {
      cleanupErrors.push(error);
    }
  };

  const externalStoreUnsubscribes: ExternalStoreLease[] = [];
  const resources: ResourceCell[] = [];
  const futures: FutureCell[] = [];
  const machines: MachineCell[] = [];
  for (const hook of instance.hooks) {
    if (hook.kind === "externalStore") {
      hook.generation = hook.nextGeneration;
      hook.nextGeneration += 1;
      const subscription = hook.subscription;
      hook.subscription = undefined;
      if (subscription !== undefined && subscription.status !== "released") {
        subscription.status = "released";
        externalStoreUnsubscribes.push(subscription);
      }
    } else if (hook.kind === "resource") {
      hook.operationTarget.cleanupWindow = true;
      resources.push(hook);
    } else if (hook.kind === "future") {
      futures.push(hook);
    } else if (hook.kind === "machine") {
      machines.push(hook);
    }
  }

  for (const subscription of externalStoreUnsubscribes) {
    capture(() => invokeUserFunction("useSyncExternalStore unsubscribe", subscription.unsubscribe));
  }

  for (const hook of instance.hooks) {
    if (hook.kind === "effect" && hook.cleanup !== undefined) {
      capture(() => consumeEffectCleanup(hook, hook.cleanup as EffectCleanupLease));
    }
  }
  for (const resource of resources) {
    capture(() => {
      emitResourceOwnerDisposeAbort(resource);
      disposeResourceCell(resource);
    });
  }
  for (const future of futures) {
    capture(() => {
      emitFutureOwnerDisposeCancellations(future);
      disposeFutureCell(future);
    });
  }
  for (const machine of machines) capture(() => disposeMachineCell(machine));
  for (const hook of instance.hooks) {
    if (hook.kind === "snapshot" && hook.lease.status === "active") {
      hook.lease.status = "released";
      releaseSnapshotOwner(hook.family);
    }
  }
  // The instance's own cleanup has run: its useModel setters stop working from here.
  endModelRelations(releasedObservations);

  instance.endpoints = emptyModelMembers;
  instance.committedPortLayout = undefined;
  instance.status = "disposed";
  if (transactionFinalizations !== undefined) transactionFinalizations.add(instance);
  else if (currentCommitPhasePass !== undefined) (currentCommitPhasePass.finalizations ??= []).push(instance);
  else finalizeDisposedInstance(instance);
  if (cleanupErrors.length === 1) throw cleanupErrors[0];
  if (cleanupErrors.length > 1) throw new AggregateError(cleanupErrors, "Multiple Behavon disposal cleanup errors");
}

function transactionStart(
  id: TransactionId,
  lockTargets: readonly StateId<unknown>[],
): void {
  requireOutsideRules();
  if (currentContext !== undefined) {
    throw new Error("Behavon.transaction.start cannot run while evaluating a Model");
  }
  startTransactionScope(requireTransactionIdentity(id, "start"), lockTargets, "start");
}

function startTransactionScope(
  identity: object,
  lockTargets: readonly StateId<unknown>[],
  apiName: "start" | "atomic",
): RuntimeTransactionScope {
  const owner = requireTransactionOwner(apiName);
  if (findOwnedTransactionEntry(identity, owner) !== undefined) {
    throw new Error("Behavon.transaction.start cannot reuse a TransactionId in the same Model instance");
  }
  if (!Array.isArray(lockTargets)) {
    throw new Error(`Behavon.transaction.${apiName} requires an array of StateIds`);
  }
  let labels: object[] | undefined;
  let cells: StateCell[] | undefined;
  let cellSet: Set<StateCell> | undefined;
  const stateApi = apiName === "start" ? "transaction.start" : "transaction.atomic";
  for (const target of lockTargets) {
    const label = requireStateIdentity(target, stateApi);
    const subject = mutableObserver.labeledSubject(owner, label) as StateCell | undefined;
    if (subject === undefined) {
      throw new Error(`Behavon.transaction.${apiName} StateId is not registered by this Model instance`);
    }
    if (cells === undefined || labels === undefined) {
      labels = [label];
      cells = [subject];
      continue;
    }
    if (cellSet !== undefined ? cellSet.has(subject) : cells.includes(subject)) continue;
    labels.push(label);
    cells.push(subject);
    if (cellSet !== undefined) cellSet.add(subject);
    else if (cells.length > smallLockListLength) cellSet = new Set(cells);
  }

  const parent = currentTransactionScope;
  if (parent !== undefined && parent.root.status !== "started") {
    throw new Error(`Behavon.transaction.${apiName} cannot join a completed root transaction`);
  }
  const root: RuntimeTransactionRoot = parent?.root ?? {
    status: "started",
    outer: undefined,
    scopes: [],
    cells: undefined,
    writes: undefined,
    deferred: undefined,
  };
  if (cells !== undefined) {
    for (const cell of cells) {
      const lockRoot = mutableObserver.lockRoot(cell);
      if (lockRoot !== undefined && lockRoot !== root) {
        throw new Error(`Behavon.transaction.${apiName} cannot relock a StateId held by another root transaction`);
      }
    }
  }

  const scope: RuntimeTransactionScope = {
    identity,
    owner,
    ownerKey: owner.transactionOwnerKey ??= createTransactionOwnerKey(),
    root,
    lockLabels: labels ?? noLockLabels,
    locks: cells ?? noLockedCells,
    lockSet: cellSet,
    status: "started",
    wrote: false,
  };
  if (root.outer === undefined) root.outer = scope;
  root.scopes.push(scope);
  if (cells !== undefined) {
    for (const cell of cells) {
      if (mutableObserver.lock(cell, root)) (root.cells ??= []).push(cell);
    }
  }
  storeOwnedTransactionScope(scope);
  scope.ownerKey.open.push(scope);
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const startTime = inspectionNow();
    setTransactionRootOperation(root, opId, startTime);
    const lockedStates: LockedStateDescriptor[] = scope.locks.map((cell) => {
      const hookIndex = findInspectionHookIndex(owner, cell);
      const stateIdPath = cell.label !== undefined ? getStateIdentityPath(cell.label) : undefined;
      return Object.freeze({
        modelId: owner.id,
        hookIndex,
        ...(stateIdPath !== undefined ? { stateIdPath } : {}),
      });
    });
    emitInspectionEvent({
      type: "transaction-started",
      modelId: owner.id,
      transactionKey: getTransactionScopeKey(scope),
      rootTransactionKey: getTransactionRootKey(root),
      nested: scope !== root.outer,
      lockedStates: Object.freeze(lockedStates),
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  return scope;
}

function transactionRun<Value>(id: TransactionId, body: (access: TransactionAccess) => Value): Value {
  requireOutsideRules();
  if (currentContext !== undefined) {
    throw new Error("Behavon.transaction.run cannot run while evaluating a Model");
  }
  const scope = requireOwnedTransactionScope(id, "run");
  return runTransactionScope(scope, body, "run");
}

function runTransactionScope<Value>(
  scope: RuntimeTransactionScope,
  body: (access: TransactionAccess) => Value,
  apiName: "run" | "atomic",
): Value {
  if (scope.status !== "started" || scope.root.status !== "started") {
    throw new Error("Behavon.transaction.run requires an active TransactionId");
  }
  if (typeof body !== "function") {
    throw new Error("Behavon.transaction.run requires a function body");
  }
  if (
    currentTransactionScope !== undefined &&
    currentTransactionScope.root !== scope.root
  ) {
    throw new Error("Behavon.transaction.run cannot overlap a different root transaction");
  }
  const previous = currentTransactionScope;
  const access: TransactionRunAccess = { scope, open: true };
  currentTransactionScope = scope;
  try {
    const api = createTransactionAccess(access);
    const result = invokeUserFunction("transaction.run body", () => body(api));
    if (isThenable(result)) {
      const thenableError = new Error(`Behavon.transaction.${apiName} requires a synchronous body`);
      rollbackTransactionScope(scope, "exception", thenableError);
      throw thenableError;
    }
    return result;
  } catch (error: unknown) {
    if (scope.root.status === "started") rollbackTransactionScope(scope, "exception", error);
    throw error;
  } finally {
    access.open = false;
    currentTransactionScope = previous;
  }
}

// What one run call shares with the get and set it hands to its body. open turns false when that run
// returns, so an access object kept from an earlier run stays closed.
interface TransactionRunAccess {
  readonly scope: RuntimeTransactionScope;
  open: boolean;
}

// get and set reach only the states this scope locked, and only while its run body executes on an active transaction.
function createTransactionAccess(access: TransactionRunAccess): TransactionAccess {
  return Object.freeze({
    get<State>(id: StateId<State>): State {
      const cell = lockedTransactionCell(access, id as StateId<unknown>, "get");
      return mutableObserver.transactionValue(access.scope.root, cell, applyQueuedStateUpdates) as State;
    },
    set<State>(id: StateId<State>, next: StateUpdate<State>): void {
      setTransactionState(access, id as StateId<unknown>, next as StateUpdate<unknown>);
    },
  });
}

function lockedTransactionCell(access: TransactionRunAccess, id: StateId<unknown>, api: "get" | "set"): StateCell {
  const scope = access.scope;
  if (!access.open || scope.status !== "started" || scope.root.status !== "started") {
    throw new Error(`Behavon transaction ${api} can be used only while its run body executes`);
  }
  // A StateId found in the scope's own short lock list was validated by start and names its state.
  if (scope.lockSet === undefined) {
    const index = scope.lockLabels.indexOf(id as unknown as object);
    if (index >= 0) return scope.locks[index]!;
  }
  const label = requireStateIdentity(id, `transaction ${api}`);
  const cell = mutableObserver.labeledSubject(scope.owner, label) as StateCell | undefined;
  if (cell === undefined || !scopeLocksCell(scope, cell)) {
    throw new Error(`Behavon transaction ${api} requires a StateId locked by this transaction.start`);
  }
  return cell;
}

// The value before the root's own writes: the committed value with the updates queued before the lock.
function applyQueuedStateUpdates(value: unknown, queue: readonly unknown[], start: number, end: number): unknown {
  return applyQueuedUpdates(value, queue as readonly StateUpdate<unknown>[], start, end, "useState functional updater");
}

function setTransactionState(access: TransactionRunAccess, id: StateId<unknown>, next: StateUpdate<unknown>): void {
  const cell = lockedTransactionCell(access, id, "set");
  const scope = access.scope;
  const root = scope.root;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const previousValue = observing || typeof next === "function"
    ? mutableObserver.transactionValue(root, cell, applyQueuedStateUpdates)
    : undefined;
  // The function runs at once, so the journal holds values and a function value stays a value at commit.
  const value = typeof next !== "function"
    ? next
    : currentContext === undefined
      ? (next as (previous: unknown) => unknown)(previousValue)
      : invokeUserFunction("transaction set updater", () => (next as (previous: unknown) => unknown)(previousValue));
  mutableObserver.write(root, scope, cell, value);
  if (observing) {
    recordTransactionStagedValue(root, cell, previousValue, value);
    const hookIndex = findInspectionHookIndex(scope.owner, cell);
    const stateIdPath = cell.label !== undefined ? getStateIdentityPath(cell.label) : undefined;
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    emitInspectionEvent({
      type: "transaction-staged",
      modelId: scope.owner.id,
      transactionKey: getTransactionScopeKey(scope),
      rootTransactionKey: getTransactionRootKey(root),
      hookIndex,
      ...(stateIdPath !== undefined ? { stateIdPath } : {}),
      previousValue,
      nextValue: value,
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
}

// Queued as an updater so that a function value is kept as a value at commit.
function constantStateUpdate(value: unknown): () => unknown {
  return () => value;
}

// Prepares each owner after the owners it observes. An owner is part of the commit while its key's
// commitState is not 0; every owner has a key because only its own transaction.start could lock its states.
function prepareTransactionalOwners(
  owners: readonly RuntimeModelInstance[],
  evaluation: EvaluationTransaction,
): void {
  if (owners.length === 1) {
    const owner = owners[0]!;
    prepareModel(owner, owner.input, evaluation);
    return;
  }
  for (const owner of owners) (owner.transactionOwnerKey as TransactionOwnerKey).commitState = 1;
  try {
    for (const owner of owners) prepareTransactionalOwner(owner, evaluation);
  } finally {
    for (const owner of owners) (owner.transactionOwnerKey as TransactionOwnerKey).commitState = 0;
  }
}

function prepareTransactionalOwner(owner: RuntimeModelInstance, evaluation: EvaluationTransaction): void {
  const key = owner.transactionOwnerKey as TransactionOwnerKey;
  if (key.commitState === 3) return;
  if (key.commitState === 2) {
    throw new Error("Behavon transaction cannot commit a cyclic Model observation graph");
  }
  key.commitState = 2;
  for (const target of observationTargets(owner, evaluation)) {
    const targetKey = target.transactionOwnerKey;
    if (targetKey !== undefined && targetKey.commitState !== 0) prepareTransactionalOwner(target, evaluation);
  }
  key.commitState = 1;
  prepareModel(owner, owner.input, evaluation);
  key.commitState = 3;
}

function commitRuntimeTransactionRoot(root: RuntimeTransactionRoot): void {
  // Scopes rolled back on their own are left out; their writes are already gone from the journal.
  let includedScopes: readonly RuntimeTransactionScope[] = root.scopes;
  for (const scope of includedScopes) {
    if (scope.status !== "rolledback") continue;
    includedScopes = root.scopes.filter((candidate) => candidate.status !== "rolledback");
    break;
  }
  const writes = root.writes;
  const observing = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers();
  const rootInfo = observing ? getTransactionRootOperation(root) : undefined;
  const rootKey = observing ? getTransactionRootKey(root) : 0;
  const outerKey = observing && root.outer !== undefined ? getTransactionScopeKey(root.outer) : rootKey;
  const outerModelId = root.outer?.owner.id ?? 0;

  if (writes === undefined) {
    if (observing) consumeTransactionStagedValues(root);
    for (const scope of includedScopes) scope.status = "committed";
    const txCommitOpId = observing ? allocateOperationId() : 0;
    const parentOperationId = observing ? currentOperationId() : undefined;
    if (observing) {
      withOperationFrame(txCommitOpId, outerModelId, () => completeTransactionRoot(root));
      const durationMs = rootInfo?.startTime !== undefined
        ? Math.max(0, inspectionNow() - rootInfo.startTime)
        : 0;
      emitInspectionEvent({
        type: "transaction-committed",
        modelId: outerModelId,
        transactionKey: outerKey,
        rootTransactionKey: rootKey,
        nested: false,
        participantModelIds: Object.freeze(
          [...new Set(includedScopes.map((scope) => scope.owner.id))],
        ),
        changes: Object.freeze([]),
        durationMs,
        operationId: txCommitOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: rootInfo?.operationId !== undefined
          ? [{
              kind: "transaction",
              operationId: rootInfo.operationId,
              transactionKey: outerKey,
              rootTransactionKey: rootKey,
              role: "commit",
            }]
          : attachContextCauses(),
      });
    } else {
      completeTransactionRoot(root);
    }
    return;
  }

  // One pass over the journal. States and owners are taken in the order of their first write, and every
  // write is queued behind the updates the state already had, in the order the writes were made.
  const owners: RuntimeModelInstance[] = [];
  let ownerSet: Set<RuntimeModelInstance> | undefined;
  const cells: StateCell[] = [];
  const baselines: number[] = [];
  const stagedValues = observing ? consumeTransactionStagedValues(root) : undefined;
  const recordedChanges: TransactionStateChange[] = [];
  for (const write of writes) {
    const cell = write.subject as StateCell;
    if (mutableObserver.beginQueueing(root, cell)) {
      const owner = mutableObserver.owner(cell) as RuntimeModelInstance;
      if (owner.status !== "active") {
        for (let index = 0; index < cells.length; index += 1) {
          mutableObserver.discardSuffix(cells[index]!, baselines[index]!);
        }
        rollbackTransactionRoot(root, "owner-disposed");
        throw new Error("Behavon transaction cannot commit state owned by a disposed Model");
      }
      if (owner !== owners[owners.length - 1] && !(ownerSet !== undefined ? ownerSet.has(owner) : owners.includes(owner))) {
        owners.push(owner);
        if (ownerSet !== undefined) ownerSet.add(owner);
        else if (owners.length > smallLockListLength) ownerSet = new Set(owners);
      }
      cells.push(cell);
      baselines.push(mutableObserver.queuedUpdateCount(cell));
      if (observing) {
        const staged = stagedValues?.get(cell);
        const hookIndex = findInspectionHookIndex(owner, cell);
        const stateIdPath = cell.label !== undefined ? getStateIdentityPath(cell.label) : undefined;
        if (staged !== undefined) {
          recordedChanges.push(Object.freeze({
            modelId: owner.id,
            hookIndex,
            ...(stateIdPath !== undefined ? { stateIdPath } : {}),
            previousValue: staged.previousValue,
            nextValue: staged.nextValue,
          }));
        }
      }
    }
    mutableObserver.enqueue(cell, constantStateUpdate(write.value));
  }
  const txCommitOpId = observing ? allocateOperationId() : 0;
  const parentOperationId = observing ? currentOperationId() : undefined;
  const reason = observing ? currentInspectionReason() : undefined;
  // The commit evaluates every owner itself. If it fails, the survivors still need the reevaluation
  // they had been scheduled for before it: updates queued earlier stay in their queues.
  let priorSchedules: Map<RuntimeModelInstance, boolean> | undefined;
  for (const owner of owners) {
    if (owner.scheduled) (priorSchedules ??= new Map()).set(owner, owner.independentActivationRequired);
    removeScheduledModel(owner);
    owner.scheduled = false;
    owner.independentActivationRequired = false;
    if (observing) {
      pushPendingCause(owner, {
        kind: "transaction",
        operationId: txCommitOpId,
        transactionKey: outerKey,
        rootTransactionKey: rootKey,
        role: "commit",
        ...(reason !== undefined ? { reason } : {}),
      });
    }
  }

  const evaluation = createTransaction();
  const executeCommit = (): void => {
    try {
      try {
        prepareTransactionalOwners(owners, evaluation);
        assertTransactionOwnersCommittable(evaluation);
        commitTransaction(evaluation, () => {
          for (const scope of includedScopes) scope.status = "committed";
          completeTransactionRoot(root);
        });
      } catch (error: unknown) {
        if (evaluation.phase === "committed") throw error;
        if (__BEHAVON_INSPECTOR__) completeTransactionEvaluations(evaluation, "error", error);
        abortTransaction(evaluation);
        for (let index = 0; index < cells.length; index += 1) {
          mutableObserver.discardSuffix(cells[index]!, baselines[index]!);
        }
        rollbackTransactionRoot(root, "exception", error);
        const failureOwner = evaluation.failureOwner ?? owners[0];
        if (failureOwner !== undefined) terminateModel(failureOwner, error);
        if (priorSchedules !== undefined) {
          for (const [owner, independentActivationRequired] of priorSchedules) {
            if (owner.status === "active") scheduleModel(owner, independentActivationRequired);
          }
        }
        throw error;
      }
    } finally {
      finalizeEvaluationTransaction(evaluation);
    }
  };

  if (observing) {
    let commitError: unknown;
    let hasCommitError = false;
    try {
      withOperationFrame(txCommitOpId, outerModelId, () => runCommitWithDeferredSnapshotNotifications(executeCommit));
    } catch (error: unknown) {
      commitError = error;
      hasCommitError = true;
    }
    if (!hasCommitError || evaluation.phase === "committed") {
      const durationMs = rootInfo?.startTime !== undefined
        ? Math.max(0, inspectionNow() - rootInfo.startTime)
        : 0;
      const participantIds = new Set<number>([
        ...includedScopes.map((scope) => scope.owner.id),
        ...owners.map((owner) => owner.id),
      ]);
      emitInspectionEvent({
        type: "transaction-committed",
        modelId: outerModelId,
        transactionKey: outerKey,
        rootTransactionKey: rootKey,
        nested: false,
        participantModelIds: Object.freeze([...participantIds]),
        changes: Object.freeze(recordedChanges),
        durationMs,
        operationId: txCommitOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: rootInfo?.operationId !== undefined
          ? [{
              kind: "transaction",
              operationId: rootInfo.operationId,
              transactionKey: outerKey,
              rootTransactionKey: rootKey,
              role: "commit",
              ...(reason !== undefined ? { reason } : {}),
            }]
          : attachContextCauses(),
      });
    }
    if (hasCommitError) throw commitError;
  } else {
    runCommitWithDeferredSnapshotNotifications(executeCommit);
  }
}

function transactionCommit(id: TransactionId): void {
  requireOutsideRules();
  if (currentContext !== undefined) {
    throw new Error("Behavon.transaction.commit cannot run while evaluating a Model");
  }
  const scope = requireCommitTransactionScope(id);
  if (scope.status !== "started" || scope.root.status !== "started") {
    throw new Error("Behavon.transaction.commit requires an active TransactionId");
  }
  completeTransactionScope(scope, "commit");
}

function completeTransactionScope(scope: RuntimeTransactionScope, apiName: "commit" | "atomic"): void {
  if (scope !== scope.root.outer) {
    scope.status = "committed";
    return;
  }
  for (const candidate of scope.root.scopes) {
    if (candidate !== scope && candidate.status === "started") {
      const error = new Error(`Behavon.transaction.${apiName} cannot complete a root with an active nested transaction`);
      if (apiName === "atomic") rollbackTransactionRoot(scope.root, "exception", error);
      throw error;
    }
  }
  commitRuntimeTransactionRoot(scope.root);
}

function transactionRollback(id: TransactionId): void {
  requireOutsideRules();
  if (currentContext !== undefined) {
    throw new Error("Behavon.transaction.rollback cannot run while evaluating a Model");
  }
  const scope = requireOwnedTransactionScope(id, "rollback");
  if (scope.status !== "started" || scope.root.status !== "started") {
    throw new Error("Behavon.transaction.rollback requires an active TransactionId");
  }
  rollbackTransactionScope(scope);
}

function transactionAtomic(
  states: readonly StateId<unknown>[],
  body: (access: TransactionAccess) => boolean,
): boolean {
  requireOutsideRules();
  if (currentContext !== undefined) {
    throw new Error("Behavon.transaction.atomic cannot run while evaluating a Model");
  }
  if (typeof body !== "function") {
    throw new Error("Behavon.transaction.atomic requires a function body");
  }
  const scope = startTransactionScope(createTransactionIdentity(), states, "atomic");
  const result = runTransactionScope(scope, body, "atomic");
  if (result !== true) {
    rollbackTransactionScope(scope);
    return false;
  }
  if (scope.status !== "started" || scope.root.status !== "started") {
    throw new Error("Behavon.transaction.atomic cannot commit a transaction that was rolled back while its body ran");
  }
  completeTransactionScope(scope, "atomic");
  return true;
}

export const transaction = Object.freeze({
  atomic: transactionAtomic,
  start: transactionStart,
  run<Body extends TransactionBody>(
    id: TransactionId,
    body: Body & SynchronousTransactionBody<Body>,
  ): ReturnType<Body> {
    return transactionRun(id, body) as ReturnType<Body>;
  },
  commit: transactionCommit,
  rollback: transactionRollback,
}) satisfies TransactionApi;

export function useState<State = undefined>(): readonly [State | undefined, StateSetter<State | undefined>];
export function useState<State>(initial: State | (() => State)): readonly [State, StateSetter<State>];
export function useState<State>(
  initial?: State | (() => State),
): readonly [State | undefined, StateSetter<State | undefined>] {
  return useStateInternal(initial, undefined, "useState");
}

export function useLabelState<State>(
  id: StateId<State>,
  initial: State | (() => State),
): readonly [State, StateSetter<State>] {
  requireContext("useLabelState");
  const label = requireStateIdentity(id, "useLabelState");
  return useStateInternal(initial, label, "useLabelState") as readonly [State, StateSetter<State>];
}

function useStateInternal<State>(
  initial: State | (() => State) | undefined,
  label: object | undefined,
  api: "useState" | "useLabelState",
): readonly [State | undefined, StateSetter<State | undefined>] {
  const context = requireContext(api);
  const existing = activeHook(context, "state") as StateCell | undefined;
  let cell: StateCell;
  if (existing === undefined) {
    cell = {} as StateCell;
    const operationTarget = createRetainedOperationTarget(context.instance, {
      kind: "stateSetter",
      owner: context.instance,
      cell: undefined,
    } as StateOperationTarget);
    const setter: StateSetter<unknown> = (update) => {
      invokeRetainedModelUpdate("useState", operationTarget, update);
    };
    Object.assign(cell, {
      kind: "state" as const,
      owner: context.instance,
      label,
      value: typeof initial === "function"
        ? invokeUserFunction("useState lazy initializer", initial as () => State)
        : initial,
      queue: [],
      setter,
      operationTarget,
      draft: undefined,
    });
    mutableObserver.register(cell, context.instance);
    if (label !== undefined) mutableObserver.registerLabel(cell, context.instance, label);
    operationTarget.cell = cell;
    registerRetainedOperationForTests(setter, operationTarget);
  } else {
    cell = existing;
    if (cell.label !== label) {
      if (cell.label !== undefined && label !== undefined) {
        throw new Error("Behavon.useLabelState StateId changed at the same Hook position");
      }
      throw new Error(
        `Behavon state Hook changed between ${cell.label === undefined ? "useState" : "useLabelState"} and ${api}`,
      );
    }
    if (label !== undefined) mutableObserver.registerLabel(cell, context.instance, label);
  }
  const progress = context.stateProgress.size === 0 ? undefined : context.stateProgress.get(cell);
  const baseValue = progress === undefined ? mutableObserver.value(cell) : progress.value;
  const baseConsumed = progress === undefined ? 0 : progress.consumed;
  const consumed = mutableObserver.queuedUpdateCount(cell);
  // No update queued since the last attempt: the value stays and no copy is needed.
  const value = consumed === baseConsumed
    ? baseValue
    : applyQueuedUpdates(
        baseValue,
        mutableObserver.queue<StateUpdate<unknown>>(cell),
        baseConsumed,
        consumed,
        "useState functional updater",
      );
  if (consumed > 0 && context.draft.updateState !== "changed") {
    const committedValue = progress === undefined ? baseValue : mutableObserver.value(cell);
    context.draft.updateState = Object.is(value, committedValue) ? "same" : "changed";
  }
  let stateDraft = cell.draft;
  if (stateDraft === undefined) cell.draft = stateDraft = { kind: "state", cell, value, consumed };
  else {
    stateDraft.value = value;
    stateDraft.consumed = consumed;
  }
  context.draft.hooks.push(stateDraft);
  context.hookIndex += 1;
  return [value as State | undefined, cell.setter as StateSetter<State | undefined>];
}

export function useReducer<State, ActionArgs extends ReducerActionArgs>(
  reducer: Reducer<State, ActionArgs>,
  initialState: State,
): readonly [State, ReducerDispatch<ActionArgs>];
export function useReducer<State, InitialArg, ActionArgs extends ReducerActionArgs>(
  reducer: Reducer<State, ActionArgs>,
  initialArg: InitialArg,
  initializer: (initialArg: InitialArg) => State,
): readonly [State, ReducerDispatch<ActionArgs>];
export function useReducer<State, InitialArg, ActionArgs extends ReducerActionArgs>(
  reducer: Reducer<State, ActionArgs>,
  initialArg: InitialArg,
  initializer?: (initialArg: InitialArg) => State,
): readonly [State, ReducerDispatch<ActionArgs>] {
  const context = requireContext("useReducer");
  if (typeof reducer !== "function") {
    throw new Error("Behavon.useReducer requires a reducer function");
  }
  if (initializer !== undefined && typeof initializer !== "function") {
    throw new Error("Behavon.useReducer initializer must be a function when provided");
  }
  const existing = activeHook(context, "reducer") as ReducerCell | undefined;
  let cell: ReducerCell;
  if (existing === undefined) {
    cell = {} as ReducerCell;
    const operationTarget = createRetainedOperationTarget(context.instance, {
      kind: "reducerDispatch",
      owner: context.instance,
      cell: undefined,
    } as ReducerOperationTarget);
    const dispatch: ReducerDispatch<ReducerActionArgs> = (...action) => {
      if (action.length > 1) {
        throw new Error("Behavon.useReducer dispatch accepts zero or one action argument");
      }
      invokeRetainedReducerDispatch(operationTarget, action);
    };
    Object.assign(cell, {
      kind: "reducer" as const,
      owner: context.instance,
      value: initializer === undefined
        ? initialArg
        : invokeUserFunction("useReducer initializer", () => initializer(initialArg)),
      queue: [],
      dispatch,
      operationTarget,
      draft: undefined,
    });
    mutableObserver.register(cell, context.instance);
    operationTarget.cell = cell;
    registerRetainedOperationForTests(dispatch, operationTarget);
  } else {
    cell = existing;
  }
  const progress = context.stateProgress.size === 0 ? undefined : context.stateProgress.get(cell);
  const baseValue = (progress === undefined ? mutableObserver.value(cell) : progress.value) as State;
  let value = baseValue;
  const baseConsumed = progress === undefined ? 0 : progress.consumed;
  const consumed = mutableObserver.queuedUpdateCount(cell);
  // Read in place: see applyQueuedUpdates for why the range cannot change under the loop.
  if (consumed !== baseConsumed) {
    const actions = mutableObserver.queue<ReducerActionArgs>(cell);
    for (let index = baseConsumed; index < consumed; index += 1) {
      const action = actions[index] as ReducerActionArgs;
      value = invokeUserFunction(
        "useReducer reducer",
        () => reducer(value, ...action as ActionArgs),
      );
    }
  }
  if (consumed > 0 && context.draft.updateState !== "changed") {
    const committedValue = progress === undefined ? baseValue : mutableObserver.value(cell);
    context.draft.updateState = Object.is(value, committedValue) ? "same" : "changed";
  }
  let reducerDraft = cell.draft;
  if (reducerDraft === undefined) cell.draft = reducerDraft = { kind: "reducer", cell, value, consumed };
  else {
    reducerDraft.value = value;
    reducerDraft.consumed = consumed;
  }
  context.draft.hooks.push(reducerDraft);
  context.hookIndex += 1;
  return [value, cell.dispatch as ReducerDispatch<ActionArgs>];
}

/**
 * Returns `[state, setAt, dirty]`. Calls to `setAt` apply in order within a batch.
 * A direct value replaces the selected path (`[]` replaces the entire array).
 * Reading `state` again still reads the same snapshot. To accumulate changes,
 * use `setAt([0], prev => prev + 1)` for each increment.
 * Starting at 0, incrementing and then setting `state[0] + 5` gives 5.
 * Reversing those calls gives 6.
 */
export function useArrayState<State extends ArrayStateContainer>(
  initial: State | (() => State),
): ArrayStateHandle<State> {
  const context = requireContext("useArrayState");
  const existing = activeHook(context, "arrayState") as ArrayStateCell | undefined;
  let cell: ArrayStateCell;
  if (existing === undefined) {
    const initialValue = typeof initial === "function"
      ? invokeUserFunction("useArrayState lazy initializer", initial as () => State)
      : initial;
    if (!isArrayStateContainer(initialValue, true)) {
      throw new Error("Behavon.useArrayState initial state must be an array");
    }
    cell = {} as ArrayStateCell;
    const operationTarget = createRetainedOperationTarget(context.instance, {
      kind: "arrayStateSetter",
      owner: context.instance,
      cell: undefined,
    } as ArrayStateOperationTarget);
    const setAt = (...args: readonly unknown[]): void => {
      assertSetterEvaluationOwner("useArrayState", operationTarget.owner);
      if (args.length !== 2) {
        throw new Error("Behavon.useArrayState setter requires a path array and an update");
      }
      const path = normalizeArrayStatePath(args[0]);
      invokeRetainedArrayStateUpdate(operationTarget, { path, update: args[1] });
    };
    // Same route as setAt([], previous => next); the function takes and returns { array, dirty }.
    (setAt as { unsafe?: (update: unknown) => void }).unsafe = (update: unknown): void => {
      assertSetterEvaluationOwner("useArrayState", operationTarget.owner);
      invokeRetainedArrayStateUpdate(operationTarget, { path: [], update, unsafe: true });
    };
    Object.assign(cell, {
      kind: "arrayState" as const,
      owner: context.instance,
      draft: undefined,
      value: initialValue,
      queue: [],
      setAt,
      operationTarget,
      hasCommitted: false,
    });
    mutableObserver.register(cell, context.instance);
    operationTarget.cell = cell;
    registerRetainedOperationForTests(setAt, operationTarget);
  } else {
    cell = existing;
  }
  const committedState = mutableObserver.value<ArrayStateContainer>(cell);
  const progress = context.stateProgress.size === 0 ? undefined : context.stateProgress.get(cell);
  const consumed = mutableObserver.queuedUpdateCount(cell);
  // Read in place: see applyQueuedUpdates for why the range cannot change under the loop.
  const applied = applyArrayStateUpdates(
    committedState,
    (progress === undefined ? committedState : progress.value) as ArrayStateContainer,
    progress?.touched,
    mutableObserver.queue<ArrayStateQueueEntry>(cell),
    cell.hasCommitted,
    (updater, previous) => invokeUserFunction("useArrayState functional updater", () => updater(previous)),
    progress?.marks,
    progress === undefined ? 0 : progress.consumed,
    consumed,
  );
  if (consumed > 0 && context.draft.updateState !== "changed") {
    const same = Object.is(applied.value, committedState)
      && (applied.marks === undefined || applied.marks.isEmpty);
    context.draft.updateState = same ? "same" : "changed";
  }
  let arrayDraft = cell.draft;
  if (arrayDraft === undefined) {
    cell.draft = arrayDraft = {
      kind: "arrayState",
      cell,
      value: applied.value,
      consumed,
      touched: applied.touched,
      marks: applied.marks,
    };
  } else {
    arrayDraft.value = applied.value;
    arrayDraft.consumed = consumed;
    arrayDraft.touched = applied.touched;
    arrayDraft.marks = applied.marks;
  }
  context.draft.hooks.push(arrayDraft);
  context.hookIndex += 1;
  return [
    applied.value as ReadonlyArrays<State>,
    cell.setAt as ArrayStateSetter<State>,
    applied.dirty,
  ];
}

export function useMutable<State>(initial: State): MutableHandle<State> {
  return mutableSlot(initial, false);
}

function mutableSlot<State>(initial: State, selection: boolean): MutableHandle<State> {
  const context = requireContext(selection ? "useSelection" : "useMutable");
  const existing = activeHook(context, "mutable") as MutableCell | undefined;
  if (existing && !!existing.selection !== selection) throw new Error("Behavon hook order changed: useSelection/useMutable");
  let cell: MutableCell;
  if (existing === undefined) {
    cell = {} as MutableCell;
    const operationTarget = createRetainedOperationTarget(context.instance, {
      kind: "mutableHandle",
      owner: context.instance,
      cell: undefined,
    } as MutableOperationTarget);
    const get = (): State => requireLiveMutableCell(operationTarget).value as State;
    const set = (update: StateUpdate<State>): void => {
      invokeMutableUpdate(operationTarget, update);
    };
    const handle: MutableHandle<State> = Object.freeze({ get, set });
    Object.assign(cell, {
      kind: "mutable" as const,
      owner: context.instance,
      value: initial,
      handle,
      operationTarget,
      draft: undefined,
    });
    operationTarget.cell = cell;
    if (selection) Object.assign(cell, { selection, value: createSelectionTool(context.instance.id, get) });
    registerRetainedOperationForTests(get, operationTarget);
    registerRetainedOperationForTests(set, operationTarget);
  } else cell = existing;
  context.draft.hooks.push(cell.draft ??= { kind: "mutable", cell });
  context.hookIndex += 1;
  return cell.handle as MutableHandle<State>;
}

function createSelectionTool(owner: number, read: () => unknown) {
  return selectionTool(owner, read, fn => {
    requireOutsideRules();
    if (currentContext) throw new Error("Selection edits require a callback or effect outside Model evaluation");
    return invokeUserFunction("useSelection", fn);
  });
}

export function useSelection<T, C = T, N extends object = object>(): SelectionTool<T, C, N> {
  return mutableSlot<unknown>(undefined, true).get() as SelectionTool<T, C, N>;
}

// Only useRules passes this array, so its identity marks the Hook position as a rules one.
const rulesDependencies: readonly unknown[] = Object.freeze([]);

export function useMemo<Value>(factory: () => Value, dependencies: readonly unknown[]): Value {
  const context = requireContext("useMemo");
  const existing = activeHook(context, "memo") as MemoCell | undefined;
  const previousAttempt = context.previousAttemptHooks?.[context.hookIndex];
  const dependencyLength = dependencies.length;
  const rules = dependencies === rulesDependencies;
  if (existing !== undefined && existing.rules !== rules) throw new Error("Changed rules Hook");
  if (existing !== undefined) assertDependencyShape(context, "useMemo", existing.dependencyLength, dependencyLength);
  let recomputed = false;
  const value = previousAttempt?.kind === "memo"
    ? sameDependencies(previousAttempt.dependencies, dependencies)
      ? previousAttempt.value
      : (recomputed = true, invokeUserFunction("useMemo factory", factory))
    : existing !== undefined &&
      !context.provisionalHooks.has(existing) &&
      sameDependencies(existing.dependencies, dependencies)
    ? existing.value
    : (recomputed = true, invokeUserFunction("useMemo factory", factory));
  const cell: MemoCell = existing ?? {
    kind: "memo" as const,
    rules,
    owner: context.instance,
    value,
    dependencies,
    dependencyLength,
    draft: undefined,
  };
  if (__BEHAVON_INSPECTOR__ && recomputed) recordMemoComputation(cell);
  // previousAttempt above may be this same object. It is read before this write.
  let memoDraft = cell.draft;
  if (memoDraft === undefined) cell.draft = memoDraft = { kind: "memo", cell, value, dependencies };
  else {
    memoDraft.value = value;
    memoDraft.dependencies = dependencies;
  }
  context.draft.hooks.push(memoDraft);
  context.hookIndex += 1;
  return value as Value;
}

export function useCallback<Callback extends Function>(
  callback: Callback,
  dependencies: readonly unknown[],
): Callback {
  const context = requireContext("useCallback");
  const existing = activeHook(context, "callback") as CallbackCell | undefined;
  const previousAttempt = context.previousAttemptHooks?.[context.hookIndex];
  const dependencyLength = dependencies.length;
  if (existing !== undefined) assertDependencyShape(context, "useCallback", existing.dependencyLength, dependencyLength);
  const version = previousAttempt?.kind === "callback"
    ? sameDependencies(previousAttempt.dependencies, dependencies)
      ? previousAttempt.version
      : createCallbackVersion(context.instance, callback as unknown as UnknownCallback)
    : existing !== undefined &&
      !context.provisionalHooks.has(existing) &&
      sameDependencies(existing.dependencies, dependencies)
    ? existing.version
    : createCallbackVersion(context.instance, callback as unknown as UnknownCallback);
  const cell: CallbackCell = existing ?? {
    kind: "callback" as const,
    owner: context.instance,
    version,
    dependencies,
    dependencyLength,
    draft: undefined,
  };
  // previousAttempt above may be this same object. It is read before this write.
  let callbackDraft = cell.draft;
  if (callbackDraft === undefined) cell.draft = callbackDraft = { kind: "callback", cell, version, dependencies };
  else {
    callbackDraft.version = version;
    callbackDraft.dependencies = dependencies;
  }
  context.draft.hooks.push(callbackDraft);
  context.hookIndex += 1;
  lastCreatedVersion = version;
  return version.callable as unknown as Callback;
}

function createCallbackVersion(owner: RuntimeModelInstance, callback: UnknownCallback): CallbackVersion {
  const version = new CallbackVersion(owner, callback);
  const callable = new Proxy(callback, version);
  version.callable = callable;
  new CallbackStamp(callable, version);
  return version;
}

export function useEffect(
  effect: () => void | (() => void),
  dependencies?: readonly unknown[],
): void {
  const context = requireContext("useEffect");
  const existing = activeHook(context, "effect") as EffectCell | undefined;
  const dependencyLength = dependencies?.length;
  if (existing !== undefined) assertDependencyShape(context, "useEffect", existing.dependencyLength, dependencyLength);
  const changed = existing === undefined || context.provisionalHooks.has(existing) || dependencies === undefined ||
    !sameDependencies(existing.dependencies as DependencyList, dependencies);
  const cell = existing ?? {
    kind: "effect" as const,
    owner: context.instance,
    effect,
    dependencies,
    dependencyLength,
    cleanup: undefined,
    attempt: undefined,
    nextAttemptGeneration: 1,
  };
  context.draft.hooks.push({ kind: "effect", cell, effect, dependencies, changed });
  context.hookIndex += 1;
}

function createResourceIdentity<Type>(): Type {
  return Object.freeze({}) as Type;
}

const futureDiagnosticListeners = new Set<(diagnostic: FutureDiagnostic) => void>();
export const futureDiagnostics: OccurrenceSource<FutureDiagnostic> = Object.freeze({
  subscribe(listener: (diagnostic: FutureDiagnostic) => void): () => void {
    if (typeof listener !== "function") throw new Error("Behavon.futureDiagnostics.subscribe requires a function");
    futureDiagnosticListeners.add(listener);
    return () => futureDiagnosticListeners.delete(listener);
  },
});

function createFutureChannel<Payload>(target: FutureOperationTarget): FutureOccurrenceChannel<Payload> {
  const listeners = new Set<(payload: Payload) => void>();
  return {
    listeners,
    source: Object.freeze({
      subscribe(listener: (payload: Payload) => void): () => void {
        requireFutureTarget(target, "useFuture occurrence subscription");
        if (typeof listener !== "function") throw new Error("Behavon.useFuture occurrence subscribe requires a function");
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }),
  };
}

function requireFutureTarget(target: FutureOperationTarget, operation: string): FutureCell {
  const cell = target.cell;
  if (cell === undefined || target.owner === undefined || cell.disposed) {
    throw new Error(`Behavon.useFuture handle requires a live Model instance during ${operation}`);
  }
  return cell;
}

function emitFuture<Payload>(channel: FutureOccurrenceChannel<Payload>, name: string, payload: Payload): void {
  for (const listener of [...channel.listeners]) {
    invokeUserFunction(`useFuture ${name} listener`, () => listener(payload));
  }
}

function emitFutureDiagnostic(diagnostic: FutureDiagnostic): void {
  for (const listener of [...futureDiagnosticListeners]) {
    try {
      invokeUserFunction("useFuture diagnostic listener", () => listener(diagnostic));
    } catch (error: unknown) {
      reportUncaughtError(error);
    }
  }
}

function createFutureRun(input: unknown): RuntimeFutureRun {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((fulfill, fail) => {
    resolve = fulfill;
    reject = fail;
  });
  return {
    id: Object.freeze({}) as FutureRunId, input, resolve, reject, promise,
    controller: undefined, factory: undefined, phase: "queued", valid: true,
    cancellation: undefined, underlyingSettled: false, completionSettled: false,
    terminalPublicationStarted: false,
  };
}

function futureTransitionSnapshot(transition: FutureTransition): FutureSnapshot<unknown> {
  return transition.snapshot;
}

function requestFutureTransition(
  cell: FutureCell,
  run: RuntimeFutureRun,
  kind: FutureTransition["kind"],
  value?: unknown,
): void {
  if (cell.disposed || cell.operationTarget.owner === undefined) return;
  if (cell.transition !== undefined) throw new Error("Behavon.useFuture attempted overlapping snapshot transitions");
  const snapshot: FutureSnapshot<unknown> = kind === "pending"
    ? Object.freeze({ status: "pending" })
    : kind === "fulfilled"
      ? Object.freeze({ status: "fulfilled", value })
      : Object.freeze({ status: "rejected", reason: value });
  cell.transition = {
    version: cell.nextTransitionVersion,
    run,
    kind,
    value,
    snapshot,
  };
  cell.nextTransitionVersion += 1;
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const hookIndex = findInspectionHookIndex(cell.owner, cell);
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    setFutureTransitionOperation(cell.transition, opId);
    const runKey = getFutureRunKey(run);
    const startedByOperationId = getFutureRunOriginOperation(run);
    const reason = currentInspectionReason();
    emitInspectionEvent({
      type: "future-transition",
      modelId: cell.owner.id,
      hookIndex,
      runKey,
      concurrency: cell.concurrency,
      transition: kind,
      ...(startedByOperationId !== undefined ? { startedByOperationId } : {}),
      input: run.input,
      ...(kind === "fulfilled" ? { value } : {}),
      ...(kind === "rejected" ? { error: value } : {}),
      ...(run.cancellation !== undefined ? { cancellationKind: run.cancellation.kind } : {}),
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    pushPendingCause(cell.owner, {
      kind: "future",
      operationId: opId,
      ...(startedByOperationId !== undefined ? { startedByOperationId } : {}),
      modelId: cell.owner.id,
      hookIndex,
      runKey,
      transition: kind,
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  scheduleModel(cell.owner, true);
}

function reportLateFutureRejection(cell: FutureCell, run: RuntimeFutureRun, error: unknown): void {
  const cancellation = run.cancellation;
  if (cancellation === undefined) return;
  if (
    error === cancellation ||
    (cancellation.cause !== undefined && error === cancellation.cause) ||
    (error instanceof DOMException && error.name === "AbortError")
  ) return;
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const liveHookIndex = findInspectionHookIndex(cell.owner, cell);
    const hookIndex = liveHookIndex >= 0 ? liveHookIndex : cell.disposedHookIndex;
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const startedByOperationId = getFutureRunOriginOperation(run);
    emitInspectionEvent({
      type: "future-transition",
      modelId: cell.owner.id,
      hookIndex,
      runKey: getFutureRunKey(run),
      concurrency: cell.concurrency,
      transition: "late-rejection",
      ...(startedByOperationId !== undefined ? { startedByOperationId } : {}),
      input: run.input,
      error,
      cancellationKind: cancellation.kind,
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  emitFutureDiagnostic(Object.freeze({
    type: "late-rejection", run: run.id, input: run.input, cancellation, error,
  }));
}

function normalizedFutureResult(value: unknown): Promise<unknown> {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) return Promise.resolve(value);
  let then: unknown;
  try { then = (value as { then?: unknown }).then; }
  catch (error: unknown) { return Promise.reject(error); }
  if (typeof then !== "function") return Promise.resolve(value);
  return new Promise<unknown>((resolve, reject) => {
    try { Reflect.apply(then as Function, value, [resolve, reject]); }
    catch (error: unknown) { reject(error); }
  });
}

function finishFutureUnderlying(cell: FutureCell, run: RuntimeFutureRun, fulfilled: boolean, result: unknown): void {
  run.underlyingSettled = true;
  if (!run.valid || cell.disposed || cell.active !== run) {
    if (!fulfilled) reportLateFutureRejection(cell, run, result);
    return;
  }
  run.valid = false;
  run.phase = "terminal";
  run.controller?.abort(Object.freeze({ type: "behavon-future-terminal-cleanup", run: run.id }));
  requestFutureTransition(cell, run, fulfilled ? "fulfilled" : "rejected", result);
}

function invokeFutureFactory(cell: FutureCell, run: RuntimeFutureRun): void {
  if (!run.valid || run.cancellation !== undefined || cell.disposed || cell.active !== run) return;
  const controller = run.controller as AbortController;
  const context: FutureFactoryContext = Object.freeze({
    signal: controller.signal,
    abort: (reason?: unknown) => cancelFutureRun(cell, run, "self", reason),
  });
  const originOpId = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers()
    ? getFutureRunOriginOperation(run)
    : undefined;
  if (originOpId !== undefined) {
    registerSignalOriginOperation(controller.signal, originOpId, cell.owner.id);
  }
  let value: unknown;
  try {
    const runFactory = () =>
      invokeUserFunction("useFuture factory", () => (run.factory as FutureFactory<unknown, unknown>)(run.input, context));
    value = originOpId !== undefined
      ? withOperationFrame(originOpId, cell.owner.id, runFactory)
      : runFactory();
  } catch (error: unknown) {
    finishFutureUnderlying(cell, run, false, error);
    return;
  }
  normalizedFutureResult(value).then(
    (result) => finishFutureUnderlying(cell, run, true, result),
    (error) => finishFutureUnderlying(cell, run, false, error),
  );
}

function startFutureRun(cell: FutureCell, run: RuntimeFutureRun): void {
  if (cell.disposed) return;
  run.phase = "pending";
  run.controller = new AbortController();
  run.factory = cell.factory;
  cell.active = run;
  requestFutureTransition(cell, run, "pending");
}

function startNextFutureRun(cell: FutureCell): void {
  if (cell.disposed || cell.active !== undefined || cell.transition !== undefined) return;
  const next = cell.queue.shift();
  if (next !== undefined) startFutureRun(cell, next);
}

function cancelFutureRun(
  cell: FutureCell,
  run: RuntimeFutureRun,
  kind: FutureCancellationKind,
  cause?: unknown,
): void {
  if (!run.valid || run.phase === "terminal") return;
  const cancellation = new FutureCancellationError(kind, cause);
  run.valid = false;
  run.cancellation = cancellation;
  run.controller?.abort(cancellation);
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const hookIndex = findInspectionHookIndex(cell.owner, cell);
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    const startedByOperationId = getFutureRunOriginOperation(run);
    emitInspectionEvent({
      type: "future-transition",
      modelId: cell.owner.id,
      hookIndex,
      runKey: getFutureRunKey(run),
      concurrency: cell.concurrency,
      transition: "cancelled",
      ...(startedByOperationId !== undefined ? { startedByOperationId } : {}),
      input: run.input,
      error: cancellation,
      cancellationKind: kind,
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  if (run.phase === "queued") {
    run.phase = "terminal";
    run.completionSettled = true;
    run.reject(cancellation);
    return;
  }
  run.phase = "terminal";
  if (cell.transition?.run === run && cell.transition.kind === "pending") return;
  requestFutureTransition(cell, run, "rejected", cancellation);
}

function publishFutureTransition(cell: FutureCell, transition: FutureTransition): void {
  if (cell.disposed || cell.transition !== transition) return;
  cell.transition = undefined;
  const run = transition.run;
  if (transition.kind !== "pending") run.terminalPublicationStarted = true;
  const transitionOpId = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers()
    ? getFutureTransitionOperation(transition)
    : undefined;
  let failure: unknown;
  let failed = false;
  try {
    const emitOccurrence = () => {
      if (transition.kind === "pending") {
        emitFuture(cell.pendingChannel, "pending", Object.freeze({ run: run.id, input: run.input }));
      } else if (transition.kind === "fulfilled") {
        emitFuture(cell.fulfilledChannel, "fulfilled", Object.freeze({ run: run.id, input: run.input, value: transition.value }));
      } else {
        emitFuture(cell.rejectedChannel, "rejected", Object.freeze({ run: run.id, input: run.input, reason: transition.value }));
      }
    };
    if (transitionOpId !== undefined) {
      withOperationFrame(transitionOpId, cell.owner.id, emitOccurrence);
    } else {
      emitOccurrence();
    }
  } catch (error: unknown) {
    failed = true;
    failure = error;
  }
  if (transition.kind === "pending") {
    if (run.cancellation !== undefined) {
      if (cell.transition === undefined) {
        requestFutureTransition(cell, run, "rejected", run.cancellation);
      }
    }
    else if (failed) {
      run.valid = false;
      run.phase = "terminal";
      run.controller?.abort(Object.freeze({
        type: "behavon-future-pending-listener-failure",
        run: run.id,
      }));
      requestFutureTransition(cell, run, "rejected", failure);
    } else {
      run.phase = "running";
      invokeFutureFactory(cell, run);
    }
  } else {
    run.completionSettled = true;
    if (transition.kind === "fulfilled") run.resolve(transition.value);
    else run.reject(transition.value);
    if (cell.active === run) cell.active = undefined;
    startNextFutureRun(cell);
  }
  if (failed) throw failure;
}

function warnFutureCommand(cell: FutureCell, operation: "start" | "abort"): void {
  warnEvaluationOperation("useFuture command", `'${operation}'`, `future:${cell.owner.id}:${operation}`);
  if (!__BEHAVON_DEVELOPMENT__ || currentTransactionScope === undefined || typeof console === "undefined") return;
  try {
    console.warn(`Behavon.useFuture ${operation}() called inside transaction.run is immediate and nontransactional; rollback will not undo it.`);
  } catch {
    // A development diagnostic must not replace the command result.
  }
}

function futureStart(cell: FutureCell, input: unknown): Promise<unknown> {
  warnFutureCommand(cell, "start");
  const run = createFutureRun(input);
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const hookIndex = findInspectionHookIndex(cell.owner, cell);
    const parentOperationId = currentOperationId();
    const startOpId = allocateOperationId();
    setFutureRunOriginOperation(run, startOpId);
    emitInspectionEvent({
      type: "future-transition",
      modelId: cell.owner.id,
      hookIndex,
      runKey: getFutureRunKey(run),
      concurrency: cell.concurrency,
      transition: "started",
      startedByOperationId: startOpId,
      input,
      operationId: startOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  if (cell.concurrency === "latest") {
    while (cell.queue.length > 0) cancelFutureRun(cell, cell.queue.shift() as RuntimeFutureRun, "superseded");
    if (cell.active !== undefined) {
      cell.queue.push(run);
      cancelFutureRun(cell, cell.active, "superseded");
    } else startFutureRun(cell, run);
  } else {
    cell.queue.push(run);
    startNextFutureRun(cell);
  }
  return run.promise;
}

function futureAbort(cell: FutureCell, reason: unknown): void {
  warnFutureCommand(cell, "abort");
  if (cell.active !== undefined) cancelFutureRun(cell, cell.active, "explicit", reason);
}

// Called where a Model's disposal ends its Futures, before disposeFutureCell: every run that the disposal
// rejects with an "owner-dispose" cancellation is reported as cancelled. A run that was already cancelled,
// settled, or started publishing its result is not cancelled by the disposal and is not reported.
function emitFutureOwnerDisposeCancellations(cell: FutureCell): void {
  if (!__BEHAVON_INSPECTOR__ || cell.disposed || !hasInspectionSubscribers()) return;
  const runs: RuntimeFutureRun[] = [];
  const active = cell.active;
  if (active !== undefined && !active.completionSettled && !active.terminalPublicationStarted && active.cancellation === undefined) {
    runs.push(active);
  }
  for (const queued of cell.queue) {
    if (queued.cancellation === undefined) runs.push(queued);
  }
  if (runs.length === 0) return;
  const hookIndex = findInspectionHookIndex(cell.owner, cell);
  const parentOperationId = currentOperationId();
  for (const run of runs) {
    const opId = allocateOperationId();
    const startedByOperationId = getFutureRunOriginOperation(run);
    emitInspectionEvent({
      type: "future-transition",
      modelId: cell.owner.id,
      hookIndex,
      runKey: getFutureRunKey(run),
      concurrency: cell.concurrency,
      transition: "cancelled",
      ...(startedByOperationId !== undefined ? { startedByOperationId } : {}),
      input: run.input,
      error: new FutureCancellationError("owner-dispose"),
      cancellationKind: "owner-dispose",
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
}

// Called where a Model's disposal ends its Resources, before disposeResourceCell: a resource that the disposal
// aborts (open, opening, closing, or with queued operations) is reported as aborted.
function emitResourceOwnerDisposeAbort(cell: ResourceCell): void {
  if (!__BEHAVON_INSPECTOR__ || cell.disposed || !hasInspectionSubscribers()) return;
  if (cell.snapshot.phase === "closed" && cell.operation === undefined && cell.queue.length === 0 && cell.resource === undefined) {
    return;
  }
  const parentOperationId = currentOperationId();
  const opId = allocateOperationId();
  const initiatedByOperationId = cell.operation !== undefined ? getResourceOperationOrigin(cell.operation) : undefined;
  emitInspectionEvent({
    type: "resource-transition",
    modelId: cell.owner.id,
    hookIndex: findInspectionHookIndex(cell.owner, cell),
    transition: "aborted",
    ...(initiatedByOperationId !== undefined ? { initiatedByOperationId } : {}),
    phase: "closed",
    closedBy: "abort",
    operationId: opId,
    ...(parentOperationId !== undefined ? { parentOperationId } : {}),
    causes: attachContextCauses(),
  });
}

function disposeFutureCell(cell: FutureCell): void {
  if (cell.disposed) return;
  cell.disposed = true;
  const active = cell.active;
  cell.active = undefined;
  cell.transition = undefined;
  if (
    active !== undefined &&
    !active.completionSettled &&
    !active.terminalPublicationStarted
  ) {
    const cancellation = new FutureCancellationError("owner-dispose");
    active.valid = false;
    active.cancellation = cancellation;
    active.phase = "terminal";
    active.completionSettled = true;
    active.controller?.abort(cancellation);
    active.reject(cancellation);
  }
  for (const queued of cell.queue.splice(0)) {
    const cancellation = new FutureCancellationError("owner-dispose");
    queued.valid = false;
    queued.cancellation = cancellation;
    queued.phase = "terminal";
    queued.completionSettled = true;
    queued.reject(cancellation);
  }
  cell.pendingChannel.listeners.clear();
  cell.fulfilledChannel.listeners.clear();
  cell.rejectedChannel.listeners.clear();
  cell.operationTarget.cell = undefined;
  cell.operationTarget.owner = undefined;
}

function createFutureCell(
  owner: RuntimeModelInstance,
  factory: FutureFactory<unknown, unknown>,
  concurrency: FutureConcurrency,
): FutureCell {
  const cell = {} as FutureCell;
  const operationTarget = createRetainedOperationTarget(owner, { kind: "future" as const, owner, cell });
  const pendingChannel = createFutureChannel<FuturePendingOccurrence<unknown>>(operationTarget);
  const fulfilledChannel = createFutureChannel<FutureFulfilledOccurrence<unknown, unknown>>(operationTarget);
  const rejectedChannel = createFutureChannel<FutureRejectedOccurrence<unknown>>(operationTarget);
  const future: Future<unknown, unknown> = Object.freeze({
    snapshot: () => {
      const activeCell = requireFutureTarget(operationTarget, "useFuture snapshot");
      const transition = currentContext?.instance === activeCell.owner ? activeCell.transition : undefined;
      return transition === undefined ? activeCell.snapshot : futureTransitionSnapshot(transition);
    },
    start: (input: unknown) => futureStart(requireFutureTarget(operationTarget, "useFuture start"), input),
    abort: (reason?: unknown) => futureAbort(requireFutureTarget(operationTarget, "useFuture abort"), reason),
    pending: pendingChannel.source,
    fulfilled: fulfilledChannel.source,
    rejected: rejectedChannel.source,
  });
  for (const value of [future.snapshot, future.start, future.abort]) registerRetainedOperationForTests(value, operationTarget);
  Object.assign(cell, {
    kind: "future" as const, owner, factory, concurrency,
    snapshot: Object.freeze({ status: "idle" }), future, operationTarget,
    pendingChannel, fulfilledChannel, rejectedChannel,
    active: undefined, queue: [], transition: undefined, nextTransitionVersion: 1, disposed: false,
    draft: undefined, disposedHookIndex: -1,
  });
  return cell;
}

export function useFuture<Input, Value>(
  factory: FutureFactory<Input, Value>,
  options: Readonly<{ concurrency: FutureConcurrency }>,
): Future<Input, Value> {
  const context = requireContext("useFuture");
  if (typeof factory !== "function") throw new Error("Behavon.useFuture requires a factory function");
  if (options?.concurrency !== "serial" && options?.concurrency !== "latest") {
    throw new Error("Behavon.useFuture requires { concurrency: 'serial' | 'latest' }");
  }
  const existing = activeHook(context, "future") as FutureCell | undefined;
  if (existing !== undefined && existing.concurrency !== options.concurrency) {
    throw new Error("Behavon.useFuture concurrency changed at the same Hook position");
  }
  const cell = existing ?? createFutureCell(context.instance, factory as FutureFactory<unknown, unknown>, options.concurrency);
  if (existing === undefined) (context.transaction.provisionalFutures ??= new Set()).add(cell);
  const futureSnapshot = cell.transition === undefined ? cell.snapshot : futureTransitionSnapshot(cell.transition);
  let futureDraft = cell.draft;
  if (futureDraft === undefined) {
    cell.draft = futureDraft = {
      kind: "future", cell, factory: factory as FutureFactory<unknown, unknown>,
      snapshot: futureSnapshot,
      transitionVersion: cell.transition?.version,
    };
  } else {
    futureDraft.factory = factory as FutureFactory<unknown, unknown>;
    futureDraft.snapshot = futureSnapshot;
    futureDraft.transitionVersion = cell.transition?.version;
  }
  context.draft.hooks.push(futureDraft);
  context.hookIndex += 1;
  return cell.future as Future<Input, Value>;
}

function requireResourceTarget(
  target: ResourceOperationTarget,
  operation: string,
  allowCleanupAbort = false,
): ResourceCell {
  const cell = target.cell;
  const owner = target.owner;
  if (cell === undefined || owner === undefined) {
    throw new Error(`Behavon useResource controller is stale during ${operation}`);
  }
  if (owner.status === "active" || owner.status === "constructing") return cell;
  if (
    allowCleanupAbort &&
    (owner.status === "disposing" || owner.status === "disposed") &&
    target.cleanupWindow
  ) return cell;
  requireLiveInstance(owner, operation);
  return cell;
}

function createResourceChannel(target: ResourceOperationTarget): ResourceOccurrenceChannel {
  const listeners = new Set<(payload: unknown) => void>();
  const source = Object.freeze({
    subscribe(listener: (payload: unknown) => void): () => void {
      if (typeof listener !== "function") throw new TypeError("Behavon Resource occurrence listener must be a function");
      requireResourceTarget(target, "useResource occurrence subscription");
      listeners.add(listener);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        listeners.delete(listener);
      };
    },
  });
  return { source, listeners };
}

function emitResource(cell: ResourceCell, name: string, payload: unknown): void {
  const channel = cell.channels[name];
  if (channel === undefined || cell.disposed) return;
  for (const listener of [...channel.listeners]) {
    invokeUserFunction(`useResource ${name} listener`, () => listener(payload));
  }
}

function setResourceSnapshot(
  cell: ResourceCell,
  snapshot: ResourceSnapshot<any>,
  sourceOperation?: RuntimeResourceOperation,
  error?: unknown,
): OperationId | undefined {
  cell.snapshot = Object.freeze(snapshot);
  let transitionOpId: OperationId | undefined;
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const hookIndex = findInspectionHookIndex(cell.owner, cell);
    const parentOperationId = currentOperationId();
    const opId = allocateOperationId();
    transitionOpId = opId;
    const activeOp = sourceOperation ?? cell.operation;
    const initiatedByOperationId = getResourceOperationOrigin(activeOp);
    const reason = currentInspectionReason();
    const transition = snapshot.phase === "opening"
      ? "opening"
      : snapshot.phase === "open"
        ? "opened"
        : snapshot.phase === "closing"
          ? "closing"
          : snapshot.closedBy === "openFailed"
            ? "open-failed"
            : snapshot.closedBy === "closeFailed"
              ? "close-failed"
              : snapshot.closedBy === "abort"
                ? "aborted"
                : snapshot.closedBy === "lost"
                  ? "lost"
                  : "closed";
    emitInspectionEvent({
      type: "resource-transition",
      modelId: cell.owner.id,
      hookIndex,
      transition,
      ...(initiatedByOperationId !== undefined ? { initiatedByOperationId } : {}),
      phase: snapshot.phase,
      ...(snapshot.phase === "closed" ? { closedBy: snapshot.closedBy } : {}),
      ...(snapshot.phase === "closed" && "reason" in snapshot && snapshot.reason !== undefined
        ? { reason: snapshot.reason }
        : {}),
      ...(error !== undefined ? { error } : {}),
      operationId: opId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    pushPendingCause(cell.owner, {
      kind: "resource",
      operationId: opId,
      ...(initiatedByOperationId !== undefined ? { initiatedByOperationId } : {}),
      modelId: cell.owner.id,
      hookIndex,
      phase: snapshot.phase,
      ...(snapshot.phase === "closed" ? { closedBy: snapshot.closedBy } : {}),
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  scheduleModel(cell.owner, true);
  return transitionOpId;
}

function terminalizeResourceRequests(
  operation: RuntimeResourceOperation | undefined,
  result: ResourceRequestResult,
): void {
  if (operation === undefined) return;
  const frozen = Object.freeze(result);
  for (const request of operation.requests) request.result = frozen;
}

function newResourceRequest(
  command: "open" | "close" | "abort",
  execution: ResourceRequest["execution"],
  operation: RuntimeResourceOperation | undefined,
  initial: ResourceRequestResult = { status: "pending" },
): RuntimeResourceRequest {
  const runtime = {} as RuntimeResourceRequest;
  runtime.result = Object.freeze(initial);
  const id = createResourceIdentity<ResourceRequestId>();
  const publicRequest = Object.freeze({
    id,
    operation: operation?.id,
    command,
    execution,
    getResult: () => runtime.result,
  });
  Object.assign(runtime, { publicRequest });
  return runtime;
}

function resourceDefinition(cell: ResourceCell): ResourceDefinition<any, any, any, any> {
  return resourceDefinitions.get(cell.type as object) as ResourceDefinition<any, any, any, any>;
}

function reportResourceCleanupError(
  cell: ResourceCell,
  error: unknown,
  command: "abort" | "dispose" | "closeFailed",
  reason: unknown,
): void {
  const handler = resourceDefinition(cell).onCleanupError;
  if (handler !== undefined) {
    try {
      invokeUserFunction("useResource cleanup error handler", () => handler(error, Object.freeze({ command, reason })));
      return;
    } catch (handlerError: unknown) {
      error = new AggregateError([error, handlerError], "Behavon Resource cleanup diagnostic failed");
    }
  }
  reportUncaughtError(error);
}

function resourceTailOperation(cell: ResourceCell): RuntimeResourceOperation | undefined {
  return cell.queue.length > 0 ? cell.queue[cell.queue.length - 1] : cell.operation;
}

// Starts waiting operations once nothing is in flight. A synchronous adapter finishes inside the start call and
// re-enters here; the outer loop takes the next operation so the stack does not grow with the queue.
function advanceResourceQueue(cell: ResourceCell): void {
  if (cell.advancing) return;
  cell.advancing = true;
  let failed = false;
  let failure: unknown;
  try {
    while (!cell.disposed && cell.operation === undefined && cell.queue.length > 0) {
      const phase = cell.snapshot.phase;
      if (phase !== "closed" && phase !== "open") break;
      const next = cell.queue.shift()!;
      try {
        if (next.kind === "open") {
          if (phase === "open") {
            next.input = undefined;
            terminalizeResourceRequests(next, { status: "succeeded", outcome: "alreadyOpen" });
            continue;
          }
          next.priorSnapshot = cell.snapshot;
          next.token = cell.token + 1;
          cell.token = next.token;
          cell.operation = next;
          setResourceSnapshot(cell, { phase: "opening" });
          startResourceOpen(cell, next);
        } else {
          if (phase === "closed") {
            terminalizeResourceRequests(next, { status: "succeeded", outcome: "alreadyClosed" });
            continue;
          }
          next.token = cell.token;
          cell.operation = next;
          startResourceClose(cell, next);
        }
      } catch (error: unknown) {
        // A listener failure must not strand the operations still waiting.
        if (failed) reportUncaughtError(error);
        else {
          failed = true;
          failure = error;
        }
      }
    }
  } finally {
    cell.advancing = false;
  }
  if (failed) throw failure;
}

function advanceResourceQueueAfterFailure(cell: ResourceCell): void {
  try {
    advanceResourceQueue(cell);
  } catch (error: unknown) {
    reportUncaughtError(error);
  }
}

function finishResourceOpen(cell: ResourceCell, operation: RuntimeResourceOperation, resource: unknown): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) {
    const by = operation.invalidatedBy?.by ?? "dispose";
    const reason = operation.invalidatedBy?.reason;
    try {
      const cleanup = invokeUserFunction("useResource abort adapter", () => resourceDefinition(cell).abort({ resource, reason }));
      if (isPromiseLike(cleanup)) Promise.resolve(cleanup).catch((error) => reportResourceCleanupError(cell, error, by, reason));
    } catch (error: unknown) {
      reportResourceCleanupError(cell, error, by, reason);
    }
    return;
  }
  cell.resource = resource;
  cell.operation = undefined;
  cell.actionController = new AbortController();
  const openedOpId = setResourceSnapshot(cell, { phase: "open" }, operation);
  terminalizeResourceRequests(operation, { status: "succeeded", outcome: "opened" });
  let emissionFailed = false;
  let emissionFailure: unknown;
  try {
    const emitOpened = () => emitResource(cell, "opened", Object.freeze({ operation: operation.id }));
    if (openedOpId !== undefined) withOperationFrame(openedOpId, cell.owner.id, emitOpened);
    else emitOpened();
  } catch (error: unknown) {
    emissionFailed = true;
    emissionFailure = error;
  }
  advanceResourceQueue(cell);
  if (emissionFailed) throw emissionFailure;
}

function failResourceOpen(cell: ResourceCell, operation: RuntimeResourceOperation, error: unknown): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  cell.operation = undefined;
  cell.actionController = undefined;
  const failedOpId = setResourceSnapshot(cell, { phase: "closed", closedBy: "openFailed", reason: operation.reason }, operation, error);
  terminalizeResourceRequests(operation, { status: "failed", error });
  let emissionFailed = false;
  let emissionFailure: unknown;
  try {
    const emitOpenFailed = () => emitResource(cell, "openFailed", Object.freeze({ operation: operation.id, error }));
    if (failedOpId !== undefined) withOperationFrame(failedOpId, cell.owner.id, emitOpenFailed);
    else emitOpenFailed();
  } catch (reason: unknown) {
    emissionFailed = true;
    emissionFailure = reason;
  }
  advanceResourceQueue(cell);
  if (emissionFailed) throw emissionFailure;
}

function startResourceOpen(cell: ResourceCell, operation: RuntimeResourceOperation): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  try {
    emitResource(cell, "openStarted", Object.freeze({ operation: operation.id }));
  } catch (error: unknown) {
    if (cell.operation === operation) {
      cell.operation = undefined;
      cell.token += 1;
      operation.input = undefined;
      terminalizeResourceRequests(operation, { status: "superseded", by: "open" });
      setResourceSnapshot(cell, operation.priorSnapshot ?? { phase: "closed", closedBy: "initial" });
      advanceResourceQueueAfterFailure(cell);
    }
    throw error;
  }
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  const controller = new AbortController();
  cell.actionController = controller;
  const openOriginOpId = __BEHAVON_INSPECTOR__ && hasInspectionSubscribers()
    ? getResourceOperationOrigin(operation)
    : undefined;
  if (openOriginOpId !== undefined) {
    registerSignalOriginOperation(controller.signal, openOriginOpId, cell.owner.id);
  }
  let value: unknown;
  try {
    const runOpen = () => invokeUserFunction("useResource open adapter", () => resourceDefinition(cell).open({
      input: operation.input,
      signal: controller.signal,
      terminated: (reason: unknown) => resourceTerminated(cell, operation.token, reason),
    }));
    value = openOriginOpId !== undefined
      ? withOperationFrame(openOriginOpId, cell.owner.id, runOpen)
      : runOpen();
    operation.input = undefined;
  } catch (error: unknown) {
    operation.input = undefined;
    failResourceOpen(cell, operation, error);
    return;
  }
  let asynchronous: boolean;
  try {
    asynchronous = isPromiseLike(value);
  } catch (error: unknown) {
    failResourceOpen(cell, operation, error);
    return;
  }
  if (asynchronous) {
    Promise.resolve(value).then(
      (resource) => {
        try { finishResourceOpen(cell, operation, resource); }
        catch (error: unknown) { reportUncaughtError(error); }
      },
      (error) => {
        try { failResourceOpen(cell, operation, error); }
        catch (failure: unknown) { reportUncaughtError(failure); }
      },
    );
  } else finishResourceOpen(cell, operation, value);
}

function finishResourceClose(cell: ResourceCell, operation: RuntimeResourceOperation): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  cell.operation = undefined;
  cell.resource = undefined;
  cell.actionController = undefined;
  cell.activeActionsByToken.delete(operation.token);
  const closedOpId = setResourceSnapshot(cell, { phase: "closed", closedBy: "close", reason: operation.reason }, operation);
  terminalizeResourceRequests(operation, { status: "succeeded", outcome: "closed" });
  let emissionFailed = false;
  let emissionFailure: unknown;
  try {
    const emitClosed = () => emitResource(cell, "closed", Object.freeze({ operation: operation.id, reason: operation.reason }));
    if (closedOpId !== undefined) withOperationFrame(closedOpId, cell.owner.id, emitClosed);
    else emitClosed();
  } catch (error: unknown) {
    emissionFailed = true;
    emissionFailure = error;
  }
  advanceResourceQueue(cell);
  if (emissionFailed) throw emissionFailure;
}

function failResourceClose(cell: ResourceCell, operation: RuntimeResourceOperation, error: unknown): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  cell.operation = undefined;
  const resource = cell.resource;
  cell.resource = undefined;
  cell.actionController = undefined;
  cell.activeActionsByToken.delete(operation.token);
  const closeFailedOpId = setResourceSnapshot(cell, { phase: "closed", closedBy: "closeFailed", reason: operation.reason }, operation, error);
  terminalizeResourceRequests(operation, { status: "failed", error });
  let emissionFailed = false;
  let emissionFailure: unknown;
  try {
    const emitCloseFailed = () => emitResource(cell, "closeFailed", Object.freeze({ operation: operation.id, error }));
    if (closeFailedOpId !== undefined) withOperationFrame(closeFailedOpId, cell.owner.id, emitCloseFailed);
    else emitCloseFailed();
  } catch (reason: unknown) {
    emissionFailed = true;
    emissionFailure = reason;
  }
  try {
    const cleanup = invokeUserFunction("useResource abort adapter", () => resourceDefinition(cell).abort({ resource, reason: operation.reason }));
    if (isPromiseLike(cleanup)) Promise.resolve(cleanup).catch((reason) => reportResourceCleanupError(cell, reason, "closeFailed", operation.reason));
  } catch (reason: unknown) {
    reportResourceCleanupError(cell, reason, "closeFailed", operation.reason);
  }
  advanceResourceQueue(cell);
  if (emissionFailed) throw emissionFailure;
}

function runResourceClose(cell: ResourceCell, operation: RuntimeResourceOperation): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  cell.closeWaitingForActions = false;
  try {
    emitResource(cell, "closeStarted", Object.freeze({ operation: operation.id }));
  } catch (error: unknown) {
    if (cell.operation === operation) {
      cell.operation = undefined;
      terminalizeResourceRequests(operation, { status: "superseded", by: "close" });
      setResourceSnapshot(cell, { phase: "open" });
      advanceResourceQueueAfterFailure(cell);
    }
    throw error;
  }
  if (
    cell.disposed ||
    cell.operation !== operation ||
    cell.token !== operation.token ||
    cell.snapshot.phase !== "closing"
  ) return;
  let value: unknown;
  try {
    value = invokeUserFunction("useResource close adapter", () => resourceDefinition(cell).close({ resource: cell.resource, reason: operation.reason }));
  } catch (error: unknown) {
    failResourceClose(cell, operation, error);
    return;
  }
  let asynchronous: boolean;
  try {
    asynchronous = isPromiseLike(value);
  } catch (error: unknown) {
    failResourceClose(cell, operation, error);
    return;
  }
  if (asynchronous) Promise.resolve(value).then(
    () => {
      try { finishResourceClose(cell, operation); }
      catch (error: unknown) { reportUncaughtError(error); }
    },
    (error) => {
      try { failResourceClose(cell, operation, error); }
      catch (failure: unknown) { reportUncaughtError(failure); }
    },
  );
  else finishResourceClose(cell, operation);
}

function startResourceClose(cell: ResourceCell, operation: RuntimeResourceOperation): void {
  if (cell.disposed || cell.operation !== operation || cell.token !== operation.token) return;
  setResourceSnapshot(cell, { phase: "closing" });
  if ((cell.activeActionsByToken.get(operation.token) ?? 0) > 0) {
    cell.closeWaitingForActions = true;
    return;
  }
  runResourceClose(cell, operation);
}

function resourceTerminated(cell: ResourceCell, token: number, reason: unknown): void {
  if (cell.disposed || token !== cell.token) return;
  const operation = cell.operation;
  if (cell.snapshot.phase === "opening" && operation?.kind === "open") {
    failResourceOpen(cell, operation, reason instanceof Error ? reason : new Error("Resource terminated while opening", { cause: reason }));
    return;
  }
  const closeWaiting = cell.snapshot.phase === "closing" && operation?.kind === "close" && cell.closeWaitingForActions;
  if (!closeWaiting && cell.snapshot.phase === "closing" && operation?.kind === "close") {
    finishResourceClose(cell, operation);
    return;
  }
  if (!closeWaiting && cell.snapshot.phase !== "open") return;
  // A close requested but not yet started can no longer run, and would hold every later command behind it.
  const unstarted = cell.operation;
  cell.operation = undefined;
  cell.token += 1;
  cell.resource = undefined;
  cell.actionController?.abort(reason);
  cell.actionController = undefined;
  cell.activeActionsByToken.delete(token);
  cell.closeWaitingForActions = false;
  const lostOpId = setResourceSnapshot(cell, { phase: "closed", closedBy: "lost", reason });
  terminalizeResourceRequests(unstarted, { status: "succeeded", outcome: "alreadyClosed" });
  const emitLost = () => emitResource(cell, "lost", Object.freeze({ operation: createResourceIdentity<ResourceOperationId>(), reason }));
  let emissionFailed = false;
  let emissionFailure: unknown;
  try {
    if (lostOpId !== undefined) withOperationFrame(lostOpId, cell.owner.id, emitLost);
    else emitLost();
  } catch (error: unknown) {
    emissionFailed = true;
    emissionFailure = error;
  }
  advanceResourceQueue(cell);
  if (emissionFailed) throw emissionFailure;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === "object" || typeof value === "function") && value !== null && typeof (value as PromiseLike<unknown>).then === "function";
}

function resourceCommandOpen(cell: ResourceCell): ResourceRequest {
  warnEvaluationOperation("useResource command", "'open'", `resource:${cell.owner.id}:open`);
  let operation: RuntimeResourceOperation;
  let execution: ResourceRequest["execution"];
  // The last operation in flight or waiting decides: the same kind is joined, the opposite kind is waited for.
  const tail = resourceTailOperation(cell);
  if (tail?.kind === "open") {
    operation = tail;
    execution = "coalesced";
  } else if (tail === undefined && cell.snapshot.phase === "open") {
    const request = newResourceRequest("open", "alreadySatisfied", undefined, { status: "succeeded", outcome: "alreadyOpen" });
    emitResource(cell, "openRequested", Object.freeze({ request: request.publicRequest.id, operation: undefined }));
    return request.publicRequest;
  } else {
    const queued = tail !== undefined;
    const priorSnapshot = cell.snapshot;
    operation = {
      id: createResourceIdentity<ResourceOperationId>(),
      kind: "open",
      token: cell.token + 1,
      reason: undefined,
      requests: [],
      input: cell.input,
      priorSnapshot,
    } as RuntimeResourceOperation & { input: unknown };
    if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
      const parentOperationId = currentOperationId();
      const reqOpId = allocateOperationId();
      setResourceOperationOrigin(operation, reqOpId);
      emitInspectionEvent({
        type: "resource-transition",
        modelId: cell.owner.id,
        hookIndex: findInspectionHookIndex(cell.owner, cell),
        transition: "open-requested",
        initiatedByOperationId: reqOpId,
        phase: cell.snapshot.phase,
        operationId: reqOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
    }
    execution = queued ? "queued" : "started";
    if (queued) cell.queue.push(operation);
    else {
      cell.token = operation.token;
      cell.operation = operation;
      setResourceSnapshot(cell, { phase: "opening" }, operation);
    }
  }
  const request = newResourceRequest("open", execution, operation);
  operation.requests.push(request);
  try {
    emitResource(cell, "openRequested", Object.freeze({ request: request.publicRequest.id, operation: operation.id }));
  } catch (error: unknown) {
    if (execution === "started" && cell.operation === operation) {
      cell.operation = undefined;
      cell.token += 1;
      terminalizeResourceRequests(operation, { status: "superseded", by: "open" });
      setResourceSnapshot(cell, operation.priorSnapshot ?? { phase: "closed", closedBy: "initial" });
      advanceResourceQueueAfterFailure(cell);
    } else if (execution === "queued" && removeQueuedResourceOperation(cell, operation)) {
      operation.input = undefined;
      terminalizeResourceRequests(operation, { status: "superseded", by: "open" });
    }
    throw error;
  }
  if (execution === "started" && cell.operation === operation) startResourceOpen(cell, operation);
  return request.publicRequest;
}

function removeQueuedResourceOperation(cell: ResourceCell, operation: RuntimeResourceOperation): boolean {
  const index = cell.queue.lastIndexOf(operation);
  if (index < 0) return false;
  cell.queue.splice(index, 1);
  return true;
}

function resourceCommandClose(cell: ResourceCell, reason: unknown): ResourceRequest {
  warnEvaluationOperation("useResource command", "'close'", `resource:${cell.owner.id}:close`);
  const tail = resourceTailOperation(cell);
  if (tail === undefined && cell.snapshot.phase === "closed") {
    const request = newResourceRequest("close", "alreadySatisfied", undefined, { status: "succeeded", outcome: "alreadyClosed" });
    emitResource(cell, "closeRequested", Object.freeze({ request: request.publicRequest.id, operation: undefined, reason }));
    return request.publicRequest;
  }
  let operation: RuntimeResourceOperation;
  let execution: ResourceRequest["execution"];
  if (tail?.kind === "close") {
    operation = tail;
    execution = "coalesced";
  } else {
    operation = { id: createResourceIdentity<ResourceOperationId>(), kind: "close", token: cell.token, reason, requests: [] };
    if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
      const parentOperationId = currentOperationId();
      const reqOpId = allocateOperationId();
      setResourceOperationOrigin(operation, reqOpId);
      emitInspectionEvent({
        type: "resource-transition",
        modelId: cell.owner.id,
        hookIndex: findInspectionHookIndex(cell.owner, cell),
        transition: "close-requested",
        initiatedByOperationId: reqOpId,
        phase: cell.snapshot.phase,
        ...(reason !== undefined ? { reason } : {}),
        operationId: reqOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
    }
    const queued = tail !== undefined;
    execution = queued ? "queued" : "started";
    if (queued) cell.queue.push(operation);
    else cell.operation = operation;
  }
  const request = newResourceRequest("close", execution, operation);
  operation.requests.push(request);
  try {
    emitResource(cell, "closeRequested", Object.freeze({ request: request.publicRequest.id, operation: operation.id, reason }));
  } catch (error: unknown) {
    if (execution === "started" && cell.operation === operation) {
      cell.operation = undefined;
      terminalizeResourceRequests(operation, { status: "superseded", by: "close" });
      advanceResourceQueueAfterFailure(cell);
    } else if (execution === "queued" && removeQueuedResourceOperation(cell, operation)) {
      terminalizeResourceRequests(operation, { status: "superseded", by: "close" });
    }
    throw error;
  }
  if (
    execution === "started" &&
    cell.operation === operation &&
    cell.token === operation.token &&
    cell.snapshot.phase === "open"
  ) startResourceClose(cell, operation);
  return request.publicRequest;
}

function invalidateResource(cell: ResourceCell, reason: unknown, by: "abort" | "dispose"): void {
  const oldOperation = cell.operation;
  const oldQueue = cell.queue.splice(0);
  const resource = cell.resource;
  const token = cell.token;
  if (oldOperation !== undefined) {
    oldOperation.input = undefined;
    oldOperation.invalidatedBy = { by, reason };
  }
  cell.token += 1;
  cell.operation = undefined;
  cell.resource = undefined;
  cell.actionController?.abort(reason);
  cell.actionController = undefined;
  cell.activeActionsByToken.delete(token);
  cell.closeWaitingForActions = false;
  terminalizeResourceRequests(oldOperation, { status: "superseded", by });
  for (const queued of oldQueue) {
    queued.input = undefined;
    terminalizeResourceRequests(queued, { status: "superseded", by });
  }
  try {
    const cleanup = invokeUserFunction("useResource abort adapter", () => resourceDefinition(cell).abort({ resource, reason }));
    if (isPromiseLike(cleanup)) Promise.resolve(cleanup).catch((error) => reportResourceCleanupError(cell, error, by, reason));
  } catch (error: unknown) {
    reportResourceCleanupError(cell, error, by, reason);
  }
}

function disposeResourceCell(cell: ResourceCell): void {
  if (cell.disposed) return;
  if (cell.snapshot.phase !== "closed" || cell.operation !== undefined || cell.queue.length > 0 || cell.resource !== undefined) {
    invalidateResource(cell, undefined, "dispose");
  }
  cell.disposed = true;
  cell.input = undefined;
  for (const channel of Object.values(cell.channels)) channel.listeners.clear();
  cell.operationTarget.cleanupWindow = false;
  cell.operationTarget.cell = undefined;
  cell.operationTarget.owner = undefined;
}

function resourceCommandAbort(cell: ResourceCell, reason: unknown): ResourceRequest {
  warnEvaluationOperation("useResource command", "'abort'", `resource:${cell.owner.id}:abort`);
  if (cell.snapshot.phase === "closed" && cell.queue.length === 0) {
    const outcome = cell.snapshot.closedBy === "abort" ? "alreadyAborted" : "alreadyClosed";
    const request = newResourceRequest("abort", "alreadySatisfied", undefined, { status: "succeeded", outcome });
    emitResource(cell, "abortRequested", Object.freeze({ request: request.publicRequest.id, operation: undefined, reason, phase: "closed" }));
    return request.publicRequest;
  }
  const operation = createResourceIdentity<ResourceOperationId>();
  const phase = cell.snapshot.phase;
  const token = cell.token;
  const request = newResourceRequest("abort", "started", { id: operation, kind: "close", token: cell.token, reason, requests: [] }, { status: "succeeded", outcome: "aborted" });
  let requestedFailed = false;
  let requestedFailure: unknown;
  try {
    emitResource(cell, "abortRequested", Object.freeze({ request: request.publicRequest.id, operation, reason, phase }));
  } catch (error: unknown) {
    requestedFailed = true;
    requestedFailure = error;
  }
  let terminalFailed = false;
  let terminalFailure: unknown;
  if (
    cell.token === token &&
    ((cell.snapshot as ResourceSnapshot<any>).phase !== "closed" || cell.queue.length > 0)
  ) {
    if (phase === "closed") {
      cell.token += 1;
      for (const queued of cell.queue.splice(0)) {
        queued.input = undefined;
        terminalizeResourceRequests(queued, { status: "superseded", by: "abort" });
      }
    } else {
      invalidateResource(cell, reason, "abort");
    }
    const abortedOpId = setResourceSnapshot(cell, { phase: "closed", closedBy: "abort", reason });
    try {
      const emitAborted = () => emitResource(cell, "aborted", Object.freeze({ operation, reason, phase }));
      if (abortedOpId !== undefined) withOperationFrame(abortedOpId, cell.owner.id, emitAborted);
      else emitAborted();
    } catch (error: unknown) {
      terminalFailed = true;
      terminalFailure = error;
    }
  }
  if (requestedFailed) throw requestedFailure;
  if (terminalFailed) throw terminalFailure;
  return request.publicRequest;
}

function reserveResourceAction(cell: ResourceCell, token: number): void {
  cell.activeActionsByToken.set(token, (cell.activeActionsByToken.get(token) ?? 0) + 1);
}

function releaseResourceAction(cell: ResourceCell, token: number): void {
  const activeActions = cell.activeActionsByToken.get(token);
  if (activeActions !== undefined) {
    if (activeActions <= 1) cell.activeActionsByToken.delete(token);
    else cell.activeActionsByToken.set(token, activeActions - 1);
  }
  if (
    cell.closeWaitingForActions &&
    cell.operation?.kind === "close" &&
    cell.operation.token === token &&
    !cell.activeActionsByToken.has(token)
  ) {
    runResourceClose(cell, cell.operation);
  }
}

function trackResourceAction(
  cell: ResourceCell,
  token: number,
  promise: Promise<unknown>,
): Promise<unknown> {
  return promise.then(
    (value) => {
      if (cell.disposed || cell.token !== token || cell.snapshot.phase === "closed") throw new ResourceActionSupersededError();
      return value;
    },
    (error) => {
      if (cell.disposed || cell.token !== token || cell.snapshot.phase === "closed") throw new ResourceActionSupersededError();
      throw error;
    },
  ).finally(() => releaseResourceAction(cell, token));
}

function invokeResourceAction(cell: ResourceCell, name: string, args: unknown[]): unknown {
  warnEvaluationOperation("useResource action", `'${name}'`, `resource:${cell.owner.id}:action:${name}`);
  if (cell.snapshot.phase !== "open" || cell.actionController === undefined) {
    throw new Error(`Behavon Resource action '${name}' requires an open resource`);
  }
  const token = cell.token;
  const resource = cell.resource;
  const actionController = cell.actionController;
  const action = resourceDefinition(cell).actions?.[name] as AnyResourceAction<unknown>;
  if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
    const parentOperationId = currentOperationId();
    const actionOpId = allocateOperationId();
    emitInspectionEvent({
      type: "resource-transition",
      modelId: cell.owner.id,
      hookIndex: findInspectionHookIndex(cell.owner, cell),
      transition: "action-invoked",
      phase: cell.snapshot.phase,
      actionName: name,
      operationId: actionOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
  reserveResourceAction(cell, token);
  let result: unknown;
  try {
    result = invokeUserFunction(
      `useResource action '${name}' adapter`,
      () => action({ resource, signal: actionController.signal }, ...args),
    );
  } catch (error: unknown) {
    releaseResourceAction(cell, token);
    throw error;
  }
  if ((typeof result !== "object" && typeof result !== "function") || result === null) {
    releaseResourceAction(cell, token);
    return result;
  }
  let then: unknown;
  try {
    then = (result as { then?: unknown }).then;
  } catch (error: unknown) {
    return trackResourceAction(cell, token, Promise.reject(error));
  }
  if (typeof then !== "function") {
    releaseResourceAction(cell, token);
    return result;
  }
  const normalized = Promise.resolve().then(() => new Promise<unknown>((resolve, reject) => {
    try {
      Reflect.apply(then as Function, result, [resolve, reject]);
    } catch (error: unknown) {
      reject(error);
    }
  }));
  return trackResourceAction(cell, token, normalized);
}

function createResourceCell(
  owner: RuntimeModelInstance,
  type: ResourceType<any, any, any, any>,
  input: unknown,
): ResourceCell {
  const definition = resourceDefinitions.get(type as object);
  if (definition === undefined) throw new Error("Behavon.useResource requires a ResourceType created by Behavon.createResource");
  const cell = {} as ResourceCell;
  const operationTarget = createRetainedOperationTarget(owner, {
    kind: "resourceController" as const,
    owner,
    cell,
    cleanupWindow: false,
  });
  const names = ["openRequested", "openStarted", "opened", "openFailed", "closeRequested", "closeStarted", "closed", "closeFailed", "abortRequested", "aborted", "lost"];
  const channels: Record<string, ResourceOccurrenceChannel> = {};
  for (const name of names) channels[name] = createResourceChannel(operationTarget);
  const controller: Record<string, unknown> = {
    open: () => resourceCommandOpen(requireResourceTarget(operationTarget, "useResource open")),
    close: (reason?: unknown) => resourceCommandClose(requireResourceTarget(operationTarget, "useResource close"), reason),
    abort: (reason?: unknown) => resourceCommandAbort(
      requireResourceTarget(operationTarget, "useResource abort", true),
      reason,
    ),
  };
  for (const name of names) controller[name] = channels[name].source;
  for (const name of Object.keys(definition.actions ?? {})) {
    controller[name] = (...args: unknown[]) => invokeResourceAction(
      requireResourceTarget(operationTarget, `useResource action '${name}'`),
      name,
      args,
    );
  }
  for (const value of Object.values(controller)) {
    if (typeof value === "function") registerRetainedOperationForTests(value, operationTarget);
  }
  Object.assign(cell, {
    kind: "resource" as const,
    owner,
    draft: undefined,
    type,
    input,
    snapshot: Object.freeze({ phase: "closed", closedBy: "initial" }),
    controller: Object.freeze(controller),
    operationTarget,
    channels,
    resource: undefined,
    token: 0,
    operation: undefined,
    queue: [],
    advancing: false,
    actionController: undefined,
    activeActionsByToken: new Map<number, number>(),
    closeWaitingForActions: false,
    disposed: false,
  });
  return cell;
}

export function useResource<
  Input,
  Resource,
  Reason,
  Actions extends ResourceActions<Resource>,
>(
  type: ResourceType<Input, Resource, Reason, Actions>,
  input: Input,
): readonly [ResourceSnapshot<Reason>, ResourceController<Reason, Actions>] {
  const context = requireContext("useResource");
  const existing = activeHook(context, "resource") as ResourceCell | undefined;
  if (existing !== undefined && existing.type !== type) {
    throw new Error("Behavon.useResource ResourceType changed at the same Hook position");
  }
  const cell = existing ?? createResourceCell(context.instance, type, input);
  if (existing === undefined) (context.transaction.provisionalResources ??= new Set()).add(cell);
  let resourceDraft = cell.draft;
  if (resourceDraft === undefined) cell.draft = resourceDraft = { kind: "resource", cell, input };
  else resourceDraft.input = input;
  context.draft.hooks.push(resourceDraft);
  context.hookIndex += 1;
  return [cell.snapshot as ResourceSnapshot<Reason>, cell.controller as ResourceController<Reason, Actions>];
}

function requireMachineTarget(target: MachineOperationTarget, operation: string): MachineCell {
  const cell = target.cell;
  const owner = target.owner;
  if (cell === undefined || owner === undefined) {
    throw new Error(`Behavon useMachine machine is disposed during ${operation}`);
  }
  if (owner.status === "active" || owner.status === "constructing") return cell;
  requireLiveInstance(owner, operation);
  return cell;
}

function disposeMachineCell(cell: MachineCell): void {
  if (cell.disposed) return;
  cell.disposed = true;
  cell.runtime.dispose();
  cell.operationTarget.cell = undefined;
  cell.operationTarget.owner = undefined;
}

function createMachineCell(
  owner: RuntimeModelInstance,
  type: MachineType<any>,
  input: unknown,
  options: MachineOptions | undefined,
): MachineCell {
  const definition = machineDefinitions.get(type as object);
  if (definition === undefined) throw new Error("Behavon.useMachine requires a MachineType created by Behavon.createMachine");
  const runtime = invokeUserFunction(
    "useMachine initial term",
    () => createMachineRuntime(definition, input, options),
  );
  const cell = {} as MachineCell;
  const operationTarget = createRetainedOperationTarget(owner, {
    kind: "machineController" as const,
    owner,
    cell,
  });
  // The public controller reaches the runtime only through the operation target, so a disposed Model's
  // controller does not keep the machine's state alive.
  const inner = (operation: string): MachineController => {
    const live = requireMachineTarget(operationTarget, `useMachine ${operation}`);
    warnEvaluationOperation("useMachine read", `'${operation}'`, `machine:${live.owner.id}:${operation}`);
    return live.runtime.controller;
  };
  // A command runs inside its own operation frame, so what it causes (the publication and the owner's
  // reevaluation) traces back to it.
  const command = <Result>(operation: string, run: (machine: MachineController) => Result): Result => {
    const live = requireMachineTarget(operationTarget, `useMachine ${operation}`);
    warnEvaluationOperation("useMachine command", `'${operation}'`, `machine:${live.owner.id}:${operation}`);
    if (!(__BEHAVON_INSPECTOR__ && hasInspectionSubscribers())) return run(live.runtime.controller);
    const parentOperationId = currentOperationId();
    const cmdOpId = allocateOperationId();
    emitInspectionEvent({
      type: "machine-event",
      modelId: live.owner.id,
      hookIndex: findInspectionHookIndex(live.owner, live),
      ...(definition.name !== undefined ? { machineName: definition.name } : {}),
      eventKind: "command",
      command: operation,
      operationId: cmdOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
    return withOperationFrame(cmdOpId, live.owner.id, () => run(live.runtime.controller));
  };
  const controller: MachineController = {
    get: () => inner("get").get(),
    step: (strategy) => command("step", (machine) => machine.step(strategy)),
    apply: (label, strategy) => command("apply", (machine) => machine.apply(label, strategy)),
    rewrite: (maxSteps, strategy) => command("rewrite", (machine) => machine.rewrite(maxSteps, strategy)),
    addRule: (rule) => command("addRule", (machine) => machine.addRule(rule)),
    delRule: (label) => command("delRule", (machine) => machine.delRule(label)),
    replaceRule: (label, rule) => command("replaceRule", (machine) => machine.replaceRule(label, rule)),
    replaceTerm: (next) => command("replaceTerm", (machine) => machine.replaceTerm(next)),
    publish: () => command("publish", (machine) => machine.publish()),
    trace: Object.freeze({
      subscribe: (listener: (entry: MachineTraceEntry) => void) => (
        inner("trace.subscribe").trace.subscribe(listener)
      ),
      read: () => inner("trace.read").trace.read(),
    }),
  };
  for (const value of Object.values(controller)) {
    if (typeof value === "function") registerRetainedOperationForTests(value, operationTarget);
  }
  runtime.subscribe(() => {
    const live = operationTarget.cell;
    if (live !== undefined && !live.disposed) {
      if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
        const hookIndex = findInspectionHookIndex(live.owner, live);
        const parentOperationId = currentOperationId();
        const pubOpId = allocateOperationId();
        const reason = currentInspectionReason();
        emitInspectionEvent({
          type: "machine-event",
          modelId: live.owner.id,
          hookIndex,
          ...(definition.name !== undefined ? { machineName: definition.name } : {}),
          eventKind: "published",
          operationId: pubOpId,
          ...(parentOperationId !== undefined ? { parentOperationId } : {}),
          causes: attachContextCauses(),
        });
        pushPendingCause(live.owner, {
          kind: "machine",
          operationId: pubOpId,
          modelId: live.owner.id,
          hookIndex,
          ...(definition.name !== undefined ? { machineName: definition.name } : {}),
          ...(reason !== undefined ? { reason } : {}),
        });
      }
      scheduleModel(live.owner, true);
    }
  });
  Object.assign(cell, {
    kind: "machine" as const,
    owner,
    type,
    runtime,
    controller: Object.freeze(controller),
    operationTarget,
    draft: undefined,
    disposed: false,
  });
  if (__BEHAVON_INSPECTOR__) {
    registerMachineCellMeta(cell, definition.name, options?.trace !== undefined && options.trace !== false);
  }
  return cell;
}

export function useMachine<Input>(
  type: MachineType<Input>,
  input: Input,
  options?: MachineOptions,
): readonly [meta: MachineMeta, controller: MachineController] {
  const context = requireContext("useMachine");
  const existing = activeHook(context, "machine") as MachineCell | undefined;
  if (existing !== undefined && existing.type !== type) {
    throw new Error("Behavon.useMachine MachineType changed at the same Hook position");
  }
  const cell = existing ?? createMachineCell(context.instance, type, input, options);
  if (existing === undefined) (context.transaction.provisionalMachines ??= new Set()).add(cell);
  context.draft.hooks.push(cell.draft ??= { kind: "machine", cell });
  context.hookIndex += 1;
  return [cell.runtime.getPublished(), cell.controller];
}

export function useSyncExternalStore<Snapshot>(
  subscribeFunction: (listener: () => void) => () => void,
  getSnapshotFunction: () => Snapshot,
): Snapshot {
  const context = requireContext("useSyncExternalStore");
  const existing = activeHook(context, "externalStore") as ExternalStoreCell | undefined;
  const value = invokeUserFunction("useSyncExternalStore evaluation getSnapshot", getSnapshotFunction);
  const subscriptionChanged = existing === undefined ||
    context.provisionalHooks.has(existing) ||
    existing.subscribe !== subscribeFunction;
  let cell: ExternalStoreCell;
  if (existing === undefined) {
    const operationTarget = createRetainedOperationTarget(context.instance, {
      kind: "externalStoreListener",
      owner: context.instance,
      cell: undefined,
    } as ExternalStoreOperationTarget);
    cell = {
      kind: "externalStore" as const,
      owner: context.instance,
      subscribe: subscribeFunction,
      getSnapshot: getSnapshotFunction as () => unknown,
      value,
      subscription: undefined,
      generation: 0,
      nextGeneration: 1,
      operationTarget,
    };
    operationTarget.cell = cell;
  } else cell = existing;
  context.draft.hooks.push({
    kind: "externalStore",
    cell,
    subscribe: subscribeFunction,
    getSnapshot: getSnapshotFunction as () => unknown,
    value,
    subscriptionChanged,
  });
  context.hookIndex += 1;
  return value;
}

function materializePortDraft(draft: ModelDraft): {
  readonly endpoints: Map<string, EndpointRecord>;
  readonly exports: Map<string, unknown>;
  readonly portMembers: Set<string>;
} {
  const layout = draft.portLayout;
  if (layout === undefined) {
    return {
      endpoints: draft.endpoints as Map<string, EndpointRecord>,
      exports: draft.exports as Map<string, unknown>,
      portMembers: draft.portMembers as Set<string>,
    };
  }
  const endpoints = new Map<string, EndpointRecord>();
  const exportsMap = new Map<string, unknown>();
  const portMembers = new Set<string>();
  const cursor = draft.portCursor;
  const entries = layout.entries;
  let port: RuntimePortDescriptor | undefined;
  for (let index = 0; index < cursor; index += 1) {
    const entry = entries[index];
    port = entry.descriptor;
    portMembers.add(entry.name);
    if (entry.role === "signal" || entry.role === "slot") {
      const hook = draft.hooks[entry.hookIndex] as DeclarationDraft;
      let endpoint = endpoints.get(entry.name);
      if (endpoint === undefined) {
        endpoint = { name: entry.name, order: endpoints.size, signals: noCallbackVersions, slots: noCallbackVersions };
        endpoints.set(entry.name, endpoint);
      }
      if (entry.role === "signal") {
        if (endpoint.signals === noCallbackVersions) endpoint.signals = [hook.callback];
        else (endpoint.signals as CallbackVersion[]).push(hook.callback);
      } else if (endpoint.slots === noCallbackVersions) {
        endpoint.slots = [hook.callback];
      } else {
        (endpoint.slots as CallbackVersion[]).push(hook.callback);
      }
    } else {
      const hook = draft.hooks[entry.hookIndex] as ExportDraft;
      exportsMap.set(entry.name, hook.value[entry.name]);
    }
  }
  draft.port = port;
  draft.endpoints = endpoints;
  draft.exports = exportsMap;
  draft.portMembers = portMembers;
  draft.portLayout = undefined;
  return { endpoints, exports: exportsMap, portMembers };
}

function buildCommittedPortLayout(draft: ModelDraft): CommittedPortLayout | undefined {
  const portDescriptor = draft.port;
  const draftEndpoints = draft.endpoints;
  if (portDescriptor === undefined || draftEndpoints === undefined) return undefined;
  const endpoints = new Array<EndpointRecord>(draftEndpoints.size);
  for (const record of draftEndpoints.values()) endpoints[record.order] = record;
  const signalCounts = new Array<number>(endpoints.length).fill(0);
  const slotCounts = new Array<number>(endpoints.length).fill(0);
  const entries: PortLayoutEntry[] = [];
  for (let hookIndex = 0; hookIndex < draft.hooks.length; hookIndex += 1) {
    const hook = draft.hooks[hookIndex];
    if (hook.kind === "signal" || hook.kind === "slot") {
      const port = hook.cell.port;
      if (port === undefined) return undefined;
      const descriptor = portDescriptors.get(port);
      const record = draftEndpoints.get(hook.name);
      if (descriptor === undefined || record === undefined) return undefined;
      const endpointIndex = record.order;
      const handlerIndex = hook.kind === "signal" ? signalCounts[endpointIndex]++ : slotCounts[endpointIndex]++;
      entries.push({
        hookIndex,
        port,
        descriptor,
        role: hook.kind,
        isExport: false,
        name: hook.name,
        endpointIndex,
        handlerIndex,
        exportValue: undefined,
        exportDraft: undefined,
      });
    } else if (hook.kind === "export") {
      const port = hook.cell.port;
      const portName = hook.cell.portName;
      if (port === undefined || portName === undefined) return undefined;
      const descriptor = portDescriptors.get(port);
      const member = descriptor?.members.get(portName);
      if (descriptor === undefined || member === undefined) return undefined;
      entries.push({
        hookIndex,
        port,
        descriptor,
        role: member.kind === "signal" ? "exportSignal" : "exportSnapshot",
        isExport: true,
        name: portName,
        endpointIndex: -1,
        handlerIndex: -1,
        exportValue: hook.value[portName],
        exportDraft: hook,
      });
    }
  }
  return { descriptor: portDescriptor, entries, endpoints };
}

function commitChangedEndpointEntry(
  instance: RuntimeModelInstance,
  layout: CommittedPortLayout,
  entry: PortLayoutEntry,
  nextCallback: CallbackVersion,
): void {
  const endpointIndex = entry.endpointIndex;
  const currentRecord = layout.endpoints[endpointIndex];
  const currentList = entry.role === "signal" ? currentRecord.signals : currentRecord.slots;
  if (currentList[entry.handlerIndex] === nextCallback) return;
  const nextList = currentList.length === 1 ? [nextCallback] : currentList.slice();
  if (currentList.length !== 1) nextList[entry.handlerIndex] = nextCallback;
  // Never mutate the committed EndpointRecord or its callback array in place.
  const updatedRecord: EndpointRecord = entry.role === "signal"
    ? { name: currentRecord.name, order: currentRecord.order, signals: nextList, slots: currentRecord.slots }
    : { name: currentRecord.name, order: currentRecord.order, signals: currentRecord.signals, slots: nextList };
  layout.endpoints[endpointIndex] = updatedRecord;
  instance.endpoints.set(currentRecord.name, updatedRecord);
}

function commitFastPathEndpoints(
  instance: RuntimeModelInstance,
  draft: ModelDraft,
  layout: CommittedPortLayout,
): void {
  const soleEntry = draft.soleChangedEntry;
  if (soleEntry !== undefined) {
    commitChangedEndpointEntry(instance, layout, soleEntry, draft.soleChangedCallback as CallbackVersion);
    return;
  }
  const entries = layout.entries;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.isExport) continue;
    const nextCallback = (draft.hooks[entry.hookIndex] as DeclarationDraft).callback;
    commitChangedEndpointEntry(instance, layout, entry, nextCallback);
  }
}

// Takes the descriptor that requirePortDescriptor returned, so each Hook looks its Port up once.
function registerPortMember(
  context: EvaluationContext,
  descriptor: RuntimePortDescriptor,
  name: string,
  expectedKind: RuntimePortMember["kind"],
): RuntimePortMember {
  const member = descriptor.members.get(name);
  if (member === undefined) {
    throw new Error(`Behavon Port has no declared member '${name}'`);
  }
  if (member.kind !== expectedKind) {
    throw new Error(
      `Behavon Port member '${name}' is declared as ${member.kind}, not ${expectedKind}`,
    );
  }
  if (context.draft.port !== undefined && context.draft.port !== descriptor) {
    throw new Error("Behavon Model cannot register members from more than one Port declaration");
  }
  context.draft.port = descriptor;
  (context.draft.portMembers as Set<string>).add(name);
  return member;
}

function assertPortDeclarationComplete(draft: ModelDraft): void {
  const layout = draft.portLayout;
  if (layout !== undefined) {
    if (draft.portCursor === layout.entries.length) return;
    materializePortDraft(draft);
  }
  const port = draft.port;
  if (port === undefined) return;
  const portMembers = draft.portMembers as Set<string>;
  const endpoints = draft.endpoints as Map<string, EndpointRecord>;
  const exportsMap = draft.exports as Map<string, unknown>;
  // Every name in these three collections came through registerPortMember with its declared
  // kind. An endpoint record exists only with a body of that kind, and an export only once
  // opened. So equal counts mean nothing is missing or extra. The walk below runs otherwise
  // and names the first member that is.
  if (
    portMembers.size === port.members.size &&
    endpoints.size === port.endpointMemberCount &&
    exportsMap.size === port.exportMemberCount
  ) return;
  for (const [name, member] of port.members) {
    if (!portMembers.has(name)) {
      throw new Error(`Behavon Model did not register declared Port member '${name}'`);
    }
    if (member.kind === "snapshot") {
      if (!exportsMap.has(name)) {
        throw new Error(`Behavon Model did not export declared Port snapshot '${name}'`);
      }
      continue;
    }
    const endpoint = endpoints.get(name);
    const matching = member.kind === "signal" ? endpoint?.signals.length : endpoint?.slots.length;
    const conflicting = member.kind === "signal" ? endpoint?.slots.length : endpoint?.signals.length;
    if ((matching ?? 0) === 0 || (conflicting ?? 0) > 0) {
      throw new Error(
        `Behavon Model did not register Port member '${name}' exclusively as ${member.kind}`,
      );
    }
    if (member.kind === "signal" && !exportsMap.has(name)) {
      throw new Error(`Behavon Model did not export declared Port Signal '${name}'`);
    }
  }
  for (const name of endpoints.keys()) {
    if (!port.members.has(name)) {
      throw new Error(`Behavon Model registered undeclared Port endpoint '${name}'`);
    }
  }
  for (const name of exportsMap.keys()) {
    if (!port.members.has(name)) {
      throw new Error(`Behavon Model registered undeclared Port export '${name}'`);
    }
  }
}

// Shared by every endpoint record for the role it has no body of. Frozen: never written.
const noCallbackVersions: readonly CallbackVersion[] = Object.freeze([]);

function resolveCallbackVersion(callback: UnknownCallback): CallbackVersion | undefined {
  return lastCreatedVersion !== undefined && lastCreatedVersion.callable === callback
    ? lastCreatedVersion
    : CallbackStamp.get(callback);
}

function declareEndpoint(
  role: "signal" | "slot",
  name: string,
  callback: UnknownCallback,
  port: PortDescriptor<object>,
): EndpointHandle {
  const context = requireContext(role === "signal" ? "useSignal" : "useSlot");
  const layout = context.draft.portLayout;
  if (layout !== undefined) {
    const entry = layout.entries[context.draft.portCursor];
    if (
      entry !== undefined &&
      entry.hookIndex === context.hookIndex &&
      entry.role === role &&
      entry.port === port &&
      entry.name === name
    ) {
      const callbackVersion = resolveCallbackVersion(callback);
      if (callbackVersion !== undefined && callbackVersion.provenance === context.instance.callbackProvenance) {
        const existing = context.baseHooks[context.hookIndex] as DeclarationCell;
        if (callbackVersion !== existing.callback) {
          if (!context.draft.hasEndpointChanges) {
            context.draft.hasEndpointChanges = true;
            context.draft.soleChangedEntry = entry;
            context.draft.soleChangedCallback = callbackVersion;
          } else {
            context.draft.soleChangedEntry = undefined;
            context.draft.soleChangedCallback = undefined;
          }
        }
        const committedDraft = existing.draft;
        const declaration: DeclarationDraft =
          committedDraft !== undefined && committedDraft.name === name && committedDraft.callback === callbackVersion
            ? committedDraft
            : { kind: role, cell: existing, name, callback: callbackVersion };
        context.draft.portCursor += 1;
        context.draft.hooks.push(declaration);
        context.hookIndex += 1;
        return existing.handle;
      }
    }
    materializePortDraft(context.draft);
  }
  const descriptor = requirePortDescriptor(port, role === "signal" ? "useSignal" : "useSlot");
  assertEndpointName(name);
  registerPortMember(context, descriptor, name, role);
  const exportsMap = context.draft.exports as Map<string, unknown>;
  const endpoints = context.draft.endpoints as Map<string, EndpointRecord>;
  if (exportsMap.has(name)) {
    throw new Error(`Behavon public member '${name}' cannot be both an endpoint and an export`);
  }
  const callbackVersion = resolveCallbackVersion(callback);
  if (callbackVersion === undefined || callbackVersion.provenance !== context.instance.callbackProvenance) {
    throw new Error(`Behavon.use${role === "signal" ? "Signal" : "Slot"} requires a managed callback from the same Model`);
  }
  const existing = activeHook(context, role) as DeclarationCell | undefined;
  if (existing !== undefined && existing.name !== name) {
    throw new Error(`Behavon public endpoint declaration changed from '${existing.name}' to '${name}'`);
  }
  if (existing !== undefined && existing.port !== port) {
    throw new Error(`Behavon public endpoint '${name}' changed its Port declaration`);
  }
  let endpoint = endpoints.get(name);
  if (endpoint === undefined) {
    endpoint = { name, order: endpoints.size, signals: noCallbackVersions, slots: noCallbackVersions };
    endpoints.set(name, endpoint);
  }
  if (role === "signal") {
    if (endpoint.signals === noCallbackVersions) endpoint.signals = [callbackVersion];
    else (endpoint.signals as CallbackVersion[]).push(callbackVersion);
  } else if (endpoint.slots === noCallbackVersions) endpoint.slots = [callbackVersion];
  else (endpoint.slots as CallbackVersion[]).push(callbackVersion);
  const handle = existing?.handle ?? getEndpointHandle(context.instance, name, role);
  const cell = existing ?? {
    kind: role,
    owner: context.instance,
    name,
    callback: callbackVersion,
    port,
    handle,
    draft: undefined,
  } as DeclarationCell;
  const committedDraft = cell.draft;
  const declaration: DeclarationDraft =
    committedDraft !== undefined && committedDraft.name === name && committedDraft.callback === callbackVersion
      ? committedDraft
      : { kind: role, cell, name, callback: callbackVersion };
  context.draft.hooks.push(declaration);
  context.hookIndex += 1;
  return handle;
}

type SignalPortName<Surface extends object> = {
  [Name in keyof Surface]-?: [Surface[Name]] extends [
    { readonly [endpointRole]: { readonly signal: true } }
  ] ? Name : never;
}[keyof Surface] & string;

type SlotPortName<Surface extends object> = {
  [Name in keyof Surface]-?: [Surface[Name]] extends [
    { readonly [endpointRole]: { readonly slot: true } }
  ] ? Name : never;
}[keyof Surface] & string;

type SignalPortArgs<Value> = Value extends Signal<infer Args> ? Args : never;
type SlotPortArgs<Value> = Value extends Slot<infer Args> ? Args : never;

export function useSignal<Surface extends object, Name extends SignalPortName<Surface>, Result>(
  port: PortDescriptor<Surface>,
  name: Name,
  callback: (...args: SignalPortArgs<Surface[Name]>) => Result,
): Surface[Name];
export function useSignal(
  port: PortDescriptor<object>,
  name: string,
  callback: UnknownCallback,
): Signal<readonly unknown[]> {
  return declareEndpoint("signal", name, callback, port).callable as Signal<readonly unknown[]>;
}

export function useSlot<Surface extends object, Name extends SlotPortName<Surface>, Result>(
  port: PortDescriptor<Surface>,
  name: Name,
  callback: (...args: SlotPortArgs<Surface[Name]>) => Result,
): Surface[Name];
export function useSlot(
  port: PortDescriptor<object>,
  name: string,
  callback: UnknownCallback,
): Slot<readonly unknown[]> {
  return declareEndpoint("slot", name, callback, port).callable as Slot<readonly unknown[]>;
}

// Signals, Slots, and exports exist only through a Port declared with createPort.
function requirePortDescriptor(port: unknown, api: "useSignal" | "useSlot" | "useExport"): RuntimePortDescriptor {
  const descriptor = (typeof port === "object" || typeof port === "function") && port !== null
    ? portDescriptors.get(port as PortDescriptor<object>)
    : undefined;
  if (descriptor === undefined) {
    throw new Error(`Behavon.${api} requires a Port created by Behavon.createPort as its first argument`);
  }
  return descriptor;
}

function createExportValue(
  initialize: () => Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const candidate = invokeUserFunction("useExport initializer", initialize);
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new Error("Behavon.useExport initializer must return a non-null plain object");
  }
  const prototype = Object.getPrototypeOf(candidate);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("Behavon.useExport initializer must return an ordinary object or null-prototype object");
  }
  if (Object.getOwnPropertySymbols(candidate).length > 0) {
    throw new Error("Behavon.useExport does not allow symbol properties");
  }
  const copy = Object.create(null) as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(candidate)) {
    const descriptor = Object.getOwnPropertyDescriptor(candidate, name) as PropertyDescriptor;
    if (!descriptor.enumerable) {
      throw new Error(`Behavon.useExport property '${name}' must be enumerable`);
    }
    if (!("value" in descriptor)) {
      throw new Error(`Behavon.useExport property '${name}' must be a data property`);
    }
    if (typeof descriptor.value === "function") {
      throw new Error(`Behavon.useExport property '${name}' must not be a function`);
    }
    if (reservedEndpointNames.has(name)) {
      throw new Error(`Behavon export name is reserved: ${name}`);
    }
    copy[name] = descriptor.value;
  }
  return Object.freeze(copy);
}

type SnapshotPortName<Surface extends object> = {
  [Name in keyof Surface]-?: Surface[Name] extends SnapshotRootId<unknown> ? Name : never;
}[keyof Surface] & string;

export function useExport<Surface extends object, Name extends SnapshotPortName<Surface> | SignalPortName<Surface>>(
  port: PortDescriptor<Surface>,
  name: Name,
): Surface[Name];
export function useExport<Surface extends object, Name extends SnapshotPortName<Surface>>(
  port: PortDescriptor<Surface>,
  name: Name,
  identity: Surface[Name],
): Surface[Name];
export function useExport(
  port: PortDescriptor<object>,
  name: string,
  providedIdentity?: SnapshotRootId<unknown>,
): unknown {
  const context = requireContext("useExport");
  const layout = context.draft.portLayout;
  if (layout !== undefined) {
    const entry = layout.entries[context.draft.portCursor];
    if (
      entry !== undefined &&
      entry.isExport &&
      entry.hookIndex === context.hookIndex &&
      entry.port === port &&
      entry.name === name
    ) {
      context.draft.portCursor += 1;
      context.draft.hooks.push(entry.exportDraft as ExportDraft);
      context.hookIndex += 1;
      return entry.exportValue;
    }
    materializePortDraft(context.draft);
  }
  const descriptor = requirePortDescriptor(port, "useExport");
  if (typeof name !== "string") {
    throw new Error("Behavon.useExport requires a declared Port member name");
  }
  if (descriptor.members.get(name)?.kind === "signal") {
    return exportPortSignal(context, port, descriptor, name);
  }
  const member = registerPortMember(context, descriptor, name, "snapshot") as Extract<
    RuntimePortMember,
    { kind: "snapshot" }
  >;
  const existing = activeHook(context, "export") as ExportCell | undefined;
  if (existing !== undefined && (existing.port !== port || existing.portName !== name)) {
    throw new Error("Behavon public export changed its Port declaration");
  }
  let cell = existing;
  if (cell === undefined) {
    let value: Readonly<Record<string, unknown>>;
    if (providedIdentity === undefined && member.marker) {
      // Same record createExportValue would build: no user code runs and the token is core-made.
      const record = Object.create(null) as Record<string, unknown>;
      record[name] = createMarkerSnapshotIdentity();
      value = Object.freeze(record);
    } else {
      value = createExportValue(() => {
        const identity = providedIdentity === undefined ? createId(member.descriptor) : providedIdentity;
        requireSnapshotRootToken(identity, "useExport");
        return { [name]: identity };
      });
    }
    cell = {
      kind: "export" as const,
      owner: context.instance,
      value,
      port,
      portName: name,
      draft: undefined,
    };
  }
  const exportsMap = context.draft.exports as Map<string, unknown>;
  const endpoints = context.draft.endpoints as Map<string, EndpointRecord>;
  if (exportsMap.has(name)) {
    throw new Error(`Behavon duplicate public export '${name}'`);
  }
  if (endpoints.has(name)) {
    throw new Error(`Behavon public member '${name}' cannot be both an endpoint and an export`);
  }
  const identity = cell.value[name];
  exportsMap.set(name, identity);
  context.draft.hooks.push(cell.draft ??= { kind: "export", cell, value: cell.value });
  context.hookIndex += 1;
  return identity;
}

// Opens a Port Signal implemented by useSignal: its handle becomes the public export of that name.
function exportPortSignal(
  context: EvaluationContext,
  port: PortDescriptor<object>,
  descriptor: RuntimePortDescriptor,
  name: string,
): unknown {
  registerPortMember(context, descriptor, name, "signal");
  const existing = activeHook(context, "export") as ExportCell | undefined;
  if (existing !== undefined && (existing.port !== port || existing.portName !== name)) {
    throw new Error("Behavon public export changed its Port declaration");
  }
  const exportsMap = context.draft.exports as Map<string, unknown>;
  const endpoints = context.draft.endpoints as Map<string, EndpointRecord>;
  if ((endpoints.get(name)?.signals.length ?? 0) === 0) {
    throw new Error(`Behavon.useExport requires Signal '${name}' to be registered with useSignal first`);
  }
  if (exportsMap.has(name)) {
    throw new Error(`Behavon duplicate public export '${name}'`);
  }
  const cell = existing ?? {
    kind: "export" as const,
    owner: context.instance,
    value: Object.freeze({ [name]: getEndpointHandle(context.instance, name).callable }),
    port,
    portName: name,
    draft: undefined,
  };
  exportsMap.set(name, cell.value[name]);
  context.draft.hooks.push(cell.draft ??= { kind: "export", cell, value: cell.value });
  context.hookIndex += 1;
  return cell.value[name];
}

function observationTargets(
  instance: RuntimeModelInstance,
  transaction: EvaluationTransaction,
): readonly RuntimeModelInstance[] {
  const draft = draftOf(transaction, instance);
  const hooks = draft?.hooks ?? instance.hooks;
  const targets: RuntimeModelInstance[] = [];
  for (const hook of hooks) {
    if (hook.kind === "model") targets.push(hook.target);
  }
  return targets;
}

function assertAcyclicModelObservation(
  owner: RuntimeModelInstance,
  target: RuntimeModelInstance,
  transaction: EvaluationTransaction,
): void {
  if (owner === target) {
    throw new Error(`Behavon.useModel cannot observe its own Model#${owner.id}`);
  }
  const visited = new Set<RuntimeModelInstance>();
  const pending = [target];
  while (pending.length > 0) {
    const current = pending.pop() as RuntimeModelInstance;
    if (current === owner) {
      throw new Error(
        `Behavon.useModel observation cycle detected between Model#${owner.id} and Model#${target.id}`,
      );
    }
    if (visited.has(current)) continue;
    visited.add(current);
    pending.push(...observationTargets(current, transaction));
  }
}

// A Model instance is a part of one parent at a time: only the Hook position that already observes it
// may observe it again. Everything else is rejected, whatever order the evaluations run in.
function assertExclusiveModelObservation(
  context: EvaluationContext,
  target: RuntimeModelInstance,
  existing: ModelObservationCell | undefined,
): void {
  const reject = (holder: RuntimeModelInstance, released: boolean): never => {
    throw new Error(
      `Behavon.useModel cannot observe Model#${target.id}: ` + (released
        ? `Model#${holder.id} released it during this update, and it can be observed once the update has completed`
        : `it is already observed by Model#${holder.id}`),
    );
  };
  if (target.observers !== undefined) {
    for (const observer of target.observers) {
      if (observer !== existing) reject(observer.owner, false);
    }
  }
  const held = heldModelTargets.get(target);
  if (held !== undefined && held !== existing) reject(held.owner, true);
  for (const hook of context.draft.hooks) {
    if (hook.kind === "model" && hook.target === target) reject(context.instance, false);
  }
  if (context.transaction.order !== undefined) {
    for (const draft of context.transaction.order) {
      if (draft.instance === context.instance) continue;
      for (const hook of draft.hooks) {
        if (hook.kind === "model" && hook.target === target) reject(draft.instance, false);
      }
    }
  }
}

export function useModel<Input, Output, Port extends object = object>(
  instance: ModelInstance<Input, Output, Port>,
): ModelHandle<Input, Output>;
export function useModel<Input, Output, Port extends object = object>(
  instanceRef: ModelInstance<Input, Output, Port>,
): ModelHandle<Input, Output> {
  const context = requireContext("useModel");
  const target = getInterfaceTarget<RuntimeModelInstance>(instanceRef as object);
  if (target === undefined) throw new Error("Behavon.useModel requires a live Model instance");
  if (
    (target.status === "disposing" || target.status === "disposed") &&
    target.hasTerminalError
  ) throw target.terminalError;
  requireLiveInstance(target, "model observation");
  assertAcyclicModelObservation(context.instance, target, context.transaction);
  const existing = activeHook(context, "model") as ModelObservationCell | undefined;
  assertExclusiveModelObservation(context, target, existing);
  const targetDraft = draftOf(context.transaction, target);
  const output = targetDraft !== undefined ? targetDraft.output : target.output;
  // The same target at the same Hook position is the same relation, so its setter keeps its identity.
  const relation = existing !== undefined && existing.target === target && existing.relation.status !== "ended"
    ? existing.relation
    : createModelRelation(context.instance.id);
  const cell = existing ?? {
    kind: "model" as const,
    owner: context.instance,
    target,
    output,
    relation,
  };
  context.draft.hasModelHooks = true;
  context.draft.hooks.push({ kind: "model", cell, target, output, relation });
  context.hookIndex += 1;
  return [output as Output, relation.setter as StateSetter<Input>];
}

export function usePort<Ref extends ModelRefBase>(ref: Ref): DependencyProxyForRef<Ref>;
export function usePort(ref: InterfaceTarget): unknown {
  const context = requireContext("usePort");
  const instance = getInterfaceTarget<RuntimeModelInstance>(ref as object);
  if (instance === undefined) throw new Error("Behavon.usePort requires a live Model instance");
  requireLiveInstance(instance, "dependency usePort");
  const existing = activeHook(context, "usePort") as UsePortCell | undefined;
  const cell: UsePortCell = existing ?? { kind: "usePort" as const, owner: context.instance, target: instance, draft: undefined };
  let portDraft = cell.draft;
  if (portDraft === undefined) cell.draft = portDraft = { kind: "usePort", cell, target: instance };
  else portDraft.target = instance;
  context.draft.hooks.push(portDraft);
  context.hookIndex += 1;
  return instance.dependencyProxy ??= createDependencyProxy(instance);
}

function resolveEndpointArgument(value: unknown, position: "source" | "destination"): EndpointHandle {
  if (typeof value !== "function") throw new Error(`Behavon.useConnect received an invalid ${position} endpoint`);
  const handle = endpointHandleRecords.get(value);
  if (handle === undefined) throw new Error(`Behavon.useConnect received an invalid ${position} endpoint`);
  if (position === "source" && handle.role === "slot") {
    throw new Error("Behavon.useConnect source must be a Signal handle");
  }
  if (position === "destination" && handle.role === "signal") {
    throw new Error("Behavon.useConnect destination must be a Slot handle");
  }
  requireLiveInstance(handle.model, `${position} connection endpoint '${handle.name}'`);
  if (!endpointView(handle.model).has(handle.name)) {
    throw new Error(`Behavon.useConnect received a missing ${position} endpoint '${handle.name}'`);
  }
  return handle;
}

function createConnectCell(
  owner: RuntimeModelInstance,
  source: EndpointHandle,
  destination: EndpointHandle | null,
): ConnectCell {
  const publicIdentity = Object.freeze({}) as Connection;
  const record: ConnectionRecord = {
    id: nextConnectionId++,
    order: nextConnectionOrder++,
    owner,
    source,
    destination,
    status: "provisional",
    publicIdentity,
    inboundPrevious: null,
    inboundNext: null,
    activationOrder: 0,
  };
  const disconnect = (): void => {
    requireOutsideRules();
    if (record.status !== "active") {
      throw new Error(`Behavon connection#${record.id} is already disconnected or stale`);
    }
    invalidateConnection(record, "manual");
  };
  return { kind: "connect", owner, record, disconnect };
}

export { Fact };
export function createRules<const S extends RuleSpec>(spec: S, ..._checks: RuleChecks<NoInfer<S>>): S {
  if (currentContext) throw new Error("Declare rules outside Model evaluation");
  validateRules(spec);
  return Object.freeze(spec);
}

export function useRules<S extends RuleSpec>(
  spec: S,
  bindings: Bindings & { signals: Record<keyof S["signals"], Signal<any> | null> },
  options?: { clock?: { now(): number } },
): Controller<S> {
  const context = requireContext("useRules");
  const owner = context.instance;
  const hookIndex = context.hookIndex;
  const instance = useMemo(() => ruleInstance(spec, id => getSnapshot(id)(), () => {
    requireLiveInstance(owner, "useRules");
    warnEvaluationOperation("useRules", "query", "rules:" + owner.id);
  }, __BEHAVON_INSPECTOR__ ? { modelId: owner.id, hookIndex } : undefined), rulesDependencies);
  if (spec !== instance.spec) throw new Error("useRules definition changed");
  const draft = context.draft.hooks[context.hookIndex - 1] as MemoDraft;
  draft.commitRules = invokeUserFunction("rule preparation", () =>
    instance.prepare(bindings, source => resolveEndpointArgument(source, "source"), options?.clock));
  if (__BEHAVON_INSPECTOR__) skipNextHookSiteCapture = true;
  useEffect(() => instance.clear, [instance]);
  if (__BEHAVON_INSPECTOR__) skipNextHookSiteCapture = false;
  return instance.controller as Controller<S>;
}

export function useListen<Args extends readonly unknown[]>(
  source: Signal<Args>,
  listener: (...args: NoInfer<[...Args]>) => unknown,
): void {
  const context = requireContext("useListen");
  const handle = resolveEndpointArgument(source, "source");
  const version = resolveCallbackVersion(listener as unknown as UnknownCallback);
  if (!version || version.provenance !== context.instance.callbackProvenance) {
    throw new Error("useListen requires a managed callback from the same Model");
  }
  const existing = activeHook(context, "connect") as ConnectCell | undefined;
  if (existing && !existing.record.listener && existing.record.destination) throw new Error("Changed connection Hook");
  const cell = !existing || existing.record.status === "invalid"
    ? createConnectCell(context.instance, handle, null) : existing;
  context.draft.hooks.push({ kind: "connect", cell, source: handle, destination: null, listener: version });
  context.hookIndex++;
}

// Warns once per connecting Model and endpoint, so re-evaluation does not repeat it.
function warnUnregisteredConnectionEndpoint(
  owner: RuntimeModelInstance,
  handle: { readonly model: RuntimeModelInstance; readonly name: string },
  position: "source" | "destination",
  registration: "Signal" | "Slot",
): void {
  if (!__BEHAVON_DEVELOPMENT__ || typeof console === "undefined") return;
  const key = `${position}:${handle.model.id}:${handle.name}`;
  const warned = unregisteredConnectionEndpointWarnings.get(owner) ?? new Set<string>();
  if (warned.has(key)) return;
  warned.add(key);
  unregisteredConnectionEndpointWarnings.set(owner, warned);
  try {
    console.warn(`Behavon connection ${position} '${handle.name}' has no ${registration} registration`);
  } catch {
    // A development diagnostic must not replace the operation's runtime result.
  }
}

export function useConnect<Args extends readonly unknown[]>(
  source: Signal<Args>,
  destination: SlotEndpoint<Readonly<Args>>,
): () => void {
  const context = requireContext("useConnect");
  const sourceHandle = resolveEndpointArgument(source, "source");
  const destinationHandle = resolveEndpointArgument(destination, "destination");
  const sourceRecord = endpointView(sourceHandle.model).get(sourceHandle.name) as EndpointRecord;
  if (sourceRecord.signals.length === 0) {
    warnUnregisteredConnectionEndpoint(context.instance, sourceHandle, "source", "Signal");
  }
  const destinationRecord = endpointView(destinationHandle.model).get(destinationHandle.name) as EndpointRecord;
  if (destinationRecord.slots.length === 0) {
    warnUnregisteredConnectionEndpoint(context.instance, destinationHandle, "destination", "Slot");
  }
  const existing = activeHook(context, "connect") as ConnectCell | undefined;
  if (existing?.record.listener) throw new Error("Changed connection Hook");
  const manualEndpointChanged =
    existing !== undefined &&
    existing.record.status === "manual" &&
    (existing.record.source?.model !== sourceHandle.model ||
      existing.record.source.name !== sourceHandle.name ||
      existing.record.destination?.model !== destinationHandle.model ||
      existing.record.destination.name !== destinationHandle.name);
  const cell = existing === undefined || existing.record.status === "invalid" || manualEndpointChanged
    ? createConnectCell(context.instance, sourceHandle, destinationHandle)
    : existing;
  context.draft.hooks.push({
    kind: "connect",
    cell,
    source: sourceHandle,
    destination: destinationHandle,
  });
  context.hookIndex += 1;
  return cell.disconnect;
}

export function useSnapshot<Root extends SnapshotRootId<unknown>>(root: Root): readonly [
  snapshot: SnapshotValue<Root> | undefined,
  publish: SnapshotPublisher<Root>,
] {
  const context = requireContext("useSnapshot");
  const rootMetadata = requireSnapshotPayloadToken(root, "useSnapshot");
  if (!rootMetadata.root) throw new Error("Behavon.useSnapshot requires the root snapshot identity");
  const existing = activeHook(context, "snapshot") as SnapshotCell | undefined;
  if (existing !== undefined && existing.root !== root) {
    const previous = getSnapshotTokenMetadata(existing.root)?.path ?? "unknown";
    throw new Error(`Behavon snapshot declaration changed from '${previous}' to '${rootMetadata.path}'`);
  }
  let cell: SnapshotCell;
  if (existing === undefined) {
    cell = {} as SnapshotCell;
    const sharedLease = context.draft.hooks.find(
      (hook): hook is SnapshotDraft => hook.kind === "snapshot" && hook.root === root,
    )?.cell.lease;
    const lease: SnapshotLease = sharedLease ?? {
      owner: context.instance,
      family: acquireSnapshotFamily(root),
      status: "provisional",
    };
    const publish = ((...args: readonly unknown[]) => {
      if (cell.owner.status === "disposing" || cell.owner.status === "disposed") return;
      if (args.length !== 1 && args.length !== 2) {
        throw new Error("Behavon.useSnapshot publisher expects exactly 1 or 2 arguments");
      }
      const childPublication = args.length === 2;
      const targetOrUpdate = args[0];
      const childUpdate = args[1];
      let node: SnapshotNodeRecord;
      let next: unknown;
      if (childPublication) {
        const targetMetadata = requireSnapshotPayloadToken(targetOrUpdate, "useSnapshot.publish");
        if (targetMetadata.family.root !== cell.root) {
          throw new Error("Behavon.useSnapshot publisher cannot target a different snapshot family");
        }
        if (targetOrUpdate === cell.root) {
          throw new Error("Behavon.useSnapshot publisher uses publish(value) for the root snapshot identity");
        }
        node = getFamilyNode(cell.family, targetOrUpdate as object);
        next = childUpdate;
      } else {
        node = (cell.node ??= getFamilyNode(cell.family, cell.root));
        next = targetOrUpdate;
      }
      if (!isLiveSnapshotNode(node)) return;
      warnEvaluationOperation(
        "useSnapshot.publish",
        `'${node.path}' owned by Model#${cell.owner.id}`,
        `snapshot:${cell.owner.id}:${node.path}`,
      );
      const previous = node.current;
      const candidate = typeof next === "function"
        ? invokeUserFunction(
          "useSnapshot functional updater",
          () => (next as (current: unknown) => unknown)(previous),
        )
        : next;
      if (typeof next === "function" && Object.is(candidate, previous)) return;
      const value = selectionPublication(candidate, cell.owner.id);
      if (Object.is(previous, value)) return;
      if (publishSnapshot(node, value)) {
        if (__BEHAVON_INSPECTOR__ && hasInspectionSubscribers()) {
          const parentOperationId = currentOperationId();
          const pubOpId = allocateOperationId();
          emitInspectionEvent({
            type: "snapshot-published",
            modelId: cell.owner.id,
            familyLabel: cell.family.label,
            path: node.path,
            previousValue: previous,
            value,
            subscriberCount: node.listenerCount,
            operationId: pubOpId,
            ...(parentOperationId !== undefined ? { parentOperationId } : {}),
            causes: attachContextCauses(),
          });
          notifySnapshotOrDefer(node, previous, pubOpId, cell.owner.id);
        } else {
          notifySnapshotOrDefer(node, previous, 0, cell.owner.id);
        }
      }
    }) as SnapshotPublisher<SnapshotRootId<unknown>>;
    Object.assign(cell, {
      kind: "snapshot" as const,
      owner: context.instance,
      root,
      family: lease.family,
      lease,
      publish,
      node: undefined,
      draft: undefined,
    });
    if (sharedLease === undefined) (context.transaction.provisionalSnapshots ??= new Set()).add(lease);
  } else cell = existing;
  const family = cell.family;
  // The root cannot change at this position and the family is the cell's own.
  context.draft.hooks.push(cell.draft ??= { kind: "snapshot", cell, root, family });
  context.hookIndex += 1;
  const snapshot = (cell.node ??= getFamilyNode(family, root)).current;
  return [snapshot as SnapshotValue<Root> | undefined, cell.publish as SnapshotPublisher<Root>];
}

export function createModel<Input, Output, Port extends object = object>(
  model: Model<Input, Output, Port>,
  initialInput: NoInfer<Input>,
): ModelInstance<Input, Output, Port>;
export function createModel<Input, Output, Port extends object = object>(
  model: Model<Input, Output, Port>,
  initialInput: NoInfer<Input>,
): ModelInstance<Input, Output, Port> {
  requireOutsideRules();
  if (currentContext !== undefined) {
    throw new Error(
      `Behavon.createModel cannot create an ownerless Model while evaluating Model#${currentContext.instance.id}`,
    );
  }
  const transaction = createTransaction();
  const instance = createModelInstance(model as unknown as UnknownModel, initialInput, transaction);
  try {
    try {
      prepareModel(instance, initialInput, transaction);
      commitTransaction(transaction);
      return instance.ref as ModelInstance<Input, Output, Port>;
    } catch (error: unknown) {
      if (__BEHAVON_INSPECTOR__) completeTransactionEvaluations(transaction, "error", error);
      abortTransaction(transaction);
      for (const staged of transaction.newInstances ?? emptySet) {
        if (staged.status === "active") {
          try {
            disposeInstance(staged, false, deferredFinalizationsOf(transaction));
          } catch {
            // Construction rollback preserves the original error.
          }
        } else deferredFinalizationsOf(transaction).add(staged);
      }
      throw error;
    }
  } finally {
    finalizeEvaluationTransaction(transaction);
  }
}

export function subscribe<Id extends SnapshotId<unknown>>(
  id: Id,
): (listener: () => void) => () => void {
  return getLiveSnapshotNode(id).subscribe;
}

export function getSnapshot<Id extends SnapshotId<unknown>>(
  id: Id,
): () => SnapshotValue<Id> | undefined {
  return getLiveSnapshotNode(id).getSnapshot as () => SnapshotValue<Id> | undefined;
}

export function getInterface(
  target: TypedModelRef<object> | DependencyProxy,
): BehavonInterfaceDescriptor;
export function getInterface(
  target: InterfaceTarget,
): BehavonInterfaceDescriptor {
  if ((typeof target !== "object" && typeof target !== "function") || target === null) {
    throw new Error("Behavon.getInterface requires a live Behavon ref or dependency Proxy");
  }
  const instance = getInterfaceTarget<RuntimeModelInstance>(target as object);
  if (instance === undefined) throw new Error("Behavon.getInterface received a non-Behavon target");
  requireLiveInstance(instance, "interface inspection");
  return {
    endpoints: [...instance.endpoints.values()]
      .sort((left, right) => left.order - right.order)
      .map((endpoint) => ({
        name: endpoint.name,
        signalRegistrations: endpoint.signals.length,
        slotRegistrations: endpoint.slots.length,
      })),
  };
}

function findInspectionHookIndex(owner: RuntimeModelInstance, cell: HookCell): number {
  const committedIndex = owner.hooks.indexOf(cell);
  if (committedIndex >= 0) return committedIndex;
  if (currentContext?.instance === owner) {
    return currentContext.draft.hooks.findIndex((draftHook) => draftHook.cell === cell);
  }
  return -1;
}

function recordEndpointInvocationsByKind(
  instance: RuntimeModelInstance,
  kind: "signal" | "slot",
  name: string,
): void {
  const draft = (currentContext === undefined ? undefined : draftOf(currentContext.transaction, instance));
  if (draft !== undefined) {
    for (const hook of draft.hooks) {
      if (hook.kind === kind && hook.name === name) recordEndpointInvocation(hook.cell);
    }
    return;
  }
  for (const hook of instance.hooks) {
    if (hook.kind === kind && hook.name === name) recordEndpointInvocation(hook);
  }
}

function completeDraftEvaluation(
  draft: ModelDraft,
  outcome: "commit" | "discard" | "retry" | "error",
  error?: unknown,
): void {
  if (!__BEHAVON_INSPECTOR__ || !hasInspectionSubscribers()) return;
  const info = getDraftEvalOperation(draft);
  if (info === undefined || info.completed) return;
  info.completed = true;
  const instance = draft.instance;
  const modelName = getInstanceInspectionMeta(instance)?.modelName ?? (instance.model.name || "AnonymousModel");
  const parentOperationId = currentOperationId();
  emitInspectionEvent({
    type: "evaluation-completed",
    modelId: instance.id,
    modelName,
    attempt: info.attempt,
    outcome,
    durationMs: Math.max(0, inspectionNow() - info.startTime),
    ...(outcome === "commit" || outcome === "discard" ? { output: draft.output } : {}),
    ...(error !== undefined ? { error } : {}),
    operationId: info.operationId,
    ...(parentOperationId !== undefined ? { parentOperationId } : {}),
    causes: [],
  });
}

function completeTransactionEvaluations(
  transaction: EvaluationTransaction,
  outcome: "commit" | "discard" | "error",
  error?: unknown,
): void {
  if (!__BEHAVON_INSPECTOR__ || !hasInspectionSubscribers()) return;
  if (transaction.order === undefined) {
    if (transaction.soleDraft !== undefined) {
      completeDraftEvaluation(transaction.soleDraft, outcome, outcome === "error" ? error : undefined);
    }
    return;
  }
  for (const draft of transaction.order) {
    completeDraftEvaluation(draft, outcome, outcome === "error" ? error : undefined);
  }
}

function buildHookInspection(cell: HookCell, index: number): HookInspection {
  switch (cell.kind) {
    case "state": {
      const stateInfo = mutableObserver.inspect(cell);
      const stateIdPath = cell.label !== undefined ? getStateIdentityPath(cell.label) : undefined;
      return Object.freeze({
        index,
        kind: cell.label === undefined ? "state" : "labelState",
        value: cell.value,
        queuedCount: stateInfo.queuedUpdates,
        ...(stateIdPath !== undefined ? { stateIdPath } : {}),
        locked: stateInfo.locked,
      });
    }
    case "arrayState": {
      const stateInfo = mutableObserver.inspect(cell);
      return Object.freeze({
        index,
        kind: "arrayState",
        value: cell.value,
        queuedCount: stateInfo.queuedUpdates,
        hasCommitted: cell.hasCommitted,
      });
    }
    case "reducer": {
      const stateInfo = mutableObserver.inspect(cell);
      return Object.freeze({
        index,
        kind: "reducer",
        value: cell.value,
        queuedCount: stateInfo.queuedUpdates,
      });
    }
    case "mutable":
      return Object.freeze({
        index,
        kind: "mutable",
        value: cell.value,
      });
    case "memo":
      if (cell.rules) {
        return Object.freeze({
          index,
          kind: "rules",
          ...(getRulesReader(cell.value as object) as RulesReader).detail(),
        });
      }
      return Object.freeze({
        index,
        kind: "memo",
        value: cell.value,
        dependencies: Object.freeze(Array.from(cell.dependencies)),
        recomputeCount: getMemoRecomputeCount(cell),
      });
    case "callback":
      return Object.freeze({
        index,
        kind: "callback",
        callbackName: cell.version.callback.name || "anonymous",
        dependencies: Object.freeze(Array.from(cell.dependencies)),
      });
    case "effect":
      return Object.freeze({
        index,
        kind: "effect",
        dependencies: cell.dependencies === undefined ? undefined : Object.freeze(Array.from(cell.dependencies)),
        hasActiveCleanup: cell.cleanup !== undefined && cell.cleanup.status === "active",
        executionCount: getEffectExecutionCount(cell),
      });
    case "externalStore": {
      const snapshotNode = getSnapshotNodeBySubscribe(cell.subscribe);
      return Object.freeze({
        index,
        kind: "externalStore",
        value: cell.value,
        subscribed: cell.subscription !== undefined && cell.subscription.status === "active",
        generation: cell.generation,
        ...(snapshotNode !== undefined ? { snapshotPath: snapshotNode.path } : {}),
      });
    }
    case "model":
      return Object.freeze({
        index,
        kind: "model",
        targetModelId: cell.target.id,
        cachedOutput: cell.output,
        relationStatus: cell.relation.status,
      });
    case "usePort":
      return Object.freeze({
        index,
        kind: "usePort",
        targetModelId: cell.target.id,
      });
    case "signal":
    case "slot":
      return Object.freeze({
        index,
        kind: cell.kind,
        name: cell.name,
        callbackName: cell.callback.callback.name || "anonymous",
        invocationCount: getEndpointInvocationCount(cell),
      });
    case "connect": {
      const record = cell.record;
      return Object.freeze({
        index,
        kind: "connect",
        connectionId: record.id,
        order: record.order,
        ...(record.listener
          ? {
              listener: true as const,
              destinationModelId: record.owner.id,
              callbackName: record.listener.callback.name || "anonymous",
            }
          : {}),
        ...(record.source !== null ? { sourceModelId: record.source.model.id, signal: record.source.name } : {}),
        ...(record.destination !== null
          ? { destinationModelId: record.destination.model.id, slot: record.destination.name }
          : {}),
        status: record.status,
      });
    }
    case "snapshot": {
      const rootNode = getFamilyNode(cell.family, cell.root);
      return Object.freeze({
        index,
        kind: "snapshot",
        familyLabel: cell.family.label,
        rootPath: rootNode.path,
        currentValue: rootNode.current,
        leaseStatus: cell.lease.status,
        ownerCount: cell.family.ownerCount,
        subscriberCount: rootNode.listenerCount,
      });
    }
    case "export": {
      const memberNames = Object.freeze(Object.keys(cell.value));
      let exportedKind: "signal" | "snapshot" = "signal";
      let snapshotPath: string | undefined;
      if (memberNames.length > 0) {
        const exportedVal = cell.value[memberNames[0]];
        const snapMeta = getSnapshotTokenMetadata(exportedVal);
        if (snapMeta !== undefined) {
          exportedKind = "snapshot";
          snapshotPath = snapMeta.path;
        }
      }
      return Object.freeze({
        index,
        kind: "export",
        memberNames,
        exportedKind,
        ...(snapshotPath !== undefined ? { snapshotPath } : {}),
      });
    }
    case "future":
      return Object.freeze({
        index,
        kind: "future",
        concurrency: cell.concurrency,
        snapshot: cell.snapshot,
        hasActiveRun: cell.active !== undefined,
        ...(cell.active !== undefined ? { activeRunPhase: cell.active.phase } : {}),
        queuedRunCount: cell.queue.length,
      });
    case "resource": {
      let activeActionCount = 0;
      for (const count of cell.activeActionsByToken.values()) activeActionCount += count;
      return Object.freeze({
        index,
        kind: "resource",
        input: cell.input,
        snapshot: cell.snapshot,
        ...(cell.operation !== undefined ? { activeOperationKind: cell.operation.kind } : {}),
        ...(cell.queue.length > 0 ? { queuedOperationKind: cell.queue[0].kind } : {}),
        activeActionCount,
        closeWaitingForActions: cell.closeWaitingForActions,
      });
    }
    case "machine": {
      const machineMeta = getMachineCellMeta(cell);
      let liveMeta: ReturnType<typeof cell.runtime.controller.get> | undefined;
      try {
        liveMeta = cell.runtime.controller.get();
      } catch {
        liveMeta = undefined;
      }
      if (liveMeta === undefined) {
        return Object.freeze({
          index,
          kind: "machine",
          ...(machineMeta?.name !== undefined ? { machineName: machineMeta.name } : {}),
          term: undefined as unknown as Term,
          ruleCount: 0,
          moduleNames: Object.freeze([]),
          traceEnabled: machineMeta?.traceEnabled ?? false,
          rules: Object.freeze([]),
          candidates: Object.freeze([]),
          candidatesTruncated: false,
        });
      }
      const traceEnabled = machineMeta?.traceEnabled ?? false;
      const traceEntries = traceEnabled ? cell.runtime.controller.trace.read() : undefined;
      const parsedRules = liveMeta.rules.map((rule) => machineRules.parseRule(rule));
      const ruleSummaries = Object.freeze(
        parsedRules.map((parsed) =>
          Object.freeze({
            label: parsed.label,
            lhs: parsed.lhs,
            rhs: parsed.rhs,
            conditional: parsed.condition !== undefined,
          })),
      );
      const candidateInfo = inspectMachineCandidates(liveMeta.term, parsedRules, 50);
      return Object.freeze({
        index,
        kind: "machine",
        ...(machineMeta?.name !== undefined ? { machineName: machineMeta.name } : {}),
        term: liveMeta.term,
        ruleCount: liveMeta.rules.length,
        moduleNames: Object.freeze(Object.keys(liveMeta.modules)),
        traceEnabled,
        ...(traceEntries !== undefined ? { traceEntries } : {}),
        rules: ruleSummaries,
        candidates: candidateInfo.candidates,
        candidatesTruncated: candidateInfo.truncated,
      });
    }
  }
}

if (__BEHAVON_INSPECTOR__) {
  registerRuntimePullAdapter({
    getSummary(rawInstance: object, meta: InstanceInspectionMeta): ModelSummary {
      const instance = rawInstance as RuntimeModelInstance;
      return Object.freeze({
        id: instance.id,
        name: meta.modelName,
        status: instance.status,
        createdAt: meta.createdAt,
        evaluationCount: meta.evaluationCount,
        commitCount: meta.commitCount,
        scheduled: instance.scheduled,
        evaluating: instance.evaluating,
        hasTerminalError: instance.hasTerminalError,
      });
    },
    getInspection(rawInstance: object, meta: InstanceInspectionMeta): ModelInspection {
      const instance = rawInstance as RuntimeModelInstance;
      const hooks = Object.freeze(
        instance.hooks.map((cell, index) => buildHookInspection(cell, index)),
      );
      const endpoints = Object.freeze(
        [...instance.endpoints.values()]
          .sort((left, right) => left.order - right.order)
          .map((endpoint) =>
            Object.freeze({
              name: endpoint.name,
              signalRegistrations: endpoint.signals.length,
              slotRegistrations: endpoint.slots.length,
              exported: instance.exports.has(endpoint.name),
            })),
      );
      const exportNameByRoot = new Map<object, string>();
      for (const [exportName, exportVal] of instance.exports.entries()) {
        if (typeof exportVal === "object" && exportVal !== null && getSnapshotTokenMetadata(exportVal) !== undefined) {
          exportNameByRoot.set(exportVal, exportName);
        }
      }
      const snapshots = Object.freeze(
        instance.hooks
          .filter((cell): cell is SnapshotCell => cell.kind === "snapshot")
          .map((cell) => {
            const rootNode = getFamilyNode(cell.family, cell.root);
            const exportName = exportNameByRoot.get(cell.root);
            return Object.freeze({
              ...(exportName !== undefined ? { exportName } : {}),
              familyLabel: cell.family.label,
              rootPath: rootNode.path,
              currentValue: rootNode.current,
              subscriberCount: rootNode.listenerCount,
            });
          }),
      );
      const observerModelIds = Object.freeze(
        instance.observers === undefined ? [] : [...instance.observers].map((observer) => observer.owner.id),
      );
      return Object.freeze({
        id: instance.id,
        name: meta.modelName,
        status: instance.status,
        createdAt: meta.createdAt,
        evaluationCount: meta.evaluationCount,
        commitCount: meta.commitCount,
        scheduled: instance.scheduled,
        evaluating: instance.evaluating,
        hasTerminalError: instance.hasTerminalError,
        ...(instance.hasTerminalError ? { terminalError: instance.terminalError } : {}),
        input: instance.input,
        queuedInputCount: instance.inputQueue.length,
        output: instance.output,
        hooks,
        ports: Object.freeze({ endpoints, snapshots }),
        observerModelIds,
      });
    },
    getHookSites(rawInstance: object, meta: InstanceInspectionMeta): ModelHookSites {
      const instance = rawInstance as RuntimeModelInstance;
      const recorded = modelHookStacks?.get(instance.model);
      const count = Math.max(instance.hooks.length, recorded?.length ?? 0);
      const stacks: (string | null)[] = [];
      let sharedSiteIndices: number[] | undefined;
      if (recorded !== undefined && count > 0) {
        for (let i = 0; i < count; i += 1) {
          if (recorded[i] === null) (sharedSiteIndices ??= []).push(i);
          stacks.push(recorded[i] ?? null);
        }
      }
      return Object.freeze({
        modelId: instance.id,
        modelName: meta.modelName,
        stacks: Object.freeze(stacks),
        ...(sharedSiteIndices && { sharedSiteIndices: Object.freeze(sharedSiteIndices) }),
      });
    },
    getRelations(rawInstances: Iterable<object>, filterModelId?: number): readonly ModelRelation[] {
      const instances = [...rawInstances] as RuntimeModelInstance[];
      instances.sort((left, right) => left.id - right.id);
      const snapshotConsumersByFamily = new Map<SnapshotFamilyRecord, Set<number>>();
      for (const inst of instances) {
        for (const hook of inst.hooks) {
          if (hook.kind !== "externalStore") continue;
          const snapNode = getSnapshotNodeBySubscribe(hook.subscribe);
          if (snapNode !== undefined) {
            const set = snapshotConsumersByFamily.get(snapNode.family) ?? new Set<number>();
            set.add(inst.id);
            snapshotConsumersByFamily.set(snapNode.family, set);
          }
        }
      }

      const relations: ModelRelation[] = [];
      const liveIds = new Set(instances.map((instance) => instance.id));
      const seenConnections = new Set<ConnectionRecord>();

      for (const inst of instances) {
        for (let hookIndex = 0; hookIndex < inst.hooks.length; hookIndex += 1) {
          const hook = inst.hooks[hookIndex];
          if (hook.kind === "model") {
            relations.push(Object.freeze({
              kind: "observation",
              observerModelId: inst.id,
              targetModelId: hook.target.id,
              hookIndex,
              relationStatus: hook.relation.status,
            }));
          } else if (hook.kind === "usePort") {
            relations.push(Object.freeze({
              kind: "port-reference",
              consumerModelId: inst.id,
              targetModelId: hook.target.id,
              hookIndex,
            }));
          } else if (hook.kind === "connect") {
            const record = hook.record;
            seenConnections.add(record);
            if (record.source !== null && record.destination !== null) {
              relations.push(Object.freeze({
                kind: "connection",
                connectionId: record.id,
                order: record.order,
                ownerModelId: record.owner.id,
                hookIndex,
                sourceModelId: record.source.model.id,
                signal: record.source.name,
                destinationModelId: record.destination.model.id,
                slot: record.destination.name,
                status: record.status,
              }));
            } else if (record.source !== null && record.listener && liveIds.has(record.source.model.id)) {
              relations.push(Object.freeze({
                kind: "listener",
                connectionId: record.id,
                sourceModelId: record.source.model.id,
                signal: record.source.name,
                listenerModelId: inst.id,
                hookIndex,
                callbackName: record.listener.callback.name || "anonymous",
                status: record.status,
              }));
            }
          } else if (hook.kind === "memo" && hook.rules) {
            const signals = (getRulesReader(hook.value as object) as RulesReader).signals();
            for (const [input, source] of Object.entries(signals)) {
              if (source === null || !liveIds.has(source.sourceModelId)) continue;
              relations.push(Object.freeze({
                kind: "rule-input",
                ...source,
                ownerModelId: inst.id,
                hookIndex,
                input,
              }));
            }
          } else if (hook.kind === "snapshot") {
            const rootNode = getFamilyNode(hook.family, hook.root);
            let totalSubscribers = 0;
            for (const node of hook.family.nodes.values()) totalSubscribers += node.listenerCount;
            const consumers = snapshotConsumersByFamily.get(hook.family);
            relations.push(Object.freeze({
              kind: "snapshot-channel",
              ownerModelId: inst.id,
              hookIndex,
              familyLabel: hook.family.label,
              rootPath: rootNode.path,
              subscriberCount: totalSubscribers,
              consumerModelIds: Object.freeze(consumers !== undefined ? [...consumers] : []),
            }));
          } else if (hook.kind === "externalStore") {
            const snapNode = getSnapshotNodeBySubscribe(hook.subscribe);
            relations.push(Object.freeze({
              kind: "external-store",
              consumerModelId: inst.id,
              hookIndex,
              subscribed: hook.subscription !== undefined && hook.subscription.status === "active",
              ...(snapNode !== undefined ? { snapshotPath: snapNode.path } : {}),
            }));
          }
        }
      }

      for (const record of activeConnections) {
        if (seenConnections.has(record) || record.source === null || record.destination === null) continue;
        relations.push(Object.freeze({
          kind: "connection",
          connectionId: record.id,
          order: record.order,
          ownerModelId: record.owner.id,
          sourceModelId: record.source.model.id,
          signal: record.source.name,
          destinationModelId: record.destination.model.id,
          slot: record.destination.name,
          status: record.status,
        }));
      }

      if (filterModelId === undefined) return Object.freeze(relations);
      return Object.freeze(
        relations.filter((relation) => {
          switch (relation.kind) {
            case "observation":
              return relation.observerModelId === filterModelId || relation.targetModelId === filterModelId;
            case "port-reference":
              return relation.consumerModelId === filterModelId || relation.targetModelId === filterModelId;
            case "connection":
              return (
                relation.ownerModelId === filterModelId ||
                relation.sourceModelId === filterModelId ||
                relation.destinationModelId === filterModelId
              );
            case "snapshot-channel":
              return (
                relation.ownerModelId === filterModelId ||
                relation.consumerModelIds.includes(filterModelId)
              );
            case "external-store":
              return relation.consumerModelId === filterModelId;
            case "listener":
              return relation.sourceModelId === filterModelId || relation.listenerModelId === filterModelId;
            case "rule-input":
              return relation.sourceModelId === filterModelId || relation.ownerModelId === filterModelId;
          }
        }),
      );
    },
    dispatchSignal(rawInstance: object, signal: string, args: unknown[]) {
      const instance = rawInstance as RuntimeModelInstance;
      if (instance.status !== "active") {
        throw new Error(`Model #${instance.id} is not active (status: ${instance.status})`);
      }
      if (!instance.exports.has(signal)) {
        throw new Error(`Signal '${signal}' is not exported by Model #${instance.id}`);
      }
      const exported = instance.exports.get(signal);
      const endpoint = endpointView(instance).get(signal);
      if (
        typeof exported !== "function" ||
        endpoint === undefined ||
        endpoint.signals.length === 0
      ) {
        throw new Error(`Exported member '${signal}' on Model #${instance.id} is not a Signal`);
      }
      const out: { operationId?: OperationId } = {};
      try {
        dispatchSignal(instance, signal, args, out);
        return Object.freeze({
          ok: true,
          modelId: instance.id,
          signal,
          ...(out.operationId !== undefined ? { operationId: out.operationId } : {}),
        });
      } catch (error: unknown) {
        return Object.freeze({
          ok: false,
          modelId: instance.id,
          signal,
          ...(out.operationId !== undefined ? { operationId: out.operationId } : {}),
          error,
        });
      }
    },
  });
}

const Behavon = Object.freeze({
  createId,
  createPort,
  createResource,
  createMachine,
  SnapshotType,
  StateType,
  SignalType,
  SlotType,
  useState,
  useLabelState,
  useArrayState,
  useReducer,
  useMutable,
  useSelection,
  useMemo,
  useCallback,
  useEffect,
  useFuture,
  useResource,
  useMachine,
  useSyncExternalStore,
  useSignal,
  useSlot,
  useExport,
  useModel,
  usePort,
  useConnect,
  useListen,
  Fact,
  createRules,
  useRules,
  useSnapshot,
  createModel,
  subscribe,
  getSnapshot,
  getInterface,
  transaction,
  futureDiagnostics,
});

export default Behavon;
