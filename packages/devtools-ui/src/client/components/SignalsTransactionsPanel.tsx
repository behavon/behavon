import { EditorButton } from "./EditorButton.js";
import { useMemo, type ReactElement } from "react";
import type {
  ModelId,
  OperationId,
  RuleFactsLoadedEvent,
  SignalInvocationRecord,
  TransactionRecord,
} from "behavon/inspector";
import { ValueTreeView } from "./ValueTreeView.js";
import { formatHookSlot, lookupHookName, type HookNamesByModel } from "../models/hook-names.js";

export interface SignalsTransactionsPanelProps {
  readonly subTab: "signals" | "transactions";
  readonly signals: readonly SignalInvocationRecord[];
  readonly ruleFactLoads?: readonly RuleFactsLoadedEvent[] | undefined;
  readonly transactions: readonly TransactionRecord[];
  readonly hookNamesByModel?: HookNamesByModel;
  readonly onSubTabChange: (subTab: "signals" | "transactions") => void;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
}

type FactLoadsByOperation = ReadonlyMap<OperationId, readonly RuleFactsLoadedEvent[]>;

function SignalTreeItem({
  record,
  factLoads,
  depth = 0,
  onSelectModel,
  onTraceOperation,
}: {
  readonly record: SignalInvocationRecord;
  readonly factLoads: FactLoadsByOperation;
  readonly depth?: number;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
}): ReactElement {
  return (
    <div className="sig-tree-node" style={{ marginLeft: depth * 18 }}>
      <div className="sig-tree-header">
        <span className="tag-code">op #{record.operationId}</span>
        <button
          type="button"
          className="chip chip-model"
          onClick={() => onSelectModel(record.modelId)}
        >
          Model #{record.modelId}
        </button>
        <strong className="sig-name">.{record.signal}</strong>
        <span className={`outcome-pill outcome-${record.status === "completed" ? "commit" : record.status === "thrown" ? "error" : "in-progress"}`}>
          {record.status}
        </span>
        {record.durationMs !== undefined && (
          <span className="tag-muted">{record.durationMs.toFixed(2)}ms</span>
        )}
        <button
          type="button"
          className="trace-btn"
          onClick={() => onTraceOperation(record.operationId, "forward")}
        >
          Trace Impact (DAG)
        </button>
      </div>

      {record.args.length > 0 && (
        <div className="sig-args">
          <ValueTreeView
            label="args"
            value={record.args}
            defaultExpandDepth={1}
            onSelectModel={onSelectModel}
          />
        </div>
      )}

      {record.error !== undefined && (
        <div className="error-banner">
          <ValueTreeView label="exception" value={record.error} onSelectModel={onSelectModel} />
        </div>
      )}

      {factLoads.get(record.operationId)?.map((load) => (
        <div key={load.sequence} className="slot-delivery-node" data-testid={`rule-facts-${load.sequence}`}>
          <div className="sig-tree-header">
            <span className="wire-arrow">├─</span>
            <span className="tag-code">Rule Facts</span>
            <button type="button" className="chip chip-model" onClick={() => onSelectModel(load.modelId)}>
              Model #{load.modelId}
            </button>
            <span className="tag-muted">inputs: {load.inputs.join(", ")}</span>
            {load.facts.map((fact) => (
              <span key={`${fact.hookIndex}.${fact.rule}.${fact.fact}`} className="tag-code">
                {fact.rule}.{fact.fact}
                {fact.kind === "fold"
                  ? " (fold)"
                  : ` → ${fact.itemCount} items${fact.evictedCount > 0 ? ` (${fact.evictedCount} pushed out)` : ""}`}
              </span>
            ))}
          </div>
        </div>
      ))}

      {record.deliveries.map((delivery) => (
        <div key={delivery.operationId} className="slot-delivery-node">
          <div className="sig-tree-header">
            <span className="wire-arrow">├─</span>
            <span className="tag-code">{delivery.kind === "listener" ? "Listener" : "Slot"} op #{delivery.operationId}</span>
            <button
              type="button"
              className="chip chip-model"
              onClick={() => onSelectModel(delivery.modelId)}
            >
              Model #{delivery.modelId}
            </button>
            {/* A bridge older than Listener records sends Slot deliveries without a kind. */}
            <strong className="slot-name">{delivery.kind === "listener" ? delivery.callbackName : `.${delivery.slot}`}</strong>
            <span className="tag-muted">
              {delivery.kind === "listener" ? "listen" : delivery.delivery}
              {delivery.connectionId !== undefined ? ` (conn #${delivery.connectionId})` : ""}
            </span>
            <span className={`outcome-pill outcome-${delivery.status === "completed" ? "commit" : delivery.status === "thrown" ? "error" : "in-progress"}`}>
              {delivery.status}
            </span>
            {delivery.durationMs !== undefined && (
              <span className="tag-muted">{delivery.durationMs.toFixed(2)}ms</span>
            )}
          </div>
          {delivery.error !== undefined && (
            <div className="error-banner">
              <ValueTreeView label={delivery.kind === "listener" ? "listener error" : "slot error"} value={delivery.error} onSelectModel={onSelectModel} />
            </div>
          )}
          {delivery.nestedSignals.map((nested) => (
            <SignalTreeItem
              key={nested.operationId}
              record={nested}
              factLoads={factLoads}
              depth={depth + 1}
              onSelectModel={onSelectModel}
              onTraceOperation={onTraceOperation}
            />
          ))}
        </div>
      ))}

      {record.nestedSignals.map((nested) => (
        <SignalTreeItem
          key={nested.operationId}
          record={nested}
          factLoads={factLoads}
          depth={depth + 1}
          onSelectModel={onSelectModel}
          onTraceOperation={onTraceOperation}
        />
      ))}
    </div>
  );
}

export function SignalsTransactionsPanel({
  subTab,
  signals,
  ruleFactLoads,
  transactions,
  hookNamesByModel,
  onSubTabChange,
  onSelectModel,
  onTraceOperation,
}: SignalsTransactionsPanelProps): ReactElement {
  const factLoads = useMemo(() => {
    const byOperation = new Map<OperationId, RuleFactsLoadedEvent[]>();
    for (const load of ruleFactLoads ?? []) {
      const list = byOperation.get(load.operationId);
      if (list === undefined) byOperation.set(load.operationId, [load]);
      else list.push(load);
    }
    return byOperation;
  }, [ruleFactLoads]);
  return (
    <div className="inspector-scroll" data-testid="signals-transactions-panel">
      <div className="toolbar">
        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${subTab === "signals" ? "active" : ""}`}
            onClick={() => onSubTabChange("signals")}
          >
            Signal & Slot Monitor ({signals.length})
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === "transactions" ? "active" : ""}`}
            onClick={() => onSubTabChange("transactions")}
          >
            Transaction Inspector ({transactions.length})
          </button>
        </div>
      </div>

      {subTab === "signals" ? (
        <div className="card-stack">
          {signals.length === 0 ? (
            <div className="empty-panel">No Signal invocations recorded in the current buffer.</div>
          ) : (
            [...signals].reverse().map((sig) => (
              <section key={sig.operationId} className="card">
                <SignalTreeItem
                  record={sig}
                  factLoads={factLoads}
                  onSelectModel={onSelectModel}
                  onTraceOperation={onTraceOperation}
                />
              </section>
            ))
          )}
        </div>
      ) : (
        <div className="card-stack">
          {transactions.length === 0 ? (
            <div className="empty-panel">No Transactions recorded in the current buffer.</div>
          ) : (
            [...transactions].reverse().map((tx) => (
              <section key={tx.transactionKey} className="card" data-testid={`tx-card-${tx.transactionKey}`}>
                <div className="eval-row-header">
                  <strong className="hero-subtitle">
                    Transaction #{tx.transactionKey}
                    {tx.nested ? ` (nested in root #${tx.rootTransactionKey})` : ""}
                  </strong>
                  <span
                    className={`outcome-pill ${
                      tx.status === "committed"
                        ? "outcome-commit"
                        : tx.status === "rolledback"
                          ? "outcome-error"
                          : "outcome-in-progress"
                    }`}
                  >
                    {tx.status}
                    {tx.rollbackReason !== undefined ? ` (${tx.rollbackReason})` : ""}
                  </span>
                  {tx.durationMs !== undefined && (
                    <span className="tag-muted">{tx.durationMs.toFixed(2)}ms</span>
                  )}
                  <button
                    type="button"
                    className="trace-btn"
                    onClick={() => onTraceOperation(tx.operationId, "forward")}
                  >
                    Trace Impact (DAG)
                  </button>
                </div>

                <div className="hook-tags" style={{ marginTop: 8 }}>
                  <span className="port-label">Participants:</span>
                  {tx.participantModelIds.map((mId) => (
                    <button
                      key={mId}
                      type="button"
                      className="chip chip-model"
                      onClick={() => onSelectModel(mId)}
                    >
                      Model #{mId}
                    </button>
                  ))}
                  <span className="port-label">Locked States:</span>
                  {tx.lockedStates.map((lock, idx) => (
                    <span key={idx} className="tag-code">
                      {formatHookSlot(`Model#${lock.modelId}`, lock.hookIndex, lookupHookName(hookNamesByModel, lock.modelId, lock.hookIndex))}
                      <EditorButton modelId={lock.modelId} hookIndex={lock.hookIndex} />
                      {lock.stateIdPath !== undefined ? ` (${lock.stateIdPath})` : ""}
                    </span>
                  ))}
                </div>

                {tx.error !== undefined && (
                  <div className="error-banner">
                    <ValueTreeView label="rollback error" value={tx.error} onSelectModel={onSelectModel} />
                  </div>
                )}

                {tx.committedChanges.length > 0 && (
                  <div className="detail-section">
                    <h4 className="sub-heading">
                      Committed State Changes ({tx.committedChanges.length})
                    </h4>
                    <div className="tx-diff-list">
                      {tx.committedChanges.map((ch, idx) => (
                        <div key={idx} className="tx-diff-row">
                          <span className="tag-code">
                            <EditorButton modelId={ch.modelId} hookIndex={ch.hookIndex} />
                            {formatHookSlot(`Model#${ch.modelId}`, ch.hookIndex, lookupHookName(hookNamesByModel, ch.modelId, ch.hookIndex))}
                            {ch.stateIdPath !== undefined ? ` ${ch.stateIdPath}` : ""}
                          </span>
                          <div className="tx-diff-pair">
                            <ValueTreeView
                              label="before"
                              value={ch.previousValue}
                              onSelectModel={onSelectModel}
                            />
                            <ValueTreeView
                              label="after"
                              value={ch.nextValue}
                              onSelectModel={onSelectModel}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {tx.status !== "committed" && tx.stagedChanges.length > 0 && (
                  <div className="detail-section">
                    <h4 className="sub-heading">
                      Staged (Uncommitted) Changes ({tx.stagedChanges.length})
                    </h4>
                    <div className="tx-diff-list">
                      {tx.stagedChanges.map((ch, idx) => (
                        <div key={idx} className="tx-diff-row">
                          <span className="tag-code">
                            <EditorButton modelId={ch.modelId} hookIndex={ch.hookIndex} />
                            {formatHookSlot(`Model#${ch.modelId}`, ch.hookIndex, lookupHookName(hookNamesByModel, ch.modelId, ch.hookIndex))}
                            {ch.stateIdPath !== undefined ? ` ${ch.stateIdPath}` : ""}
                          </span>
                          <div className="tx-diff-pair">
                            <ValueTreeView
                              label="before"
                              value={ch.previousValue}
                              onSelectModel={onSelectModel}
                            />
                            <ValueTreeView
                              label="staged"
                              value={ch.nextValue}
                              onSelectModel={onSelectModel}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
