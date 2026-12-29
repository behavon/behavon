import type {
  FutureCancellationKind,
  FutureConcurrency,
  FutureSnapshot,
  MachineTraceEntry,
  ResourceClosedBy,
  ResourcePhase,
  ResourceSnapshot,
  Term,
} from "./index.js";
import type { ArrayStateContainer } from "./internal/array-state.js";
import {
  getCauseTokenForSignalInternal,
  getCurrentCauseTokenInternal,
  recordExternalEventInternal,
  runtimeInspectorInternal,
  withCauseTokenInternal,
  withExternalCauseInternal,
  withInspectionReasonInternal,
} from "./internal/runtime-inspection.js";
import {
  serializeInspectionValueInternal,
  serializeInspectionValueWithIdsInternal,
} from "./internal/inspection-serializer.js";
import {
  createInspectionCollectorInternal,
  createOfflineInspectionCollectorInternal,
} from "./internal/inspection-collector.js";
import {
  INSPECTION_BRIDGE_PROTOCOL,
  INSPECTION_QUERY_CAPABILITIES as INSPECTION_QUERY_CAPABILITIES_INTERNAL,
  connectInspectionBridgeInternal,
  executeInspectionQueryInternal,
} from "./internal/inspection-bridge.js";
import {
  diffInspectionValuesInternal,
  lookupInspectionPathInternal,
} from "./internal/inspection-diff.js";
import {
  LONG_TERM_HISTOGRAM_BOUNDS_MS,
  mergeLongTermStatsReports as mergeLongTermStatsReportsInternal,
} from "./internal/inspection-long-term-stats.js";
import {
  DEVTOOLS_PEER_PROTOCOL_V2,
  createDevToolsPeerController as createDevToolsPeerControllerInternal,
  getPeerRoleForMode,
  isPeerConnectMode,
  isPeerListenMode,
  preparePeerConnectUrl as preparePeerConnectUrlInternal,
  validatePeerConfig as validatePeerConfigInternal,
  type DevToolsPeerConfig,
  type DevToolsPeerController,
  type DevToolsPeerControllerOptions,
  type DevToolsPeerHostCallbacks,
  type DevToolsPeerListenerHandle,
  type DevToolsPeerMode,
  type DevToolsPeerRole,
  type DevToolsPeerSocketLike,
  type DevToolsPeerStatus,
  type DevToolsPeerTransportAdapter,
  type PeerSessionDescriptor,
  type PeerSessionRemoteMeta,
  type RemotePeerSessionRecord,
} from "./internal/devtools-peer.js";
import {
  computePeerPairingSas as computePeerPairingSasInternal,
  parsePeerPairingUri as parsePeerPairingUriInternal,
  type DevToolsPeerPairingOffer,
  type DevToolsPeerPairingResult,
  type DevToolsPeerPairingStatus,
} from "./internal/devtools-peer-pairing.js";
import {
  BRIDGE_HANDSHAKE_TIMEOUT_MS,
  BRIDGE_MAX_FRAME_BYTES,
  BRIDGE_MIN_TOKEN_LENGTH,
  BRIDGE_PQC_SUITE,
  BRIDGE_PRE_AUTH_MAX_FRAME_BYTES,
  BRIDGE_PRE_AUTH_MAX_TOTAL_BYTES,
  isBridgeProtocolString as isBridgeProtocolStringInternal,
  createBridgeHandshakeRateLimiter as createBridgeHandshakeRateLimiterInternal,
  createBridgePqcClientHandshake as createBridgePqcClientHandshakeInternal,
  createBridgePqcServerHandshake as createBridgePqcServerHandshakeInternal,
  isSafeBridgeUpgradeUrl as isSafeBridgeUpgradeUrlInternal,
  prepareBridgeConnectUrl as prepareBridgeConnectUrlInternal,
  validateBridgeToken as validateBridgeTokenInternal,
  type BridgeHandshakeRateLimiter,
  type BridgeHandshakeRateLimiterOptions,
  type PqcClientFinishMessage,
  type PqcClientHandshake,
  type PqcEncryptedFrameMessage,
  type PqcServerFinishMessage,
  type PqcServerHandshake,
  type PqcServerInitMessage,
  type PqcTransportChannel,
} from "./internal/inspection-pqc.js";

export type ModelId = number;
export type OperationId = number;
export type ConnectionId = number;
export type TransactionKey = number;
export type FutureRunKey = number;

export type ModelLifecycleStatus = "constructing" | "active" | "disposing" | "disposed";
export type ModelDisposeReason = "explicit" | "error" | "abort";

export interface CauseToken {
  readonly runtimeId: string;
  readonly operationId: OperationId;
  readonly modelId?: ModelId;
  readonly timestamp: number;
  readonly reason?: string;
}

export interface ExternalCauseDescriptor {
  readonly source: string;
  readonly externalId: string;
  readonly label?: string;
  readonly upstreamOperationId?: OperationId;
  readonly upstreamOperationIds?: readonly OperationId[];
  readonly upstreamRuntimeId?: string;
}

export interface InitialCause {
  readonly kind: "initial";
  readonly operationId: OperationId;
  readonly reason?: string;
}

export interface StateUpdateCause {
  readonly kind: "state-update";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly hookKind: "state" | "labelState" | "arrayState";
  readonly stateIdPath?: string;
  readonly arrayPath?: readonly number[];
  readonly renderPhase?: boolean;
  readonly deferredByTransactionKey?: TransactionKey;
  readonly reason?: string;
}

export interface ReducerDispatchCause {
  readonly kind: "reducer-dispatch";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly action?: unknown;
  readonly hasAction: boolean;
  readonly renderPhase?: boolean;
  readonly deferredByTransactionKey?: TransactionKey;
  readonly reason?: string;
}

export interface InputChangeCause {
  readonly kind: "input-change";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly sourceModelId?: ModelId;
  readonly renderPhase?: boolean;
  readonly reason?: string;
}

export interface ModelOutputCause {
  readonly kind: "model-output";
  readonly operationId: OperationId;
  readonly sourceModelId: ModelId;
  readonly hookIndex?: number;
  readonly previousOutput: unknown;
  readonly nextOutput: unknown;
  readonly reason?: string;
}

export interface ModelDisposedCause {
  readonly kind: "model-disposed";
  readonly operationId: OperationId;
  readonly sourceModelId: ModelId;
  readonly reason?: string;
}

export interface ExternalStoreCause {
  readonly kind: "external-store";
  readonly operationId?: OperationId;
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly snapshotPath?: string;
  readonly externalSource?: ExternalCauseDescriptor;
  readonly reason?: string;
}

export interface FutureCause {
  readonly kind: "future";
  readonly operationId: OperationId;
  readonly startedByOperationId?: OperationId;
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly runKey: FutureRunKey;
  readonly transition: "pending" | "fulfilled" | "rejected";
  readonly reason?: string;
}

export interface ResourceCause {
  readonly kind: "resource";
  readonly operationId: OperationId;
  readonly initiatedByOperationId?: OperationId;
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly phase: ResourcePhase;
  readonly closedBy?: ResourceClosedBy;
  readonly reason?: string;
}

export interface MachineCause {
  readonly kind: "machine";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly machineName?: string;
  readonly reason?: string;
}

export interface TransactionCause {
  readonly kind: "transaction";
  readonly operationId: OperationId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly role: "commit" | "unlock-deferred" | "rollback-deferred";
  readonly reason?: string;
}

export interface SignalDeliveryCause {
  readonly kind: "signal-delivery";
  readonly operationId: OperationId;
  readonly sourceModelId: ModelId;
  readonly signal: string;
  readonly connectionId: ConnectionId;
  readonly reason?: string;
}

export interface EvaluationCommitCause {
  readonly kind: "evaluation";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly attempt: number;
  readonly reason?: string;
}

export interface ExternalCorrelationCause {
  readonly kind: "external";
  readonly operationId?: OperationId;
  readonly descriptor: ExternalCauseDescriptor;
  readonly reason?: string;
}

export type ExecutionCause =
  | InitialCause
  | StateUpdateCause
  | ReducerDispatchCause
  | InputChangeCause
  | ModelOutputCause
  | ModelDisposedCause
  | ExternalStoreCause
  | FutureCause
  | ResourceCause
  | MachineCause
  | TransactionCause
  | SignalDeliveryCause
  | EvaluationCommitCause
  | ExternalCorrelationCause;

export interface ModelSummary {
  readonly id: ModelId;
  readonly name: string;
  readonly status: ModelLifecycleStatus;
  readonly createdAt: number;
  readonly evaluationCount: number;
  readonly commitCount: number;
  readonly scheduled: boolean;
  readonly evaluating: boolean;
  readonly hasTerminalError: boolean;
}

export interface StateHookInspection {
  readonly index: number;
  readonly kind: "state" | "labelState";
  readonly value: unknown;
  readonly queuedCount: number;
  readonly stateIdPath?: string;
  readonly locked: boolean;
}

/**
 * How a serialized snapshot (collector, bridge, exported session) shows a TypedArray.
 * `items` holds the first elements of the view; it is absent when the depth limit was reached.
 * `truncated` is `true` when `items` is shorter than `length` or absent.
 */
export interface InspectionTypedArrayValue {
  readonly __behavonInspect__: "TypedArray";
  readonly type: string;
  readonly length: number;
  readonly items?: readonly unknown[];
  readonly truncated?: true;
}

export interface ArrayStateHookInspection {
  readonly index: number;
  readonly kind: "arrayState";
  /**
   * The live container from `RuntimeInspector`. Serialized snapshots replace a TypedArray
   * with {@link InspectionTypedArrayValue} and an array with its serialized elements.
   */
  readonly value: ArrayStateContainer | InspectionTypedArrayValue;
  readonly queuedCount: number;
  readonly hasCommitted: boolean;
}

export interface ReducerHookInspection {
  readonly index: number;
  readonly kind: "reducer";
  readonly value: unknown;
  readonly queuedCount: number;
}

export interface MutableHookInspection {
  readonly index: number;
  readonly kind: "mutable";
  readonly value: unknown;
}

export interface MemoHookInspection {
  readonly index: number;
  readonly kind: "memo";
  readonly value: unknown;
  readonly dependencies: readonly unknown[];
  readonly recomputeCount: number;
}

export interface CallbackHookInspection {
  readonly index: number;
  readonly kind: "callback";
  readonly callbackName: string;
  readonly dependencies: readonly unknown[];
}

export interface EffectHookInspection {
  readonly index: number;
  readonly kind: "effect";
  readonly dependencies: readonly unknown[] | undefined;
  readonly hasActiveCleanup: boolean;
  readonly executionCount: number;
}

export interface ExternalStoreHookInspection {
  readonly index: number;
  readonly kind: "externalStore";
  readonly value: unknown;
  readonly subscribed: boolean;
  readonly generation: number;
  readonly snapshotPath?: string;
}

export interface ModelObservationHookInspection {
  readonly index: number;
  readonly kind: "model";
  readonly targetModelId: ModelId;
  readonly cachedOutput: unknown;
  readonly relationStatus: "pending" | "active" | "ended";
}

export interface UsePortHookInspection {
  readonly index: number;
  readonly kind: "usePort";
  readonly targetModelId: ModelId;
}

export interface EndpointDeclarationHookInspection {
  readonly index: number;
  readonly kind: "signal" | "slot";
  readonly name: string;
  readonly callbackName: string;
  readonly invocationCount: number;
}

export interface ConnectHookInspection {
  readonly index: number;
  readonly kind: "connect";
  readonly listener?: true;
  readonly connectionId: ConnectionId;
  readonly order: number;
  readonly sourceModelId?: ModelId;
  readonly signal?: string;
  readonly destinationModelId?: ModelId;
  readonly slot?: string;
  /** The listening callback of a `useListen` Hook (`listener: true`). */
  readonly callbackName?: string;
  readonly status: "provisional" | "active" | "manual" | "invalid" | "ownerDisposed";
}

export interface SnapshotHookInspection {
  readonly index: number;
  readonly kind: "snapshot";
  readonly familyLabel: string;
  readonly rootPath: string;
  readonly currentValue: unknown;
  readonly leaseStatus: "provisional" | "active" | "released";
  readonly ownerCount: number;
  readonly subscriberCount: number;
}

export interface ExportHookInspection {
  readonly index: number;
  readonly kind: "export";
  readonly memberNames: readonly string[];
  readonly exportedKind: "signal" | "snapshot";
  readonly snapshotPath?: string;
}

export interface FutureHookInspection {
  readonly index: number;
  readonly kind: "future";
  readonly concurrency: FutureConcurrency;
  readonly snapshot: FutureSnapshot<unknown>;
  readonly hasActiveRun: boolean;
  readonly activeRunPhase?: "queued" | "pending" | "running" | "terminal";
  readonly queuedRunCount: number;
}

export interface ResourceHookInspection {
  readonly index: number;
  readonly kind: "resource";
  readonly input: unknown;
  readonly snapshot: ResourceSnapshot<unknown>;
  readonly activeOperationKind?: "open" | "close";
  readonly queuedOperationKind?: "open" | "close";
  readonly activeActionCount: number;
  readonly closeWaitingForActions: boolean;
}

export interface MachineRuleInspection {
  readonly label: string;
  readonly lhs: Term;
  readonly rhs: Term;
  readonly conditional: boolean;
}

export interface MachineCandidateInspection {
  readonly ruleLabel: string;
  readonly path: readonly number[];
  readonly bindings: Readonly<Record<string, Term>>;
  readonly conditional: boolean;
  readonly conditionEvaluated: false;
}

export interface MachineHookInspection {
  readonly index: number;
  readonly kind: "machine";
  readonly machineName?: string;
  readonly term: Term;
  readonly ruleCount: number;
  readonly moduleNames: readonly string[];
  readonly traceEnabled: boolean;
  readonly traceEntries?: readonly MachineTraceEntry[];
  readonly rules?: readonly MachineRuleInspection[];
  readonly candidates?: readonly MachineCandidateInspection[];
  readonly candidatesTruncated?: boolean;
}

/** The committed binding of one `useRules` input. */
export interface RuleSignalBindingInspection {
  readonly sourceModelId: ModelId;
  readonly signal: string;
}

export interface RuleFactItemInspection {
  /** Rule clock time at which the item was loaded. */
  readonly at: number;
  /** The first Signal argument, which rules read as `payload`. */
  readonly value: unknown;
}

export interface RuleQueueFactInspection {
  readonly kind: "take" | "window";
  /** Name of the rules input that fills this Fact. */
  readonly input: string;
  readonly count: number;
  readonly max: number;
  /** `null` when the Fact has no time limit. */
  readonly within: number | null;
  /** Number of stored items. Items past `within` count until the next load or consumption removes them. */
  readonly itemCount: number;
  /** The oldest stored items, at most 100. */
  readonly items: readonly RuleFactItemInspection[];
}

export interface RuleFoldFactInspection {
  readonly kind: "fold";
  /** Names of the rules inputs that change this Fact. */
  readonly inputs: readonly string[];
  readonly state: unknown;
}

export type RuleFactInspection = RuleQueueFactInspection | RuleFoldFactInspection;

export interface RulesHookInspection {
  readonly index: number;
  readonly kind: "rules";
  /** By input name. `null` marks an input bound to `null`. */
  readonly signals: Readonly<Record<string, RuleSignalBindingInspection | null>>;
  readonly rules: Readonly<Record<string, { readonly facts: Readonly<Record<string, RuleFactInspection>> }>>;
  /** Decision name to the names of the rules it selects among. */
  readonly decisions: Readonly<Record<string, readonly string[]>>;
  /** `last` is the time the rules last read, or `null` before the first read. */
  readonly clock: { readonly custom: boolean; readonly last: number | null };
}

export type HookInspection =
  | StateHookInspection
  | ArrayStateHookInspection
  | ReducerHookInspection
  | MutableHookInspection
  | MemoHookInspection
  | CallbackHookInspection
  | EffectHookInspection
  | ExternalStoreHookInspection
  | ModelObservationHookInspection
  | UsePortHookInspection
  | EndpointDeclarationHookInspection
  | ConnectHookInspection
  | SnapshotHookInspection
  | ExportHookInspection
  | FutureHookInspection
  | ResourceHookInspection
  | MachineHookInspection
  | RulesHookInspection;

export interface EndpointPortInspection {
  readonly name: string;
  readonly signalRegistrations: number;
  readonly slotRegistrations: number;
  readonly exported: boolean;
}

export interface SnapshotPortInspection {
  readonly exportName?: string;
  readonly familyLabel: string;
  readonly rootPath: string;
  readonly currentValue: unknown;
  readonly subscriberCount: number;
}

export interface ModelInspection extends ModelSummary {
  readonly input: unknown;
  readonly queuedInputCount: number;
  readonly output: unknown;
  readonly terminalError?: unknown;
  readonly hooks: readonly HookInspection[];
  readonly ports: {
    readonly endpoints: readonly EndpointPortInspection[];
    readonly snapshots: readonly SnapshotPortInspection[];
  };
  readonly observerModelIds: readonly ModelId[];
  /** Per-path runtime object identity IDs (`WeakMap`-backed, scoped to `runtimeId`). */
  readonly objectIds?: Readonly<Record<string, ObjectIdentityId>>;
}

export interface ObservationRelation {
  readonly kind: "observation";
  readonly observerModelId: ModelId;
  readonly targetModelId: ModelId;
  readonly hookIndex: number;
  readonly relationStatus: "pending" | "active" | "ended";
}

export interface PortReferenceRelation {
  readonly kind: "port-reference";
  readonly consumerModelId: ModelId;
  readonly targetModelId: ModelId;
  readonly hookIndex: number;
}

export interface ConnectionRelation {
  readonly kind: "connection";
  readonly connectionId: ConnectionId;
  readonly order: number;
  readonly ownerModelId: ModelId;
  readonly hookIndex?: number;
  readonly sourceModelId: ModelId;
  readonly signal: string;
  readonly destinationModelId: ModelId;
  readonly slot: string;
  readonly status: "provisional" | "active" | "manual" | "invalid" | "ownerDisposed";
}

export interface SnapshotChannelRelation {
  readonly kind: "snapshot-channel";
  readonly ownerModelId: ModelId;
  readonly hookIndex: number;
  readonly familyLabel: string;
  readonly rootPath: string;
  readonly subscriberCount: number;
  readonly consumerModelIds: readonly ModelId[];
}

export interface ExternalStoreRelation {
  readonly kind: "external-store";
  readonly consumerModelId: ModelId;
  readonly hookIndex: number;
  readonly subscribed: boolean;
  readonly snapshotPath?: string;
}

/** A Model listens to a Signal with `useListen`. Both ends can be the same Model. */
export interface ListenerRelation {
  readonly kind: "listener";
  readonly connectionId: ConnectionId;
  readonly sourceModelId: ModelId;
  readonly signal: string;
  readonly listenerModelId: ModelId;
  readonly hookIndex: number;
  readonly callbackName: string;
  readonly status: ConnectionRelation["status"];
}

/** An input of a `useRules` Hook is bound to a Signal. Both ends can be the same Model. */
export interface RuleInputRelation {
  readonly kind: "rule-input";
  readonly sourceModelId: ModelId;
  readonly signal: string;
  readonly ownerModelId: ModelId;
  readonly hookIndex: number;
  readonly input: string;
}

export type ModelRelation =
  | ObservationRelation
  | PortReferenceRelation
  | ConnectionRelation
  | SnapshotChannelRelation
  | ExternalStoreRelation
  | ListenerRelation
  | RuleInputRelation;

export type ObjectIdentityId = number;

export interface InspectionEventBase {
  readonly sequence: number;
  readonly timestamp: number;
  readonly runtimeId: string;
  readonly modelId?: ModelId;
  readonly operationId: OperationId;
  readonly parentOperationId?: OperationId;
  readonly causes: readonly ExecutionCause[];
  /** Per-path runtime object identity IDs (`WeakMap`-backed, scoped to `runtimeId`). */
  readonly objectIds?: Readonly<Record<string, ObjectIdentityId>>;
}

export interface ModelCreatedEvent extends InspectionEventBase {
  readonly type: "model-created";
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly initialInput: unknown;
}

export interface ModelDisposedEvent extends InspectionEventBase {
  readonly type: "model-disposed";
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly reason: ModelDisposeReason;
  readonly error?: unknown;
  readonly lifetimeMs: number;
  readonly evaluationCount: number;
  readonly commitCount: number;
}

/**
 * Experimental. A setter or dispatch of a disposing or disposed Model was called and dropped.
 * Emitted only while disposed-access tracking is on.
 */
export interface DisposedAccessEvent extends InspectionEventBase {
  readonly type: "disposed-access";
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly api: "useState" | "useLabelState" | "useReducer" | "useArrayState";
  /** `-1` when the Hook position is not known. */
  readonly hookIndex: number;
  /** `"disposing"` while the Model was being disposed, `"disposed"` after. */
  readonly phase: "disposing" | "disposed";
  /** Calls through this handle since tracking started, this one included. */
  readonly accessCount: number;
  /** Top frames of the call stack, for the first calls through a handle only. */
  readonly callerStack?: string;
}

export interface SignalInvokedEvent extends InspectionEventBase {
  readonly type: "signal-invoked";
  readonly modelId: ModelId;
  readonly signal: string;
  readonly args: readonly unknown[];
}

export interface SignalReturnedEvent extends InspectionEventBase {
  readonly type: "signal-returned";
  readonly modelId: ModelId;
  readonly signal: string;
  readonly durationMs: number;
}

export interface SignalThrownEvent extends InspectionEventBase {
  readonly type: "signal-thrown";
  readonly modelId: ModelId;
  readonly signal: string;
  readonly durationMs: number;
  readonly error: unknown;
}

export interface SlotDeliveredEvent extends InspectionEventBase {
  readonly type: "slot-delivered";
  readonly modelId: ModelId;
  readonly slot: string;
  readonly args: readonly unknown[];
  readonly delivery: "connected" | "direct";
  readonly connectionId?: ConnectionId;
  readonly sourceModelId?: ModelId;
  readonly signal?: string;
}

export interface SlotReturnedEvent extends InspectionEventBase {
  readonly type: "slot-returned";
  readonly modelId: ModelId;
  readonly slot: string;
  readonly delivery: "connected" | "direct";
  readonly connectionId?: ConnectionId;
  readonly durationMs: number;
}

export interface SlotThrownEvent extends InspectionEventBase {
  readonly type: "slot-thrown";
  readonly modelId: ModelId;
  readonly slot: string;
  readonly delivery: "connected" | "direct";
  readonly connectionId?: ConnectionId;
  readonly durationMs: number;
  readonly error: unknown;
}

/** A `useListen` callback runs. `modelId` is the listening Model. */
export interface ListenerDeliveredEvent extends InspectionEventBase {
  readonly type: "listener-delivered";
  readonly modelId: ModelId;
  readonly callbackName: string;
  readonly args: readonly unknown[];
  readonly connectionId: ConnectionId;
  readonly sourceModelId: ModelId;
  readonly signal: string;
}

export interface ListenerReturnedEvent extends InspectionEventBase {
  readonly type: "listener-returned";
  readonly modelId: ModelId;
  readonly callbackName: string;
  readonly connectionId: ConnectionId;
  /** Synchronous time only. A returned Promise is not waited for. */
  readonly durationMs: number;
}

export interface ListenerThrownEvent extends InspectionEventBase {
  readonly type: "listener-thrown";
  readonly modelId: ModelId;
  readonly callbackName: string;
  readonly connectionId: ConnectionId;
  readonly durationMs: number;
  readonly error: unknown;
}

export interface RuleFactReference {
  readonly rule: string;
  readonly fact: string;
}

export type RuleFactLoadInspection =
  | RuleFactReference & {
    readonly hookIndex: number;
    readonly kind: "take" | "window";
    /** Stored items after the load. */
    readonly itemCount: number;
    /** Items this load pushed out because the Fact was at `max`. */
    readonly evictedCount: number;
  }
  | RuleFactReference & { readonly hookIndex: number; readonly kind: "fold" };

/** A Signal call filled Facts of `modelId`. One event for each Model that owns the rules. */
export interface RuleFactsLoadedEvent extends InspectionEventBase {
  readonly type: "rule-facts-loaded";
  readonly modelId: ModelId;
  readonly sourceModelId: ModelId;
  readonly signal: string;
  /** Names of the rules inputs bound to this Signal that filled a Fact. */
  readonly inputs: readonly string[];
  readonly facts: readonly RuleFactLoadInspection[];
}

export type RuleMismatchReason =
  /** An input of the rule is bound to `null`. */
  | "input-null"
  /** A `take` Fact holds fewer items than its `count`. */
  | "not-enough-items"
  /** A `window` Fact does not meet its `count`. */
  | "window-condition"
  /** `when` returned a falsy value. */
  | "when-false";

export type RuleAskedEvent = InspectionEventBase & {
  readonly type: "rule-asked";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly rule: string;
  readonly arg: unknown;
} & (
  | { readonly matched: true; readonly value: unknown }
  | { readonly matched: false; readonly reason: RuleMismatchReason }
);

export type RuleEvaluationInspection =
  | { readonly rule: string; readonly matched: true }
  | { readonly rule: string; readonly matched: false; readonly reason: RuleMismatchReason };

export interface RuleDecidedEvent extends InspectionEventBase {
  readonly type: "rule-decided";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly decision: string;
  readonly arg: unknown;
  readonly result: unknown;
  /** Only the rules this decision evaluated, in evaluation order. */
  readonly evaluated: readonly RuleEvaluationInspection[];
  readonly consumed: readonly { readonly rule: string; readonly itemCount: number }[];
}

/** A commit replaced a Signal of a `useRules` Hook, or its clock while items were stored. */
export interface RuleBindingsChangedEvent extends InspectionEventBase {
  readonly type: "rule-bindings-changed";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  /** Every input by name, changed or not. `null` marks an input bound to `null`. */
  readonly bindings: Readonly<Record<string, {
    readonly previous: RuleSignalBindingInspection | null;
    readonly next: RuleSignalBindingInspection | null;
  }>>;
  readonly clockChanged: boolean;
  /** Facts that started over: every Fact on a replaced input, and queues a new clock emptied. */
  readonly resetFacts: readonly RuleFactReference[];
}

export interface StateEnqueuedEvent extends InspectionEventBase {
  readonly type: "state-enqueued";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly hookKind: "state" | "labelState" | "arrayState" | "reducer";
  readonly stateIdPath?: string;
  readonly arrayPath?: readonly number[];
  readonly payload: unknown;
  readonly disposition: "queued" | "render-phase" | "deferred-transaction";
  readonly deferredByTransactionKey?: TransactionKey;
}

export interface InputEnqueuedEvent extends InspectionEventBase {
  readonly type: "input-enqueued";
  readonly modelId: ModelId;
  readonly payload: unknown;
  readonly disposition: "queued" | "render-phase";
  readonly sourceModelId?: ModelId;
}

export interface ModelScheduledEvent extends InspectionEventBase {
  readonly type: "model-scheduled";
  readonly modelId: ModelId;
  readonly independentActivationRequired: boolean;
}

export interface FlushStartedEvent extends InspectionEventBase {
  readonly type: "flush-started";
  readonly scheduledCount: number;
}

export interface FlushCompletedEvent extends InspectionEventBase {
  readonly type: "flush-completed";
  readonly durationMs: number;
}

export interface EvaluationStartedEvent extends InspectionEventBase {
  readonly type: "evaluation-started";
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly attempt: number;
  readonly input: unknown;
}

export interface EvaluationCompletedEvent extends InspectionEventBase {
  readonly type: "evaluation-completed";
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly attempt: number;
  readonly outcome: "commit" | "discard" | "retry" | "error";
  readonly durationMs: number;
  readonly output?: unknown;
  readonly error?: unknown;
}

export interface ModelCommittedEvent extends InspectionEventBase {
  readonly type: "model-committed";
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly evaluationOperationId: OperationId;
  readonly input: unknown;
  readonly previousOutput: unknown;
  readonly output: unknown;
  readonly outputChanged: boolean;
}

export interface EffectExecutedEvent extends InspectionEventBase {
  readonly type: "effect-executed";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly phase: "setup" | "cleanup";
  readonly durationMs: number;
  readonly error?: unknown;
}

export interface ConnectionChangedEvent extends InspectionEventBase {
  readonly type: "connection-changed";
  readonly connectionId: ConnectionId;
  readonly ownerModelId: ModelId;
  readonly sourceModelId: ModelId;
  readonly signal: string;
  readonly destinationModelId: ModelId;
  readonly slot: string;
  readonly change: "connected" | "disconnected";
  readonly status: "provisional" | "active" | "manual" | "invalid" | "ownerDisposed";
}

export interface SnapshotPublishedEvent extends InspectionEventBase {
  readonly type: "snapshot-published";
  readonly modelId: ModelId;
  readonly familyLabel: string;
  readonly path: string;
  readonly previousValue: unknown;
  readonly value: unknown;
  readonly subscriberCount: number;
}

export interface LockedStateDescriptor {
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly stateIdPath?: string;
}

export interface TransactionStateChange {
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly stateIdPath?: string;
  readonly previousValue: unknown;
  readonly nextValue: unknown;
}

export interface TransactionStartedEvent extends InspectionEventBase {
  readonly type: "transaction-started";
  readonly modelId: ModelId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly nested: boolean;
  readonly lockedStates: readonly LockedStateDescriptor[];
}

export interface TransactionStagedEvent extends InspectionEventBase {
  readonly type: "transaction-staged";
  readonly modelId: ModelId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly hookIndex: number;
  readonly stateIdPath?: string;
  readonly previousValue: unknown;
  readonly nextValue: unknown;
}

export interface TransactionCommittedEvent extends InspectionEventBase {
  readonly type: "transaction-committed";
  readonly modelId: ModelId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly nested: boolean;
  readonly participantModelIds: readonly ModelId[];
  readonly changes: readonly TransactionStateChange[];
  readonly durationMs: number;
}

export interface TransactionRolledBackEvent extends InspectionEventBase {
  readonly type: "transaction-rolledback";
  readonly modelId: ModelId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly nested: boolean;
  readonly reason: "explicit" | "exception" | "owner-disposed";
  readonly error?: unknown;
}

export interface FutureTransitionEvent extends InspectionEventBase {
  readonly type: "future-transition";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly runKey: FutureRunKey;
  readonly concurrency: FutureConcurrency;
  readonly transition: "started" | "pending" | "fulfilled" | "rejected" | "cancelled" | "late-rejection";
  readonly startedByOperationId?: OperationId;
  readonly input: unknown;
  readonly value?: unknown;
  readonly error?: unknown;
  readonly cancellationKind?: FutureCancellationKind;
}

export interface ResourceTransitionEvent extends InspectionEventBase {
  readonly type: "resource-transition";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly transition:
    | "open-requested"
    | "opening"
    | "opened"
    | "open-failed"
    | "close-requested"
    | "closing"
    | "closed"
    | "close-failed"
    | "abort-requested"
    | "aborted"
    | "lost"
    | "action-invoked";
  readonly initiatedByOperationId?: OperationId;
  readonly phase: ResourcePhase;
  readonly closedBy?: ResourceClosedBy;
  readonly reason?: unknown;
  readonly error?: unknown;
  readonly actionName?: string;
}

export interface MachineInspectionEvent extends InspectionEventBase {
  readonly type: "machine-event";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly machineName?: string;
  readonly eventKind: "command" | "published";
  readonly command?: string;
}

export type ExternalOperationStatus =
  | "started"
  | "progress"
  | "completed"
  | "failed"
  | "cancelled";

export interface ExternalOperationEvent extends InspectionEventBase {
  readonly type: "external-operation";
  readonly source: string;
  readonly externalId: string;
  readonly eventKind: string;
  readonly label: string;
  readonly status?: ExternalOperationStatus;
  readonly durationMs?: number;
  readonly data?: unknown;
  readonly error?: unknown;
}

export interface ExternalEventInput {
  readonly source: string;
  readonly externalId: string;
  readonly eventKind: string;
  readonly label: string;
  readonly operationId?: OperationId;
  readonly parentOperationId?: OperationId;
  readonly modelId?: ModelId;
  readonly upstreamCauses?: readonly ExternalCauseDescriptor[];
  readonly upstreamOperationIds?: readonly OperationId[];
  readonly status?: ExternalOperationStatus;
  readonly durationMs?: number;
  readonly data?: unknown;
  readonly error?: unknown;
  readonly reason?: string;
}

export type InspectionEvent =
  | ModelCreatedEvent
  | ModelDisposedEvent
  | SignalInvokedEvent
  | SignalReturnedEvent
  | SignalThrownEvent
  | SlotDeliveredEvent
  | SlotReturnedEvent
  | SlotThrownEvent
  | ListenerDeliveredEvent
  | ListenerReturnedEvent
  | ListenerThrownEvent
  | RuleFactsLoadedEvent
  | RuleAskedEvent
  | RuleDecidedEvent
  | RuleBindingsChangedEvent
  | StateEnqueuedEvent
  | InputEnqueuedEvent
  | ModelScheduledEvent
  | FlushStartedEvent
  | FlushCompletedEvent
  | EvaluationStartedEvent
  | EvaluationCompletedEvent
  | ModelCommittedEvent
  | EffectExecutedEvent
  | ConnectionChangedEvent
  | SnapshotPublishedEvent
  | TransactionStartedEvent
  | TransactionStagedEvent
  | TransactionCommittedEvent
  | TransactionRolledBackEvent
  | FutureTransitionEvent
  | ResourceTransitionEvent
  | MachineInspectionEvent
  | ExternalOperationEvent
  | DisposedAccessEvent;

export interface ResolvedHookSite {
  readonly name: string | null;
  /** Present only when resolved locally for diagnostics; never persisted in exported sessions. */
  readonly file?: string | null;
  readonly line?: number | null;
  readonly column?: number | null;
}

export interface ModelHookSites {
  /** Sorted internal slot indices that share the preceding Hook's source location. */
  readonly sharedSiteIndices?: readonly number[];
  readonly modelId: ModelId;
  readonly modelName?: string;
  readonly stacks: readonly (string | null)[];
  readonly names?: readonly (string | null)[];
}

/** One-based source coordinates. Browser files are relative to the project for this origin. */
export interface HookSourceLocation {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly origin?: string;
}

export interface GetHookSitesQueryResult {
  readonly sharedSiteIndices?: readonly number[];
  readonly found: boolean;
  readonly modelId: ModelId;
  readonly modelName?: string;
  readonly stacks: readonly (string | null)[];
  readonly names?: readonly (string | null)[];
  /** Resolved by the UI host for live navigation. Never persisted in a session export. */
  readonly locations?: readonly (HookSourceLocation | null)[];
}

export interface RuntimeInspector {
  readonly runtimeId: string;
  readonly enabled: boolean;
  getModels(): readonly ModelSummary[];
  getModel(id: ModelId): ModelInspection | undefined;
  getHookSites?(id: ModelId): ModelHookSites | undefined;
  getRelations(id?: ModelId): readonly ModelRelation[];
  getModelId(refOrProxy: object): ModelId | undefined;
  subscribe(listener: (event: InspectionEvent) => void): () => void;
}

export interface InspectionSerializeOptions {
  readonly maxDepth?: number;
  readonly maxEntries?: number;
  readonly maxStringLength?: number;
  readonly mask?: (key: string | number | undefined, value: unknown) => unknown;
}

export interface DroppedEventRange {
  readonly kind: "evicted" | "paused" | "filtered";
  readonly fromSequence: number;
  readonly toSequence: number;
  readonly count: number;
}

export interface RecordedModelSummary extends ModelSummary {
  readonly discoveredBeforeAttach: boolean;
  readonly disposedAt?: number;
  readonly lifetimeMs?: number;
  readonly disposeReason?: ModelDisposeReason;
  readonly terminalError?: unknown;
}

export interface RelationshipGraph {
  readonly models: readonly ModelSummary[];
  readonly relations: readonly ModelRelation[];
}

export interface CausalityEdge {
  readonly fromOperationId: OperationId;
  readonly toOperationId: OperationId;
  readonly relation: "cause" | "parent" | "async-origin" | "external-origin";
  readonly causeKind?: ExecutionCause["kind"];
}

export interface UnobservedCausalBoundary {
  readonly targetOperationId: OperationId;
  readonly referencedOperationId?: OperationId;
  readonly reason: "evicted" | "before-attach" | "external";
  readonly externalSource?: ExternalCauseDescriptor;
}

export interface CausalityNode {
  readonly operationId: OperationId;
  readonly parentOperationId?: OperationId;
  readonly primaryType: InspectionEvent["type"];
  readonly modelId?: ModelId;
  readonly label: string;
  readonly timestamp: number;
  readonly events: readonly InspectionEvent[];
  readonly causes: readonly ExecutionCause[];
  readonly directCauseOperationIds: readonly OperationId[];
  readonly directEffectOperationIds: readonly OperationId[];
}

export interface CausalityGraph {
  readonly rootOperationId: OperationId;
  readonly direction: "backward" | "forward";
  readonly nodes: readonly CausalityNode[];
  readonly edges: readonly CausalityEdge[];
  readonly unobservedBoundaries: readonly UnobservedCausalBoundary[];
}

export interface EvaluationRecord {
  readonly operationId: OperationId;
  readonly commitOperationId?: OperationId;
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly attempt: number;
  readonly timestamp: number;
  readonly causes: readonly ExecutionCause[];
  readonly outcome: "commit" | "discard" | "retry" | "error" | "in-progress";
  readonly outputChanged?: boolean;
  readonly durationMs?: number;
  readonly input: unknown;
  readonly previousOutput?: unknown;
  readonly output?: unknown;
  readonly error?: unknown;
}

export type InspectionDiffKind = "added" | "removed" | "changed";

export interface InspectionDiffEntry {
  readonly path: string;
  readonly kind: InspectionDiffKind;
  readonly before?: unknown;
  readonly after?: unknown;
}

export interface InspectionDiffOptions {
  readonly maxEntries?: number;
  readonly maxDepth?: number;
  readonly basePath?: string;
}

export interface InspectionDiffResult {
  readonly changed: boolean;
  readonly entries: readonly InspectionDiffEntry[];
  readonly truncated: boolean;
  readonly partial: boolean;
  readonly omitted: boolean;
}

export interface InspectionPathLookupResult {
  readonly path: string;
  /** Equivalent tree path when the supplied spelling differs. */
  readonly canonicalPath?: string;
  readonly pathFound: boolean;
  readonly omitted: boolean;
  readonly value?: unknown;
  readonly failedAtSegment?: string;
  readonly error?: string;
}

export interface DiagnosticsModelMetric {
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly status: ModelLifecycleStatus;
  readonly evaluationCount: number;
  readonly commitCount: number;
  readonly wastedCommitCount: number;
  readonly discardCount: number;
  readonly retryCount: number;
  readonly errorCount: number;
  readonly totalDurationMs: number;
  readonly averageDurationMs: number;
  readonly maxDurationMs: number;
  readonly lastOperationId?: OperationId;
}

export interface DiagnosticsSignalMetric {
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly signal: string;
  readonly count: number;
  readonly thrownCount: number;
  readonly totalDurationMs: number;
  readonly averageDurationMs: number;
  readonly lastOperationId?: OperationId;
}

export interface DiagnosticsDuplicateConnection {
  readonly sourceModelId: ModelId;
  readonly sourceModelName: string;
  readonly signal: string;
  readonly destinationModelId: ModelId;
  readonly destinationModelName: string;
  readonly slot: string;
  readonly count: number;
  readonly connectionIds: readonly ConnectionId[];
}

export interface DiagnosticsSummaryOptions {
  readonly limit?: number;
  readonly fromSequence?: number;
  readonly toSequence?: number;
}

export interface DiagnosticsSummary {
  readonly generatedAt: number;
  readonly windowed: true;
  readonly truncated: boolean;
  readonly droppedEventCount: number;
  readonly totalEvaluations: number;
  readonly totalWastedCommits: number;
  readonly totalRetries: number;
  readonly totalErrors: number;
  readonly totalSignalInvocations: number;
  readonly slowModels: readonly DiagnosticsModelMetric[];
  readonly wastedModels: readonly DiagnosticsModelMetric[];
  readonly errorModels: readonly DiagnosticsModelMetric[];
  readonly retryModels: readonly DiagnosticsModelMetric[];
  readonly duplicateConnections: readonly DiagnosticsDuplicateConnection[];
  readonly topSignals: readonly DiagnosticsSignalMetric[];
}

export interface InspectionSequenceRangeFilter {
  readonly fromSequence?: number;
  readonly toSequence?: number;
}

/** Experimental: the anomaly and pending-operation types may change before they are stable. */
export type AnomalySeverity = "info" | "warning" | "critical";

/** Experimental. */
export type AnomalyRuleId =
  | "evaluation-storm"
  | "flush-storm"
  | "signal-storm"
  | "propagation-cascade"
  | "snapshot-churn"
  | "wasted-evaluation-streak"
  | "unstable-reference-churn"
  | "slow-evaluation"
  | "slow-flush-or-effect"
  | "instance-growth"
  | "connection-growth"
  | "stalled-future"
  | "stalled-resource"
  | "stalled-transaction"
  | "stalled-external"
  | "late-future-rejection"
  | "disposed-operation-access";

/**
 * Experimental. Thresholds of the anomaly rules. The defaults are initial values that have not
 * been calibrated against measured workloads; adjust them for your application.
 */
export interface AnomalyThresholdConfig {
  /** Sliding window of the storm rules. Default 1000 ms. */
  readonly stormWindowMs?: number;
  /** Occurrences of the same rule and target closer than this merge into one incident. Default 2000 ms. */
  readonly cooldownMergeMs?: number;
  /** Evaluations of one Model inside the window. Default 25; critical at `evaluationStormCriticalCount` (default 60). */
  readonly evaluationStormCount?: number;
  readonly evaluationStormCriticalCount?: number;
  /** Flushes inside the window. Default 45; critical at twice the count (90). */
  readonly flushStormCount?: number;
  /** Invocations of one Signal of one Model inside the window. Default 25. */
  readonly signalStormCount?: number;
  /** Forward causal depth from one root operation. Default 12. */
  readonly propagationDepth?: number;
  /** Distinct Models reached from one root operation. Default 20. */
  readonly propagationModelCount?: number;
  /** Publications of one snapshot path inside the window. Default 25. */
  readonly snapshotChurnCount?: number;
  /** Consecutive commits without an output change. Default 8 (info); warning at four times the count (32). */
  readonly wastedStreakCount?: number;
  /** Consecutive commits whose output is a new reference with equal content. Default 3. */
  readonly unstableReferenceCount?: number;
  /** Default 16 ms; critical at `slowEvaluationCriticalMs` (default 50 ms). */
  readonly slowEvaluationMs?: number;
  readonly slowEvaluationCriticalMs?: number;
  /** One flush or one Effect setup/cleanup. Default 16 ms. */
  readonly slowFlushMs?: number;
  /** Net created instances of one Model name inside the buffer that are still alive. Default 60. */
  readonly instanceGrowthNetCount?: number;
  /** Active connections with the same source name, Signal, destination name and Slot. Default 60. */
  readonly connectionGrowthCount?: number;
  readonly stalledFutureMs?: number;
  readonly stalledResourceMs?: number;
  readonly stalledTransactionMs?: number;
  readonly stalledExternalMs?: number;
}

/**
 * `exact`: every event the rule needs was observed. `lower-bound`: some events were evicted,
 * filtered or dropped while paused, or the live state could not be read, so counts and times may be larger.
 */
export type InspectionCompleteness = "exact" | "lower-bound";

/** Experimental. One deduplicated anomaly. */
export interface AnomalyIncident {
  /** `${ruleId}:${targetKey}:${firstSequence}`; kept while the incident continues even after its first events are evicted. */
  readonly incidentId: string;
  readonly ruleId: AnomalyRuleId;
  readonly severity: AnomalySeverity;
  readonly targetKey: string;
  readonly modelId?: ModelId;
  readonly modelName?: string;
  readonly hookIndex?: number;
  readonly title: string;
  readonly summary: string;
  readonly suggestion: string;
  readonly occurrenceCount: number;
  readonly peakValue: number;
  readonly thresholdValue: number;
  readonly unit: "count/window" | "ms" | "count" | "depth" | "models";
  readonly firstTimestamp: number;
  readonly lastTimestamp: number;
  readonly firstSequence: number;
  readonly lastSequence: number;
  /** Up to five operation ids to pass to `traceBackward` / `traceForward`. */
  readonly sampleOperationIds: readonly OperationId[];
  /** Whether the latest occurrence lies within the storm window (or the cooldown) before the reference time. */
  readonly activeNow: boolean;
  readonly completeness: InspectionCompleteness;
}

/** Experimental. */
export interface AnomalyQueryOptions extends InspectionSequenceRangeFilter {
  readonly ruleIds?: readonly AnomalyRuleId[];
  readonly minSeverity?: AnomalySeverity;
  readonly modelId?: ModelId;
  readonly thresholds?: AnomalyThresholdConfig;
  /** Overrides the reference time (same clock as event timestamps). */
  readonly referenceTimestamp?: number;
  /** Most recent incidents to return. Default 100, at most 1000. */
  readonly limit?: number;
}

/** Experimental. */
export interface AnomaliesReport {
  /** Same clock as event timestamps (`performance.now()` where available), not wall-clock time. */
  readonly generatedAt: number;
  readonly referenceTimestamp: number;
  readonly live: boolean;
  readonly paused: boolean;
  readonly windowed: true;
  readonly truncated: boolean;
  readonly droppedEventCount: number;
  readonly totalIncidents: number;
  readonly countsBySeverity: Readonly<Record<AnomalySeverity, number>>;
  readonly incidents: readonly AnomalyIncident[];
}

interface PendingOperationBase {
  readonly modelId?: ModelId;
  readonly modelName?: string;
  readonly hookIndex?: number;
  /** Timestamp of the start event, when it is still in the buffer. */
  readonly startedAt?: number;
  readonly startedSequence?: number;
  readonly elapsedMs?: number;
  readonly thresholdMs: number;
  readonly stalled: boolean;
  readonly startedByOperationId?: OperationId;
  readonly completeness: InspectionCompleteness;
}

/** Experimental. */
export interface PendingFutureOperation extends PendingOperationBase {
  readonly kind: "future";
  readonly runKey?: FutureRunKey;
  readonly concurrency?: FutureConcurrency;
  readonly phase?: "queued" | "pending" | "running" | "terminal";
  /** Runs waiting behind the active one (`serial`), from the live Hook. */
  readonly queuedRunCount?: number;
}

/** Experimental. */
export interface PendingResourceOperation extends PendingOperationBase {
  readonly kind: "resource";
  readonly operationKind: "open" | "close";
  readonly queuedOperationKind?: "open" | "close";
  readonly activeActionCount?: number;
  /** The close waits for running actions to finish. */
  readonly closeWaitingForActions?: boolean;
}

/** Experimental. */
export interface PendingTransactionOperation extends PendingOperationBase {
  readonly kind: "transaction";
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly nested: boolean;
  readonly lockedStates: readonly LockedStateDescriptor[];
  /** State updates deferred by this transaction's locks. */
  readonly deferredUpdateCount: number;
}

/** Experimental. */
export interface PendingExternalOperation extends PendingOperationBase {
  readonly kind: "external";
  readonly source: string;
  readonly externalId: string;
  readonly label: string;
  readonly status: "started" | "progress";
}

/** Experimental. */
export type PendingOperation =
  | PendingFutureOperation
  | PendingResourceOperation
  | PendingTransactionOperation
  | PendingExternalOperation;

/** Experimental. A rejection that arrived after its run was cancelled. */
export interface LateFutureRejection {
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly runKey: FutureRunKey;
  readonly timestamp: number;
  readonly sequence: number;
  readonly operationId: OperationId;
  readonly error?: unknown;
}

/** Experimental. */
export interface PendingOperationsQueryOptions {
  /** Only operations past their threshold. Default `false`. */
  readonly onlyStalled?: boolean;
  /** Overrides every stalled threshold. */
  readonly stalledThresholdMs?: number;
  readonly thresholds?: Pick<
    AnomalyThresholdConfig,
    "stalledFutureMs" | "stalledResourceMs" | "stalledTransactionMs" | "stalledExternalMs"
  >;
  readonly modelId?: ModelId;
  readonly referenceTimestamp?: number;
}

/** Experimental. What kind of failure a `FailureContext` describes. */
export type FailureKind =
  | "evaluation-error"
  | "signal-thrown"
  | "slot-thrown"
  | "listener-thrown"
  | "effect-error"
  | "transaction-rolledback"
  | "future-rejected"
  | "future-late-rejection"
  | "resource-failed"
  | "model-terminal-error"
  | "external-failed";

/** Experimental. */
export interface FailureRecord {
  readonly kind: FailureKind;
  readonly eventType: InspectionEvent["type"];
  readonly sequence: number;
  readonly timestamp: number;
  readonly operationId: OperationId;
  readonly modelId?: ModelId;
  readonly modelName?: string;
  readonly hookIndex?: number;
  /** Signal, Slot, resource transition or external label. */
  readonly label?: string;
  readonly error?: unknown;
  /** `error.message` (or its string form) when it could be read from the captured value. */
  readonly message?: string;
}

/** Experimental. One evaluation before the failure and what changed from the evaluation before it. */
export interface FailureEvaluationEntry {
  readonly record: EvaluationRecord;
  readonly inputDiff?: InspectionDiffResult;
  readonly outputDiff?: InspectionDiffResult;
}

/** Experimental. A compact node of the causal chain. */
export interface FailureCausalStep {
  readonly operationId: OperationId;
  readonly primaryType: InspectionEvent["type"];
  readonly label: string;
  readonly modelId?: ModelId;
  readonly timestamp: number;
}

/** Experimental. A compact event around the failure. */
export interface FailureActivityEntry {
  readonly sequence: number;
  readonly timestamp: number;
  readonly type: InspectionEvent["type"];
  readonly operationId: OperationId;
  readonly modelId?: ModelId;
  readonly label: string;
}

/** Experimental. Everything known about one failure, for a person or an AI agent. */
export interface FailureContext {
  readonly failure: FailureRecord;
  readonly model?: {
    readonly status: "live" | "disposed" | "unknown";
    readonly summary?: RecordedModelSummary;
    /** Hook state now (live) or at export (offline); absent for disposed Models. */
    readonly inspection?: ModelInspection;
  };
  /** Up to three evaluations of the Model at or before the failure, oldest first. */
  readonly recentEvaluations: readonly FailureEvaluationEntry[];
  /** Backward causal chain from the root to the failure, oldest first. */
  readonly causalChain: {
    readonly steps: readonly FailureCausalStep[];
    readonly truncatedStepCount: number;
    readonly unobservedBoundaries: readonly UnobservedCausalBoundary[];
  };
  /** Up to 15 events before and 5 after the failure. */
  readonly surroundingActivity: readonly FailureActivityEntry[];
  readonly relatedAnomalies: readonly AnomalyIncident[];
  /**
   * `lower-bound` when evaluations or causes before the failure may have been evicted, filtered
   * or dropped while paused.
   */
  readonly completeness: InspectionCompleteness;
  /** Markdown summary to paste into a prompt or an issue. */
  readonly markdownBrief: string;
}

/** Experimental. */
export interface FailureContextQueryOptions {
  /** A failure event's operation id. */
  readonly operationId?: OperationId;
  /** The latest failures of this Model. */
  readonly modelId?: ModelId;
  /** Failures to return, latest first. Default 1, at most 20. */
  readonly limit?: number;
}

/** Experimental. */
export interface FailureContextReport {
  readonly generatedAt: number;
  readonly live: boolean;
  /** Failures in the buffer that match the query. */
  readonly totalFailures: number;
  readonly contexts: readonly FailureContext[];
}

/** Experimental. Nearest-rank percentiles; all values are absent when there was no sample. */
export interface DurationDistribution {
  readonly count: number;
  readonly totalMs: number;
  readonly p50Ms?: number;
  readonly p95Ms?: number;
  readonly maxMs?: number;
}

/** Experimental. */
export interface PerformanceModelEntry {
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly evaluations: number;
  readonly commits: number;
  readonly wastedCommits: number;
  readonly retries: number;
  readonly errors: number;
  readonly evaluationMs: DurationDistribution;
  /** `wastedCommits / commits`; absent without commits. */
  readonly wastedRatio?: number;
  /** `retries / evaluations`; absent without evaluations. */
  readonly retryRatio?: number;
}

/** Experimental. */
export interface PerformanceSignalEntry {
  readonly modelId: ModelId;
  readonly signal: string;
  readonly invocations: number;
  readonly thrown: number;
  /** Whole Signal calls, Slots and Listeners included. */
  readonly signalMs: DurationDistribution;
  /** Average number of Slot and Listener deliveries per invocation. */
  readonly averageFanOut: number;
}

/** Experimental. */
export interface PerformanceSlotEntry {
  readonly modelId: ModelId;
  readonly slot: string;
  readonly deliveries: number;
  readonly thrown: number;
  readonly slotMs: DurationDistribution;
}

/** Experimental. */
export interface PerformanceEffectEntry {
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly phase: "setup" | "cleanup";
  readonly errors: number;
  readonly effectMs: DurationDistribution;
}

/** Experimental. */
export interface PerformanceAsyncEntry {
  readonly kind: "future" | "resource";
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly started: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  /** `cancelled / started`; absent when nothing started. */
  readonly cancelRate?: number;
  /** From start (Future `started`, Resource `open-requested`/`close-requested`) to the end of that run. */
  readonly waitMs: DurationDistribution;
}

/** Experimental. */
export interface PerformanceMemoEntry {
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly hookIndex: number;
  readonly recomputeCount: number;
  /** Committed evaluations of the Model (the denominator). */
  readonly commitCount: number;
  /** `1 - recomputeCount / commitCount`, clamped to 0..1; absent without commits. */
  readonly hitRate?: number;
}

/** Experimental. */
export interface PerformanceMachineEntry {
  readonly modelId: ModelId;
  readonly hookIndex: number;
  readonly machineName?: string;
  readonly commands: number;
  readonly published: number;
}

/** Experimental. */
export interface PerformanceProfileOptions extends InspectionSequenceRangeFilter {
  /** Entries per table, by total time. Default 20, at most 200. */
  readonly limit?: number;
}

/** Experimental. Time spent per phase, aggregated from the recorded events and the live Hooks. */
export interface PerformanceProfile {
  readonly generatedAt: number;
  readonly live: boolean;
  readonly windowed: true;
  readonly truncated: boolean;
  readonly droppedEventCount: number;
  readonly flush: {
    readonly flushMs: DurationDistribution;
    /** From `model-scheduled` to the next `flush-started`. */
    readonly scheduleLatencyMs: DurationDistribution;
    /** Average `scheduledCount` of a flush. */
    readonly averageScheduledModels: number;
    /** Share of flush time spent in Model evaluation (0..1); absent without flush time. */
    readonly evaluationShare?: number;
  };
  readonly models: readonly PerformanceModelEntry[];
  readonly signals: readonly PerformanceSignalEntry[];
  readonly slots: readonly PerformanceSlotEntry[];
  readonly effects: readonly PerformanceEffectEntry[];
  readonly transactions: {
    readonly committed: number;
    readonly rolledBack: number;
    readonly rollbackRate?: number;
    /** Lock time: `durationMs` of commits, start-to-rollback time of rollbacks whose start is in the buffer. */
    readonly lockMs: DurationDistribution;
    readonly averageParticipants?: number;
    readonly deferredUpdates: number;
  };
  readonly async: readonly PerformanceAsyncEntry[];
  /** Memo Hooks of live (or exported) Models, lowest hit rate first. */
  readonly memo: readonly PerformanceMemoEntry[];
  readonly machines: readonly PerformanceMachineEntry[];
}

/** Experimental. */
export interface PendingOperationsReport {
  readonly generatedAt: number;
  readonly referenceTimestamp: number;
  readonly live: boolean;
  readonly truncated: boolean;
  readonly operations: readonly PendingOperation[];
  readonly lateRejections: readonly LateFutureRejection[];
}

/** Experimental. One high-latency sample retained for causal jumping from long-term stats. */
export interface LongTermSpikeSample {
  readonly durationMs: number;
  readonly wallTimeMs: number;
  readonly runtimeTimestamp: number;
  readonly runtimeId: string;
  readonly sequence: number;
  readonly operationId: OperationId;
  readonly modelId?: ModelId;
  readonly label: string;
}

/**
 * Experimental. Streaming O(1)-memory duration summary with exact moments, dedicated 0ms / <=0.1ms
 * sub-resolution counts, 32 logarithmic histogram bins, and top causal spike samples.
 */
export interface LongTermDurationStats {
  readonly count: number;
  readonly totalMs: number;
  readonly sumSqMs: number;
  readonly minMs?: number;
  readonly maxMs?: number;
  readonly meanMs?: number;
  readonly stdDevMs?: number;
  readonly p50Ms?: number;
  readonly p90Ms?: number;
  readonly p95Ms?: number;
  /** Samples in `<= 0.1ms` (where browser timer resolution clusters short durations). */
  readonly subResolutionCount: number;
  /** Samples in `<= 1.0ms`. */
  readonly subMillisecondCount: number;
  readonly bins: readonly number[];
  readonly spikes: readonly LongTermSpikeSample[];
}

/** Experimental. Runtime scheduler / transaction phase series in long-term stats. */
export interface LongTermPhaseSeries {
  readonly key: string;
  readonly phase: "flush" | "schedule-latency" | "transaction-lock";
  readonly durationMs: LongTermDurationStats;
  readonly extraCount?: number;
  readonly averageScheduledModels?: number;
  readonly committed?: number;
  readonly rolledBack?: number;
}

/** Experimental. Cross-session Model evaluation series keyed by hierarchical Model lineage. */
export interface LongTermModelSeries {
  readonly key: string;
  readonly modelName: string;
  readonly lastModelId?: ModelId;
  readonly evaluations: number;
  readonly commits: number;
  readonly wastedCommits: number;
  readonly retries: number;
  readonly errors: number;
  readonly evaluationMs: LongTermDurationStats;
}

/** Experimental. Cross-session Signal series keyed by `Parent > Child :: Signal:name`. */
export interface LongTermSignalSeries {
  readonly key: string;
  readonly modelPath: string;
  readonly signal: string;
  readonly lastModelId?: ModelId;
  readonly invocations: number;
  readonly thrown: number;
  /** Slot and Listener deliveries. */
  readonly deliveries: number;
  readonly averageFanOut: number;
  readonly signalMs: LongTermDurationStats;
}

/** Experimental. Cross-session Slot series keyed by `Parent > Child :: Slot:name`. */
export interface LongTermSlotSeries {
  readonly key: string;
  readonly modelPath: string;
  readonly slot: string;
  readonly lastModelId?: ModelId;
  readonly deliveries: number;
  readonly thrown: number;
  readonly slotMs: LongTermDurationStats;
}

/** Experimental. Cross-session Effect series keyed by `Parent > Child :: useEffect[index]:phase`. */
export interface LongTermEffectSeries {
  readonly key: string;
  readonly modelPath: string;
  readonly hookIndex: number;
  readonly phase: "setup" | "cleanup";
  readonly lastModelId?: ModelId;
  readonly errors: number;
  readonly effectMs: LongTermDurationStats;
}

/** Experimental. Cross-session IO / async wait series across Future, Resource, and external operations. */
export interface LongTermAsyncSeries {
  readonly key: string;
  readonly kind: "future" | "resource" | "external";
  readonly targetLabel: string;
  readonly modelPath?: string;
  readonly hookIndex?: number;
  readonly lastModelId?: ModelId;
  readonly started: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly waitMs: LongTermDurationStats;
}

/** Experimental. Periodic snapshot of managed Behavon entities for long-term leak trend detection. */
export interface LongTermResourceTrendPoint {
  readonly wallTimeMs: number;
  readonly liveModels: number;
  readonly activeConnections: number;
  readonly snapshotSubscribers: number;
  readonly pendingFutures: number;
  readonly openResources: number;
  readonly openTransactions: number;
}

/** Experimental. Baseline, current, peak, and net delta across managed Behavon entities. */
export interface LongTermResourceTrendSummary {
  readonly sampleCount: number;
  readonly firstWallTimeMs: number;
  readonly lastWallTimeMs: number;
  readonly baseline: LongTermResourceTrendPoint;
  readonly current: LongTermResourceTrendPoint;
  readonly peak: LongTermResourceTrendPoint;
  readonly netDelta: Omit<LongTermResourceTrendPoint, "wallTimeMs">;
}

/** Experimental. Options when starting long-term stats accumulation. */
export interface LongTermStatsStartOptions {
  /**
   * When `true` (default), omits deep user-value serialization on timeline events while long-term
   * recording is active so Inspector value cloning does not inflate measured durations.
   */
  readonly lightweightCapture?: boolean;
  /** When `true`, clears previously accumulated in-memory stats before starting. */
  readonly reset?: boolean;
}

/** Experimental. Current status of the collector's long-term stats accumulator. */
export interface LongTermStatsStatus {
  readonly active: boolean;
  readonly runId: string;
  readonly lightweightCapture: boolean;
  readonly valueCaptureIncludedInOverhead: boolean;
  readonly startedAtWallMs?: number;
  readonly updatedAtWallMs?: number;
  readonly stoppedAtWallMs?: number;
  readonly totalEventCount: number;
  readonly excludedPausedCount: number;
  readonly excludedFilteredCount: number;
  readonly seriesOverflow: boolean;
}

/** Experimental. */
export interface LongTermQueryOptions {
  /** Maximum series per category, sorted by total duration descending. Default 50, at most 515 (512 keys and the overflow buckets: one per category, one per kind in `io`). */
  readonly limit?: number;
}

/** Experimental. Host disk persistence metadata attached when merged with file storage. */
export interface LongTermPersistedMeta {
  readonly storageKey: string;
  readonly filePath: string;
  readonly archivedRunCount: number;
  readonly lastPersistedWallMs?: number;
  readonly corruptLineCount: number;
}

/** Experimental. Long-term streaming execution distributions, IO waits, and managed-entity leak trends. */
export interface LongTermStatsReport {
  readonly generatedAt: number;
  readonly generatedAtWallMs: number;
  readonly live: boolean;
  readonly runtimeId: string;
  readonly mergedRunCount: number;
  readonly status: LongTermStatsStatus;
  readonly histogramBoundsMs: readonly number[];
  readonly phases: readonly LongTermPhaseSeries[];
  readonly models: readonly LongTermModelSeries[];
  readonly signals: readonly LongTermSignalSeries[];
  readonly slots: readonly LongTermSlotSeries[];
  readonly effects: readonly LongTermEffectSeries[];
  readonly io: readonly LongTermAsyncSeries[];
  readonly resourceTrend: readonly LongTermResourceTrendPoint[];
  readonly resourceTrendSummary?: LongTermResourceTrendSummary;
  readonly persisted?: LongTermPersistedMeta;
}

export interface InspectionCollectorConfig {
  readonly maxEvents: number;
  readonly maxDepth: number;
  readonly captureValues: boolean;
  /** Experimental. Whether this collector asks the runtime for `disposed-access` events. */
  readonly trackDisposedAccess: boolean;
}

export interface InspectionCollectorConfigUpdate {
  readonly maxEvents?: number;
  readonly maxDepth?: number;
  /** Experimental. Turns `disposed-access` events on or off for this collector. */
  readonly trackDisposedAccess?: boolean;
}

export interface SlotDeliveryRecord {
  readonly kind: "slot";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly slot: string;
  readonly delivery: "connected" | "direct";
  readonly connectionId?: ConnectionId;
  readonly args: readonly unknown[];
  readonly status: "completed" | "thrown" | "in-progress";
  readonly durationMs?: number;
  readonly error?: unknown;
  readonly nestedSignals: readonly SignalInvocationRecord[];
}

/** A delivery to a `useListen` callback. `modelId` is the listening Model. */
export interface ListenerDeliveryRecord {
  readonly kind: "listener";
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly callbackName: string;
  readonly connectionId: ConnectionId;
  readonly args: readonly unknown[];
  readonly status: "completed" | "thrown" | "in-progress";
  readonly durationMs?: number;
  readonly error?: unknown;
  readonly nestedSignals: readonly SignalInvocationRecord[];
}

export interface SignalInvocationRecord {
  readonly operationId: OperationId;
  readonly parentOperationId?: OperationId;
  readonly modelId: ModelId;
  readonly signal: string;
  readonly timestamp: number;
  readonly args: readonly unknown[];
  readonly status: "completed" | "thrown" | "in-progress";
  readonly durationMs?: number;
  readonly error?: unknown;
  readonly deliveries: readonly (SlotDeliveryRecord | ListenerDeliveryRecord)[];
  readonly nestedSignals: readonly SignalInvocationRecord[];
}

export interface TransactionRecord {
  readonly operationId: OperationId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly ownerModelId: ModelId;
  readonly nested: boolean;
  readonly timestamp: number;
  readonly status: "started" | "committed" | "rolledback";
  readonly lockedStates: readonly LockedStateDescriptor[];
  readonly stagedChanges: readonly TransactionStateChange[];
  readonly committedChanges: readonly TransactionStateChange[];
  readonly participantModelIds: readonly ModelId[];
  readonly rollbackReason?: "explicit" | "exception" | "owner-disposed";
  readonly durationMs?: number;
  readonly error?: unknown;
}

export const INSPECTION_SESSION_SCHEMA_VERSION = 2;

/** Snapshot of the latest recording interval. Gaps have no reliable event count. */
export interface InspectionRecordingStatus {
  readonly revision: number;
  readonly interval: number;
  readonly state: "off" | "recording" | "paused" | "stopped";
  readonly includeValues: boolean;
  readonly changedAt: number;
  readonly source: "app" | "ui" | "mcp" | "disconnect";
  readonly startedAt?: number;
  readonly stoppedAt?: number;
  readonly clearedAt?: number;
}

export interface InspectionBuildInfo {
  readonly mode: "default" | "dev" | "prod" | "qa";
  readonly version: string;
  readonly appVersion?: string;
  readonly appCommit?: string;
}

/** A subscription interval with retained events. Times are runtime timestamps, not wall-clock times. */
export type InspectionRecordingInterval = readonly [
  interval: number, firstSequence: number, lastSequence: number, startedAt: number, stoppedAt: number | null,
];

export interface ExportedInspectionSession {
  readonly recordingIntervals?: readonly InspectionRecordingInterval[];
  readonly build?: InspectionBuildInfo;
  /** Missing on older files. Never infer continuous coverage from an empty buffer. */
  readonly recording?: InspectionRecordingStatus;
  /**
   * Whether the collector changed recorded values with `mask` or a `captureValues` function.
   * Missing on older files, where it is unknown.
   */
  readonly valuesTransformed?: boolean;
  readonly schemaVersion?: number;
  readonly runtimeId: string;
  readonly exportedAt: number;
  readonly models: readonly RecordedModelSummary[];
  readonly relations: readonly ModelRelation[];
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly modelInspections?: Readonly<Record<string, ModelInspection>>;
  /** Optional resolved Hook variable names per Model ID, without local file paths or stacks. */
  readonly hookNames?: Readonly<Record<string, readonly (string | null)[]>>;
  /** Experimental. Present when long-term statistics were accumulated before export. */
  readonly longTermStats?: LongTermStatsReport;
}

export interface InspectionValueCaptureContext {
  readonly maxDepth: number;
  readonly serialize: (value: unknown, options?: InspectionSerializeOptions) => unknown;
}

export interface InspectionCollectorOptions {
  /** Optional public application identifiers included in reports. */
  readonly appVersion?: string;
  readonly appCommit?: string;
  readonly inspector?: RuntimeInspector;
  readonly autoConnect?: boolean;
  readonly maxEvents?: number;
  readonly maxDisposedModels?: number;
  readonly filter?: (event: InspectionEvent) => boolean;
  /**
   * Experimental. Asks the runtime to report calls to setters and dispatches of disposed Models
   * as `disposed-access` events while this collector is connected. Default `false`.
   */
  readonly trackDisposedAccess?: boolean;
  /**
   * Controls how user values are captured in recorded events, `inspectModel`, and `exportSession()`:
   * - omitted or `true`: serialize with default limits
   * - `InspectionSerializeOptions`: serialize with custom limits and optional `mask`
   * - `(value, context) => unknown`: transform each value (pass `(value) => value` to keep raw references in-process, or delegate with `context.serialize(value)`)
   * - `false`: omit user values, replacing them with `{ __behavonInspect__: "Omitted" }`
   */
  readonly captureValues?:
    | boolean
    | InspectionSerializeOptions
    | ((value: unknown, context: InspectionValueCaptureContext) => unknown);
}

export interface InspectionCollector {
  getViewDefaults?(): GetViewDefaultsQueryResult;
  getRecordingIntervals?(): readonly InspectionRecordingInterval[] | undefined;
  readonly build?: InspectionBuildInfo;
  readonly recording?: InspectionRecordingStatus;
  readonly connected: boolean;
  readonly paused: boolean;
  connect(): void;
  disconnect(): void;
  pause(): void;
  resume(): void;
  clear(): void;
  getModels(options?: { readonly includeDisposed?: boolean }): readonly RecordedModelSummary[];
  getModel(id: ModelId): ModelInspection | undefined;
  getHookSites?(id: ModelId): ModelHookSites | undefined;
  getRecordedModel(id: ModelId): RecordedModelSummary | undefined;
  getRelationshipGraph(modelId?: ModelId): RelationshipGraph;
  getEvents<Matched extends InspectionEvent>(
    filter: (event: InspectionEvent) => event is Matched,
  ): readonly Matched[];
  getEvents(filter?: (event: InspectionEvent) => boolean): readonly InspectionEvent[];
  getDrops(): readonly DroppedEventRange[];
  getCausalityNode(operationId: OperationId): CausalityNode | undefined;
  traceBackward(operationId: OperationId): CausalityGraph;
  traceForward(operationId: OperationId): CausalityGraph;
  getEvaluationHistory(
    modelIdOrFilter?: ModelId | ({ readonly modelId?: ModelId } & InspectionSequenceRangeFilter),
  ): readonly EvaluationRecord[];
  getSignalHistory(
    filter?: { readonly modelId?: ModelId; readonly signal?: string } & InspectionSequenceRangeFilter,
  ): readonly SignalInvocationRecord[];
  getTransactionHistory(filter?: InspectionSequenceRangeFilter): readonly TransactionRecord[];
  getDiagnosticsSummary(options?: DiagnosticsSummaryOptions): DiagnosticsSummary;
  /** Experimental. Rule-based anomaly incidents computed from the buffer at query time. */
  getAnomalies(options?: AnomalyQueryOptions): AnomaliesReport;
  /** Experimental. Unfinished Futures, Resources, Transactions and external operations. */
  getPendingOperations(options?: PendingOperationsQueryOptions): PendingOperationsReport;
  /** Experimental. The latest (or a chosen) failure with its state, evaluations, causes and nearby events. */
  getFailureContext(options?: FailureContextQueryOptions): FailureContextReport;
  /** Experimental. Time per phase: flushes, evaluations, Signals and Slots, Effects, transactions, async work, memo. */
  getPerformanceProfile(options?: PerformanceProfileOptions): PerformanceProfile;
  /** Experimental. Starts streaming long-term distribution & trend accumulation (unaffected by `clear()`). */
  startLongTermStats(options?: LongTermStatsStartOptions): LongTermStatsStatus;
  /** Experimental. Stops streaming long-term accumulation while keeping accumulated distributions. */
  stopLongTermStats(): LongTermStatsStatus;
  /** Experimental. Clears accumulated long-term distributions (and restarts immediately if currently active). */
  resetLongTermStats(): LongTermStatsStatus;
  /** Experimental. Returns O(1) current long-term stats status without building sorted series tables. */
  getLongTermStatsStatus(): LongTermStatsStatus;
  /** Experimental. Returns accumulated long-term distributions, IO waits, spikes, and managed-entity trends. */
  getLongTermStats(options?: LongTermQueryOptions): LongTermStatsReport;
  getConfig(): InspectionCollectorConfig;
  setConfig(update: InspectionCollectorConfigUpdate): InspectionCollectorConfig;
  exportSession(): ExportedInspectionSession;
}

export const runtimeInspector: RuntimeInspector = runtimeInspectorInternal;

export function getCurrentCauseToken(): CauseToken | undefined {
  return getCurrentCauseTokenInternal();
}

export function getCauseTokenForSignal(signal: object | undefined): CauseToken | undefined {
  return getCauseTokenForSignalInternal(signal);
}

export function withCauseToken<Value>(
  token: CauseToken | undefined,
  callback: () => Value,
): Value {
  return withCauseTokenInternal(token, callback);
}

/** Runs the callback synchronously with a reason, preserving its result or exception.
 * Restores the previous reason on exit; does not carry the reason across await.
 * The callback still runs when inspection is disabled.
 */
export function withInspectionReason<Value>(reason: string, callback: () => Value): Value {
  return withInspectionReasonInternal(reason, callback);
}

export function withExternalCause<Value>(descriptor: ExternalCauseDescriptor, callback: () => Value): Value {
  return withExternalCauseInternal(descriptor, callback);
}

export function recordExternalEvent(input: ExternalEventInput): CauseToken | undefined {
  return recordExternalEventInternal(input);
}

/** Opaque, non-sensitive IDs. They remain visible when event values are disabled. */
export interface QaStep {
  readonly scenarioId: string;
  readonly inputVersion: string;
  readonly runId: string;
  readonly stepId: string;
  readonly attempt: number;
}

export type QaPhase = "begin" | "passed" | "failed" | "cancelled" | "timeout" | "unavailable";

/** Emits an informational timeline marker only. A token is not proof of retention. */
export function recordQaMarker(step: QaStep, phase: QaPhase): CauseToken | undefined {
  if (!runtimeInspectorInternal.enabled) return undefined;
  const { scenarioId, inputVersion, runId, stepId, attempt } = step;
  if (![scenarioId, inputVersion, runId, stepId].every((id) => typeof id === "string" && id.trim()) ||
      !Number.isSafeInteger(attempt) || attempt < 1 ||
      !["begin", "passed", "failed", "cancelled", "timeout", "unavailable"].includes(phase)) {
    throw new TypeError("Invalid QA marker");
  }
  // Do not set external operation status. A long test is not a stalled app request.
  return recordExternalEventInternal({
    source: "behavon.qa",
    externalId: JSON.stringify([scenarioId, inputVersion, runId, stepId, attempt]),
    eventKind: phase,
    label: "QA step",
  });
}

// Package consumers may compile without DOM or Node globals.
type QaAbortSignal = typeof globalThis extends { AbortSignal: { prototype: infer S } } ? S : {
  readonly aborted: boolean;
  addEventListener(type: "abort", listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: "abort", listener: () => void): void;
};

export interface QaCheckpoint extends QaStep {
  readonly timeoutMs: number;
  readonly signal?: QaAbortSignal;
}

/** Observe the application's own completion condition. No polling or automatic recording. */
export async function runQaCheckpoint(
  checkpoint: QaCheckpoint,
  observe: (signal: QaAbortSignal, cause: CauseToken | undefined) =>
    boolean | undefined | Promise<boolean | undefined>,
): Promise<Exclude<QaPhase, "begin">> {
  if (!runtimeInspectorInternal.enabled) return "unavailable";
  const { timeoutMs, signal } = checkpoint;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) {
    throw new RangeError("Invalid checkpoint timeout");
  }
  if (signal?.aborted) return "cancelled";
  const step = { ...checkpoint };
  const cause = recordQaMarker(step, "begin");
  const controller = new AbortController();
  let interrupt!: (phase: "timeout" | "cancelled") => void;
  const interrupted = new Promise<"timeout" | "cancelled">((resolve) => { interrupt = resolve; });
  const cancel = () => { interrupt("cancelled"); controller.abort(); };
  const timer = setTimeout(() => { interrupt("timeout"); controller.abort(); }, timeoutMs);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const result = await Promise.race([interrupted, Promise.resolve().then(() => {
      if (signal?.aborted) return "cancelled" as const;
      return withCauseToken(cause, () => observe(controller.signal, cause));
    })]);
    const phase = result === "timeout" || result === "cancelled" ? result :
      result === true ? "passed" : result === false ? "failed" : "unavailable";
    if (cause) recordQaMarker(step, phase);
    return phase;
  } catch (error) {
    if (cause) recordQaMarker(step, "failed");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export interface SerializedInspectionValueWithIds {
  readonly value: unknown;
  readonly objectIds: Readonly<Record<string, ObjectIdentityId>>;
}

export function serializeInspectionValue(
  value: unknown,
  options?: InspectionSerializeOptions,
): unknown {
  return serializeInspectionValueInternal(value, options);
}

export function serializeInspectionValueWithIds(
  value: unknown,
  options?: InspectionSerializeOptions,
): SerializedInspectionValueWithIds {
  const objectIds: Record<string, ObjectIdentityId> = {};
  const serialized = serializeInspectionValueWithIdsInternal(value, options, objectIds, "");
  return Object.freeze({
    value: serialized,
    objectIds: Object.freeze(objectIds),
  });
}

export function diffInspectionValues(
  before: unknown,
  after: unknown,
  options?: InspectionDiffOptions,
): InspectionDiffResult {
  return diffInspectionValuesInternal(before, after, options);
}

export function lookupInspectionPath(
  root: unknown,
  path: string,
): InspectionPathLookupResult {
  return lookupInspectionPathInternal(root, path);
}

export function createInspectionCollector(
  options?: InspectionCollectorOptions,
): InspectionCollector {
  return createInspectionCollectorInternal(options);
}

export function createOfflineInspectionCollector(
  session: ExportedInspectionSession,
): InspectionCollector {
  return createOfflineInspectionCollectorInternal(session);
}

export type InspectionBridgeProtocolVersion = "behavon-devtools-bridge/v2";

export interface LiveObjectPropertyEntry {
  readonly key: string;
  readonly isSymbol?: boolean;
  readonly enumerable: boolean;
  readonly isGetter?: boolean;
  readonly hasSetter?: boolean;
  readonly value?: unknown;
  readonly valueObjectId?: ObjectIdentityId;
}

export interface LiveObjectGetterEvaluation {
  readonly key: string;
  readonly ok: boolean;
  readonly value?: unknown;
  readonly valueObjectId?: ObjectIdentityId;
  readonly error?: unknown;
}

export interface LiveObjectInspectOptions {
  readonly offset?: number;
  readonly limit?: number;
  readonly includeNonEnumerable?: boolean;
  readonly includeSymbols?: boolean;
  readonly includePrototype?: boolean;
  readonly evaluateGetterKey?: string;
}

export type LiveObjectInspectionResult =
  | {
      readonly found: false;
      readonly objectId: ObjectIdentityId;
      readonly reason: "expired" | "offline" | "disabled" | "revoked-proxy" | "unreadable";
    }
  | {
      readonly found: true;
      readonly objectId: ObjectIdentityId;
      readonly evaluatedAt: number;
      readonly kind: string;
      readonly tag: string;
      readonly offset: number;
      readonly limit: number;
      readonly totalCount: number;
      readonly hasMore: boolean;
      readonly entries: readonly LiveObjectPropertyEntry[];
      readonly prototype?: {
        readonly tag: string;
        readonly objectId?: ObjectIdentityId;
      };
      readonly getterEvaluation?: LiveObjectGetterEvaluation;
      readonly objectIds?: Readonly<Record<string, ObjectIdentityId>>;
    };

export interface DispatchSignalResult {
  readonly ok: boolean;
  readonly modelId: ModelId;
  readonly signal: string;
  readonly operationId?: OperationId;
  readonly error?: unknown;
}

export type ValueHistoryScalar = string | number | boolean | null;

export type ValueHistoryOptions = {
  readonly modelId: number;
  readonly path: string;
  readonly where?: {
    readonly op: "<" | "<=" | ">" | ">=" | "==" | "!=";
    readonly value: ValueHistoryScalar;
  };
  readonly fromSequence?: number;
  readonly toSequence?: number;
  readonly limit?: number;
  readonly order?: "oldest" | "newest";
};

export interface ValueHistoryRow {
  readonly sequence: number;
  readonly timestamp: number;
  readonly operationId: OperationId;
  readonly evaluationOperationId: OperationId;
  readonly status: "value" | "missing" | "cut" | "omitted" | "unsupported";
  readonly previous?: ValueHistoryScalar;
  readonly value?: ValueHistoryScalar;
  readonly matches?: boolean;
}

export interface ValueHistoryResult {
  readonly modelId: number;
  readonly modelName: string;
  readonly path: string;
  readonly canonicalPath?: string;
  readonly rows: readonly ValueHistoryRow[];
  readonly matchingRowCount: number;
  readonly truncated: boolean;
  readonly firstMatch?: { readonly sequence: number; readonly operationId: OperationId; readonly value: ValueHistoryScalar };
  readonly undecidedCommitCount: number;
  readonly scanned: { readonly commitCount: number; readonly firstSequence?: number; readonly lastSequence?: number };
  readonly completeness: {
    /** True only if the retained recording covers the Model from its creation to the query (offline: to the export) without gaps. */
    readonly complete: boolean;
    readonly drops: readonly DroppedEventRange[];
    readonly recordingIntervals: readonly InspectionRecordingInterval[];
    readonly valuesCaptured: boolean;
    readonly offline: boolean;
  };
}

export type InspectionBridgeQueryMethod =
  | "ping"
  | "listModels"
  | "inspectModel"
  | "getViewDefaults"
  | "getHookSites"
  | "inspectObject"
  | "getRelationshipGraph"
  | "getEvents"
  | "getEvaluationHistory"
  | "getValueHistory"
  | "getSignalHistory"
  | "getTransactionHistory"
  | "getDiagnosticsSummary"
  | "getAnomalies"
  | "getPendingOperations"
  | "getFailureContext"
  | "getPerformanceProfile"
  | "getLongTermStats"
  | "getCausalityNode"
  | "traceBackward"
  | "traceForward"
  | "control"
  | "dispatchSignal"
  | "exportSession";

export interface InspectionBridgeSessionStatus {
  readonly build?: InspectionBuildInfo;
  /** Correlates the two hosts of one live bridge. Not an authentication token. */
  readonly bridgeId?: string;
  readonly recording?: InspectionRecordingStatus;
  readonly runtimeId: string;
  readonly sessionLabel?: string;
  readonly connected: boolean;
  readonly paused: boolean;
  readonly activeModelCount: number;
  readonly disposedModelCount: number;
  readonly bufferedEventCount: number;
  readonly droppedEventCount: number;
  readonly maxEvents?: number;
  readonly maxDepth?: number;
  readonly captureValues?: boolean;
  /** Experimental. Whether the session records `disposed-access` events. */
  readonly trackDisposedAccess?: boolean;
  /** Experimental. Whether streaming long-term distribution recording is currently active. */
  readonly longTermStatsActive?: boolean;
  /** Experimental. Whether lightweight timing-only capture is active for long-term stats. */
  readonly longTermStatsLightweightCapture?: boolean;
}

export interface InspectionBridgeHelloMessage {
  readonly protocol: InspectionBridgeProtocolVersion;
  readonly kind: "hello";
  readonly runtimeId: string;
  readonly sessionLabel?: string;
  readonly connectedAt: number;
  readonly status: InspectionBridgeSessionStatus;
  readonly capabilities?: readonly string[];
}

export interface InspectionBridgeRequestMessage {
  readonly protocol: InspectionBridgeProtocolVersion;
  readonly kind: "request";
  readonly requestId: number;
  readonly method: InspectionBridgeQueryMethod;
  readonly params?: Readonly<Record<string, unknown>>;
}

export type InspectionBridgeResponseMessage =
  | {
      readonly protocol: InspectionBridgeProtocolVersion;
      readonly kind: "response";
      readonly requestId: number;
      readonly ok: true;
      readonly result: unknown;
    }
  | {
      readonly protocol: InspectionBridgeProtocolVersion;
      readonly kind: "response";
      readonly requestId: number;
      readonly ok: false;
      readonly error: { readonly message: string };
    };

/**
 * Sent by either side when it receives a bridge message tagged with a protocol version other than its own.
 * `protocol` is the sender's version and `received` the version it got, so the receiver can read both
 * whatever version it speaks.
 */
export interface InspectionBridgeProtocolMismatchMessage {
  readonly protocol: string;
  readonly kind: "protocol-mismatch";
  readonly received: string;
}

/** The two protocol versions of a bridge connection whose sides differ. */
export interface InspectionBridgeProtocolMismatch {
  /** The version the other side sent. */
  readonly received: string;
  /** The version this side speaks. */
  readonly expected: string;
}

export type InspectionBridgeMessage =
  | InspectionBridgeHelloMessage
  | InspectionBridgeRequestMessage
  | InspectionBridgeResponseMessage
  | InspectionBridgeProtocolMismatchMessage;

export interface InspectionBridgeSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: { readonly data?: unknown }) => void,
  ): void;
  removeEventListener?(
    type: "open" | "message" | "close" | "error",
    listener: (event: { readonly data?: unknown }) => void,
  ): void;
}

interface ViewDefaults<ModelRef> {
  readonly watch?: readonly { readonly model: ModelRef; readonly path: string }[];
  readonly watchSignal?: { readonly model: ModelRef; readonly signal: string };
}

export type InspectionViewDefaults = ViewDefaults<string>;

export interface GetViewDefaultsQueryResult {
  readonly viewDefaults: InspectionViewDefaults | null;
}

export interface InspectionBridgeClientOptions {
  readonly viewDefaults?: ViewDefaults<string | import("./index.js").Model>;
  /** Bridge address of behavon-devtools-mcp. Default `ws://127.0.0.1:9228`. */
  readonly mcpHostUrl?: string;
  /** Bridge address of behavon-devtools-ui. Default `ws://127.0.0.1:9229`. */
  readonly uiHostUrl?: string;
  readonly collector?: InspectionCollector;
  readonly collectorOptions?: InspectionCollectorOptions;
  /** Owned collectors default to manual recording. "on-connect" restores automatic recording while attached. */
  readonly recordingMode?: "manual" | "on-connect";
  /** Allow paired peers to control this session. Signal dispatch still requires allowDispatch. */
  readonly allowPeerControl?: boolean;
  readonly runtimeId?: string;
  readonly sessionLabel?: string;
  readonly reconnect?: boolean;
  readonly reconnectIntervalMs?: number;
  /** Opt-in: allow DevTools UI / MCP to invoke exported Signals on live Models. Default `false`. */
  readonly allowDispatch?: boolean;
  readonly createSocket?: (url: string) => InspectionBridgeSocket;
}

export interface InspectionBridgeClient {
  readonly mcpHostUrl: string;
  readonly uiHostUrl: string;
  readonly runtimeId: string;
  readonly sessionLabel?: string;
  readonly collector: InspectionCollector;
  /** True while at least one of the two host connections is open. */
  readonly connected: boolean;
  close(): void;
}

export const inspectionBridgeProtocol: InspectionBridgeProtocolVersion = INSPECTION_BRIDGE_PROTOCOL;

/** Upper bounds (ms) of the 31 finite bins in `LongTermDurationStats.bins` (bin 31 is `> 60000ms`). */
export const longTermHistogramBoundsMs: readonly number[] = LONG_TERM_HISTOGRAM_BOUNDS_MS;

/** Associatively merges two `LongTermStatsReport` snapshots across reloads or multi-day persistence runs. */
export function mergeLongTermStatsReports(
  older: LongTermStatsReport,
  newer: LongTermStatsReport,
  options?: LongTermQueryOptions,
): LongTermStatsReport {
  return mergeLongTermStatsReportsInternal(older, newer, options);
}

/** Capability names for the query methods added after the bridge protocol v2 (`anomalies-v1`, `pending-ops-v1`, ...). */
export const inspectionQueryCapabilities: readonly string[] = INSPECTION_QUERY_CAPABILITIES_INTERNAL;

export function executeInspectionQuery(
  collector: InspectionCollector,
  method: "getViewDefaults",
  params?: Readonly<Record<string, unknown>>,
): GetViewDefaultsQueryResult;
export function executeInspectionQuery(
  collector: InspectionCollector,
  method: "getHookSites",
  params: { readonly modelId: ModelId },
): GetHookSitesQueryResult;
export function executeInspectionQuery(
  collector: InspectionCollector,
  method: "getValueHistory",
  params: ValueHistoryOptions,
): ValueHistoryResult;
export function executeInspectionQuery(
  collector: InspectionCollector,
  method: InspectionBridgeQueryMethod,
  params?: Readonly<Record<string, unknown>>,
  context?: {
    readonly runtimeId?: string;
    readonly sessionLabel?: string;
    readonly allowControl?: boolean;
    readonly allowDispatch?: boolean;
  },
): unknown;
export function executeInspectionQuery(
  collector: InspectionCollector,
  method: InspectionBridgeQueryMethod,
  params?: Readonly<Record<string, unknown>>,
  context?: {
    readonly runtimeId?: string;
    readonly sessionLabel?: string;
    readonly allowControl?: boolean;
    readonly allowDispatch?: boolean;
  },
): unknown {
  return executeInspectionQueryInternal(collector, method, params, context);
}

export function connectInspectionBridge(
  options?: InspectionBridgeClientOptions,
): InspectionBridgeClient {
  return connectInspectionBridgeInternal(options);
}

export type {
  PqcServerInitMessage,
  PqcClientFinishMessage,
  PqcServerFinishMessage,
  PqcEncryptedFrameMessage,
  PqcTransportChannel,
  PqcClientHandshake,
  PqcServerHandshake,
};

export const inspectionBridgePqcSuite = BRIDGE_PQC_SUITE;
export const inspectionBridgeMinTokenLength = BRIDGE_MIN_TOKEN_LENGTH;
export const inspectionBridgeHandshakeTimeoutMs = BRIDGE_HANDSHAKE_TIMEOUT_MS;
/** Largest frame (bytes) a bridge or peer socket accepts before its PQC handshake completes. */
export const inspectionBridgePreAuthMaxFrameBytes = BRIDGE_PRE_AUTH_MAX_FRAME_BYTES;
/** Bytes a bridge or peer socket may send in total before its PQC handshake completes. */
export const inspectionBridgePreAuthMaxTotalBytes = BRIDGE_PRE_AUTH_MAX_TOTAL_BYTES;
/** Largest frame (bytes) an authenticated bridge or peer socket accepts. */
export const inspectionBridgeMaxFrameBytes = BRIDGE_MAX_FRAME_BYTES;

/** True when `value` has the form `behavon-devtools-bridge/v<n>`, whatever the version. */
export function isInspectionBridgeProtocolString(value: unknown): value is string {
  return isBridgeProtocolStringInternal(value);
}

export function validateBridgeToken(token: string): void {
  if (!__BEHAVON_INSPECTOR__) return;
  validateBridgeTokenInternal(token);
}

export function prepareBridgeConnectUrl(rawUrl: string): {
  readonly connectUrl: string;
  readonly token: string | undefined;
} {
  if (!__BEHAVON_INSPECTOR__) return { connectUrl: rawUrl, token: undefined };
  return prepareBridgeConnectUrlInternal(rawUrl);
}

export function isSafeBridgeUpgradeUrl(requestUrl: string | undefined): boolean {
  if (!__BEHAVON_INSPECTOR__) return false;
  return isSafeBridgeUpgradeUrlInternal(requestUrl);
}

export function createBridgeHandshakeRateLimiter(
  options?: BridgeHandshakeRateLimiterOptions,
): BridgeHandshakeRateLimiter {
  if (!__BEHAVON_INSPECTOR__) throw new Error("Bridge PQC is disabled in production builds");
  return createBridgeHandshakeRateLimiterInternal(options);
}

export type { BridgeHandshakeRateLimiter, BridgeHandshakeRateLimiterOptions };

export function createBridgePqcServerHandshake(token: string): PqcServerHandshake {
  if (!__BEHAVON_INSPECTOR__) throw new Error("Bridge PQC is disabled in production builds");
  return createBridgePqcServerHandshakeInternal(token);
}

export function createBridgePqcClientHandshake(token: string): PqcClientHandshake {
  if (!__BEHAVON_INSPECTOR__) throw new Error("Bridge PQC is disabled in production builds");
  return createBridgePqcClientHandshakeInternal(token);
}

export type {
  DevToolsPeerConfig,
  DevToolsPeerController,
  DevToolsPeerControllerOptions,
  DevToolsPeerHostCallbacks,
  DevToolsPeerListenerHandle,
  DevToolsPeerMode,
  DevToolsPeerPairingOffer,
  DevToolsPeerPairingResult,
  DevToolsPeerPairingStatus,
  DevToolsPeerRole,
  DevToolsPeerSocketLike,
  DevToolsPeerStatus,
  DevToolsPeerTransportAdapter,
  PeerSessionDescriptor,
  PeerSessionRemoteMeta,
  RemotePeerSessionRecord,
};

/** Reads a pairing URI made by `startPairing` (the dial URL, the `/peer` URL, the secret and expiry). */
export function parsePeerPairingUri(uri: string): ReturnType<typeof parsePeerPairingUriInternal> {
  if (!__BEHAVON_INSPECTOR__) throw new Error("DevTools peer is disabled in production builds");
  return parsePeerPairingUriInternal(uri);
}

/** The six-digit code both peers show after pairing with `peerToken`. */
export function computePeerPairingSas(peerToken: string): string {
  if (!__BEHAVON_INSPECTOR__) throw new Error("DevTools peer is disabled in production builds");
  return computePeerPairingSasInternal(peerToken);
}

export {
  DEVTOOLS_PEER_PROTOCOL_V2,
  getPeerRoleForMode,
  isPeerConnectMode,
  isPeerListenMode,
};

export function preparePeerConnectUrl(rawUrl: string, peerToken: string): string {
  if (!__BEHAVON_INSPECTOR__) throw new Error("DevTools peer is disabled in production builds");
  return preparePeerConnectUrlInternal(rawUrl, peerToken);
}

export function validatePeerConfig(config: DevToolsPeerConfig): void {
  if (!__BEHAVON_INSPECTOR__) return;
  validatePeerConfigInternal(config);
}

export function createDevToolsPeerController(
  options: DevToolsPeerControllerOptions,
): DevToolsPeerController {
  if (!__BEHAVON_INSPECTOR__) throw new Error("DevTools peer is disabled in production builds");
  return createDevToolsPeerControllerInternal(options);
}
