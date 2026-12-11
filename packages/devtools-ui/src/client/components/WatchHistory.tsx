import { useState, type FormEvent, type ReactElement } from "react";
import type { ModelId, OperationId, ValueHistoryOptions, ValueHistoryResult } from "behavon/inspector";

export type WatchHistoryQuery = (options: ValueHistoryOptions) => Promise<ValueHistoryResult>;

interface WatchHistoryProps {
  readonly modelId: ModelId;
  readonly path: string;
  readonly query: WatchHistoryQuery;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
}

const operators = ["<", "<=", ">", ">=", "==", "!="] as const;

function readCondition(form: HTMLFormElement): ValueHistoryOptions["where"] {
  const data = new FormData(form);
  const op = operators.find((operator) => operator === data.get("operator"));
  if (!op) return undefined;
  const value: unknown = JSON.parse(String(data.get("value")));
  if (value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)) {
    return { op, value: value as string | number | boolean | null };
  }
  throw new Error("Invalid condition");
}

export function WatchHistory({ modelId, path, query, onTraceOperation }: WatchHistoryProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ValueHistoryResult>();
  const [condition, setCondition] = useState<string>();

  async function load(form?: HTMLFormElement) {
    setError(undefined);
    setResult(undefined);
    let where: ValueHistoryOptions["where"];
    try {
      where = form && readCondition(form);
    } catch {
      setError('Enter a JSON scalar such as 0, "ready", true or null.');
      return;
    }
    setCondition(where && `${where.op} ${JSON.stringify(where.value)}`);
    setPending(true);
    try {
      setResult(await query({ modelId, path, ...(where && { where }) }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load(event.currentTarget);
  }

  const trace = (sequence: number, operationId: OperationId) => (
    <button type="button" className="vt-mini-btn" title="Trace operation"
      onClick={() => onTraceOperation(operationId, "backward")}>
      #{sequence}
    </button>
  );

  return (
    <>
      <button type="button" className="vt-mini-btn" aria-expanded={open} disabled={pending}
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}>
        History
      </button>
      {open && (
        <section className="watch-history" aria-label={`History for ${path}`}>
          <form className="watch-add-form" onSubmit={submit}>
            <select name="operator" aria-label="Condition operator">
              <option value="">No condition</option>
              {operators.map((operator) => <option key={operator}>{operator}</option>)}
            </select>
            <input name="value" aria-label="Condition value" className="text-input" placeholder='0 or "ready"' />
            <button type="submit" disabled={pending}>Apply</button>
          </form>
          {pending && <p role="status">Loading history…</p>}
          {error && <p role="alert">{error}</p>}
          {result && (
            <>
              <p>
                {result.scanned.commitCount} commits · {result.rows.length} of {result.matchingRowCount} changes
                {result.truncated && " (truncated)"}
                {!result.completeness.complete && " · Incomplete recording"}
                {!result.completeness.valuesCaptured && " · Values not captured"}
              </p>
              {condition && (
                <p>
                  {condition} · Undecided commits {result.undecidedCommitCount} ·{" "}
                  {result.firstMatch ? (
                    <>First observed match {trace(result.firstMatch.sequence, result.firstMatch.operationId)}
                      {" "}{JSON.stringify(result.firstMatch.value)}</>
                  ) : result.completeness.complete && result.undecidedCommitCount === 0
                    ? "No match"
                    : "Match unknown"}
                </p>
              )}
              <table>
                <thead>
                  <tr><th>Commit</th><th>Previous</th><th>Value</th><th>Status</th>{condition && <th>Match</th>}</tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.sequence}>
                      <td>{trace(row.sequence, row.operationId)}</td>
                      <td>{JSON.stringify(row.previous) ?? "—"}</td>
                      <td>{JSON.stringify(row.value) ?? "—"}</td>
                      <td>{row.status}</td>
                      {condition && <td>{row.matches === undefined ? "Unknown" : row.matches ? "Yes" : "No"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      )}
    </>
  );
}
