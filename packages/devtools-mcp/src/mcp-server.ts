import { sessionFile } from "./session-files.js";
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  createDevToolsSessionManager,
  type DevToolsSessionManager,
} from "./bridge-host.js";
import type { LongTermStatsReport } from "behavon/inspector";
import { BEHAVON_DOCS_HOOKS, BEHAVON_DOCS_OVERVIEW } from "./docs-resources.js";
import { readPersistedLongTermStatsReadOnly, sanitizeStatsStorageKey } from "./stats-reader.js";

export interface BehavonDevToolsMcpOptions {
  /** null disables file tools. A directory restricts both tools to relative paths. */
  readonly sessionDir?: string | null;
  readonly sessionManager?: DevToolsSessionManager;
  /**
   * When `false`, `close()` closes only this `McpServer` instance without closing the shared
   * `sessionManager`. Defaults to `true` for standalone/stdio usage.
   */
  readonly ownsSessionManager?: boolean;
  readonly name?: string;
  readonly version?: string;
  /** Optional override directory for read-only persisted long-term stats lookup. */
  readonly statsDir?: string;
}

export interface BehavonDevToolsMcpInstance {
  readonly mcpServer: McpServer;
  readonly sessionManager: DevToolsSessionManager;
  close(): Promise<void>;
}

function jsonResult(payload: unknown): CallToolResult {
  // Never use a host-local session number in a link intended for another host.
  if (payload && typeof payload === "object" && "uiPath" in payload && typeof payload.uiPath === "string") {
    const session = (payload as { session?: { status?: { bridgeId?: string } } }).session;
    const bridgeId = session?.status?.bridgeId;
    if (bridgeId) payload = { ...payload, uiPath: payload.uiPath + "&bridge=" + encodeURIComponent(bridgeId) };
  }
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function buildUiDeepLink(params: {
  readonly tab: "inspector" | "timeline" | "causality" | "relationships" | "signals-transactions" | "diagnostics";
  readonly modelId?: number;
  readonly field?: string;
  readonly operationId?: number;
  readonly eventSequence?: number;
  readonly direction?: "backward" | "forward";
  readonly fromSequence?: number;
  readonly toSequence?: number;
}): string {
  const sp = new URLSearchParams();
  sp.set("tab", params.tab);
  if (params.field) sp.set("field", params.field);
  if (params.modelId !== undefined) sp.set("model", String(params.modelId));
  if (params.eventSequence !== undefined) sp.set("event", String(params.eventSequence));
  if (params.operationId !== undefined) sp.set("op", String(params.operationId));
  if (params.direction !== undefined) sp.set("dir", params.direction);
  if (params.fromSequence !== undefined) sp.set("from", String(params.fromSequence));
  if (params.toSequence !== undefined) sp.set("to", String(params.toSequence));
  return `?${sp.toString()}`;
}

function errorResult(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: message,
      },
    ],
  };
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

// Injected by the sidecar build (packages/devtools-app/scripts/sidecar-esbuild-options.mjs). The CJS
// bundle has no import.meta.url, so it cannot read package.json at run time (BUG-172).
declare const __BEHAVON_DEVTOOLS_MCP_VERSION__: string | undefined;

// Not a version: shown only when neither the injected constant nor package.json gives one.
const UNKNOWN_MCP_SERVER_VERSION = "0.0.0-unknown";

const DEFAULT_MCP_SERVER_VERSION: string = (() => {
  if (typeof __BEHAVON_DEVTOOLS_MCP_VERSION__ === "string" && __BEHAVON_DEVTOOLS_MCP_VERSION__.length > 0) {
    return __BEHAVON_DEVTOOLS_MCP_VERSION__;
  }
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version.length > 0 ? parsed.version : UNKNOWN_MCP_SERVER_VERSION;
  } catch {
    return UNKNOWN_MCP_SERVER_VERSION;
  }
})();

export function createBehavonDevToolsMcpServer(
  options?: BehavonDevToolsMcpOptions,
): BehavonDevToolsMcpInstance {
  const sessionDir = options?.sessionDir;
  const fileError = (error: unknown) => {
    if (sessionDir === undefined) return errorResult(error);
    // Do not expose the server directory through filesystem or JSON parse errors.
    return errorResult(new Error(sessionDir === null
      ? "Remote file tools require --session-dir"
      : "Session file unavailable. Use a relative path within --session-dir and a new filename for exports."));
  };
  const sessionManager = options?.sessionManager ?? createDevToolsSessionManager();
  const mcpServer = new McpServer({
    name: options?.name ?? "behavon-devtools",
    version: options?.version ?? DEFAULT_MCP_SERVER_VERSION,
  });

  mcpServer.registerResource(
    "sessions",
    "behavon://sessions",
    {
      title: "Behavon DevTools Sessions",
      description: "Active live runtime connections and loaded offline JSON inspection sessions",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              bridgeEndpoint: sessionManager.bridgeEndpoint ?? null,
              sessions: sessionManager.listSessions(),
            },
            null,
            2,
          ),
        },
      ],
    }),
  );

  mcpServer.registerTool(
    "list_sessions",
    {
      title: "List Behavon Sessions",
      description:
        "List all connected live Behavon runtime sessions (via WebSocket bridge) and loaded offline JSON sessions, along with the local bridge URL.",
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => {
      try {
        const sessions = sessionManager.listSessions();
        return jsonResult({
          bridgeEndpoint: sessionManager.bridgeEndpoint ?? null,
          sessionCount: sessions.length,
          sessions,
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "select_session",
    {
      title: "Select Default Behavon Session",
      description:
        "Set the default sessionId (or matching runtimeId / label) used when subsequent inspection tool calls omit sessionId.",
      inputSchema: {
        sessionId: z.string().min(1).describe("Target sessionId, runtimeId, or session label"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ sessionId }) => {
      try {
        const selected = sessionManager.setActiveSession(sessionId);
        return jsonResult({ selected });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "load_offline_session",
    {
      title: "Load Offline Session JSON",
      description:
        "Load a Behavon ExportedInspectionSession JSON file from disk so all inspection and causality tools can analyze it offline. Restricted servers require a path relative to --session-dir.",
      inputSchema: {
        filePath: z.string().min(1).describe("Path to the exported Behavon inspection session JSON file"),
        label: z.string().optional().describe("Optional human-readable label for the offline session"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ filePath, label }) => {
      try {
        const session = await sessionManager.loadOfflineSessionFromFile(await sessionFile(sessionDir, filePath, false), label);
        return jsonResult({ session });
      } catch (error: unknown) {
        return fileError(error);
      }
    },
  );

  mcpServer.registerTool(
    "close_session",
    {
      title: "Close Session",
      description: "Disconnect a live session or unload an offline session from the MCP session registry.",
      inputSchema: {
        sessionId: z.string().min(1).describe("Session ID to close"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ sessionId }) => {
      try {
        const closed = sessionManager.closeSession(sessionId);
        return jsonResult({ sessionId, closed });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "list_models",
    {
      title: "List Model Instances",
      description:
        "List live and recently disposed Behavon Model instances (ID, name, lifecycle status, evaluation/commit counts, dispose reason).",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        includeDisposed: z.boolean().optional().describe("Include disposed Model summaries (default: true)"),
        status: z
          .enum(["constructing", "active", "disposing", "disposed"])
          .optional()
          .describe("Filter by Model lifecycle status"),
        search: z.string().optional().describe("Case-insensitive filter by Model name or #id"),
        limit: z.number().int().min(1).max(2000).optional().describe("Max models to return (default: 200)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, includeDisposed, status, search, limit }) => {
      try {
        const result = await sessionManager.query(
          "listModels",
          {
            ...(includeDisposed !== undefined ? { includeDisposed } : {}),
            ...(status !== undefined ? { status } : {}),
            ...(search !== undefined ? { search } : {}),
            ...(limit !== undefined ? { limit } : {}),
          },
          sessionId,
        );
        return jsonResult(result);
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "inspect_model",
    {
      title: "Inspect Model Instance",
      description:
        "Inspect a specific Behavon Model instance in detail: committed Input/Output, all Hook states (State, LabelState, ArrayState, Reducer, Memo, Effect, Signal, Slot, Connect, Snapshot, Future, Resource, Machine), Ports, and Observers.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        modelId: z.number().int().min(1).describe("Numeric Model instance ID"),
        expected: z.union([z.string(), z.number().finite(), z.boolean(), z.null()]).optional()
          .describe("QA scalar comparison. Requires explicit sessionId and path. Use non-sensitive expectations only."),
        path: z
          .string()
          .min(1)
          .optional()
          .describe("Optional sub-path to extract (e.g. 'output.count', 'hooks[0].value.items[2]', 'output[\"a.b\"]')"),
        maxDepth: z.number().int().min(1).max(12).optional().describe("Max object serialization depth (default: 6)"),
        maxEntries: z.number().int().min(1).max(500).optional().describe("Max array/object entries per level (default: 100)"),
        maxStringLength: z.number().int().min(32).max(32768).optional().describe("Max string length before truncation"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, modelId, path, expected, maxDepth, maxEntries, maxStringLength }) => {
      try {
        if (expected !== undefined && (!sessionId?.trim() || !path?.trim())) {
          return errorResult(new Error("A QA assertion requires sessionId and path"));
        }
        const result = await sessionManager.query(
          "inspectModel",
          {
            modelId,
            ...(path !== undefined ? { path } : {}),
            ...(expected !== undefined ? { qaObservation: true } : {}),
            ...(maxDepth !== undefined ? { maxDepth } : {}),
            ...(maxEntries !== undefined ? { maxEntries } : {}),
            ...(maxStringLength !== undefined ? { maxStringLength } : {}),
          },
          sessionId,
        );
        const detail = result.data as {
          found?: boolean; live?: boolean; canonicalPath?: string; pathFound?: boolean; value?: unknown;
          observation?: { reason: string; observedAt: number };
        } | undefined;
        const reason = detail?.found === false ? "model-unavailable" : detail?.live === false ? "disposed"
          : detail?.observation?.reason ?? "unknown";
        const comparable = reason === "observed" && detail?.pathFound && detail.value !== undefined;
        const assertion = expected === undefined ? undefined : {
          expected, reason, observedAt: detail?.observation?.observedAt,
          outcome: comparable ? (detail?.value === expected ? "passed" : "failed") : "unavailable",
        };
        const found = detail?.found !== false;
        const field = path && (detail?.canonicalPath ?? path);
        return jsonResult({
          ...result,
          ...(assertion ? { assertion } : {}),
          ...(found ? { uiPath: buildUiDeepLink({ tab: "inspector", modelId, ...(field ? { field } : {}) }) } : {}),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "inspect_object_handle",
    {
      title: "Inspect Live Object Handle",
      description:
        "Inspect the current live properties of an object referenced by an objectId from objectIds (WeakRef-backed, evaluated now). Read-only: getters are never invoked automatically (use evaluate_object_getter to invoke a getter explicitly). Supports pagination (offset/limit) and optional non-enumerable/Symbol/prototype inspection.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        objectId: z.number().int().min(1).describe("Object identity ID from event/model objectIds"),
        offset: z.number().int().min(0).optional().describe("Start offset for paginated entries (default: 0)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max entries to return (default: 50, max: 200)"),
        includeNonEnumerable: z.boolean().optional().describe("Include non-enumerable own properties"),
        includeSymbols: z.boolean().optional().describe("Include own Symbol properties"),
        includePrototype: z.boolean().optional().describe("Include prototype summary and objectId"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({
      sessionId,
      objectId,
      offset,
      limit,
      includeNonEnumerable,
      includeSymbols,
      includePrototype,
    }) => {
      try {
        const result = await sessionManager.query(
          "inspectObject",
          {
            objectId,
            ...(offset !== undefined ? { offset } : {}),
            ...(limit !== undefined ? { limit } : {}),
            ...(includeNonEnumerable !== undefined ? { includeNonEnumerable } : {}),
            ...(includeSymbols !== undefined ? { includeSymbols } : {}),
            ...(includePrototype !== undefined ? { includePrototype } : {}),
          },
          sessionId,
        );
        return jsonResult(result);
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "evaluate_object_getter",
    {
      title: "Evaluate Live Object Getter",
      description:
        "Explicitly invoke a single getter property on a live object handle (by objectId and property key). Invoking a getter executes application code and may have side effects.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        objectId: z.number().int().min(1).describe("Object identity ID from event/model objectIds"),
        getterKey: z.string().min(1).describe("Getter property name to invoke (may have side effects)"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ sessionId, objectId, getterKey }) => {
      try {
        const result = await sessionManager.query(
          "inspectObject",
          {
            objectId,
            evaluateGetterKey: getterKey,
          },
          sessionId,
        );
        return jsonResult(result);
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_relationship_graph",
    {
      title: "Get Model Relationship Graph",
      description:
        "Retrieve the static structural relationships between live Models: observation (useModel), port-reference (usePort), 3-party Signal->Slot connection (useConnect owner vs source->destination), listener (useListen Signal->callback), rule-input (Signal bound to a useRules input), snapshot-channel (useSnapshot), and external-store.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        modelId: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional Model ID to restrict graph to that Model's direct neighborhood"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, modelId }) => {
      try {
        const result = await sessionManager.query(
          "getRelationshipGraph",
          modelId !== undefined ? { modelId } : {},
          sessionId,
        );
        return jsonResult(result);
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_timeline_events",
    {
      title: "Get Execution Timeline Events",
      description:
        "Query recorded runtime execution events (Signal, Slot, Listener, Rule facts/ask/decide/bindings, State enqueue, Schedule, Flush, Evaluation, Commit, Effect, Connection, Snapshot, Transaction, Future, Resource, Machine, ExternalOperation) along with ring-buffer/paused drop ranges and retained recordingIntervals [interval, firstSequence, lastSequence, startMs, stopMs or null]. Unrecorded gaps have unknown counts.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        modelId: z.number().int().min(1).optional().describe("Filter events belonging to a specific Model ID"),
        types: z.array(z.string()).optional().describe("Filter by event types (e.g. ['signal-invoked', 'external-operation'])"),
        source: z.string().optional().describe("Filter external-operation events by external library source (e.g. 'behavon-query')"),
        fromSequence: z.number().int().min(1).optional().describe("Minimum sequence number (inclusive)"),
        toSequence: z.number().int().min(1).optional().describe("Maximum sequence number (inclusive)"),
        limit: z.number().int().min(1).max(500).optional().describe("Max events to return (default: 50)"),
        tail: z.boolean().optional().describe("Return latest matching events when true (default: true)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, modelId, types, source, fromSequence, toSequence, limit, tail }) => {
      try {
        const result = await sessionManager.query(
          "getEvents",
          {
            ...(modelId !== undefined ? { modelId } : {}),
            ...(types !== undefined ? { types } : {}),
            ...(source !== undefined ? { source } : {}),
            ...(fromSequence !== undefined ? { fromSequence } : {}),
            ...(toSequence !== undefined ? { toSequence } : {}),
            ...(limit !== undefined ? { limit } : {}),
            ...(tail !== undefined ? { tail } : {}),
          },
          sessionId,
        );
        return jsonResult({
          ...result,
          uiPath: buildUiDeepLink({
            tab: "timeline",
            ...(fromSequence !== undefined ? { fromSequence } : {}),
            ...(toSequence !== undefined ? { toSequence } : {}),
            ...(fromSequence !== undefined && fromSequence === toSequence ? { eventSequence: fromSequence } : {}),
          }),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_evaluation_reasons",
    {
      title: "Get Model Evaluation Reasons",
      description:
        "Explain why Models evaluated or re-evaluated, showing each evaluation's joined Local Causes (state-update, reducer-dispatch, input-change, model-output, future, resource, machine, external-store, transaction, model-disposed) and outcome (commit, discard, retry, error).",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        modelId: z.number().int().min(1).optional().describe("Filter to a specific Model ID"),
        outcome: z
          .enum(["commit", "discard", "retry", "error", "in-progress"])
          .optional()
          .describe("Filter by evaluation outcome"),
        includeDiff: z
          .boolean()
          .optional()
          .describe("When true, include structured outputDiff and inputDiff entries for each evaluation"),
        fromSequence: z.number().int().min(1).optional().describe("Minimum sequence number (inclusive)"),
        toSequence: z.number().int().min(1).optional().describe("Maximum sequence number (inclusive)"),
        limit: z.number().int().min(1).max(500).optional().describe("Max latest evaluation records (default: 50)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, modelId, outcome, includeDiff, fromSequence, toSequence, limit }) => {
      try {
        const result = await sessionManager.query(
          "getEvaluationHistory",
          {
            ...(modelId !== undefined ? { modelId } : {}),
            ...(outcome !== undefined ? { outcome } : {}),
            ...(includeDiff !== undefined ? { includeDiff } : {}),
            ...(fromSequence !== undefined ? { fromSequence } : {}),
            ...(toSequence !== undefined ? { toSequence } : {}),
            ...(limit !== undefined ? { limit } : {}),
          },
          sessionId,
        );
        return jsonResult({
          ...result,
          uiPath: buildUiDeepLink({
            tab: modelId !== undefined ? "inspector" : "timeline",
            ...(modelId !== undefined ? { modelId } : {}),
            ...(fromSequence !== undefined ? { fromSequence } : {}),
            ...(toSequence !== undefined ? { toSequence } : {}),
          }),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_signals_and_transactions",
    {
      title: "Get Signal Deliveries and Transactions",
      description:
        "Inspect nested Signal invocation trees with their Slot and Listener deliveries (delivery kind 'slot' or 'listener', arguments, connected vs direct Slot delivery, exceptions, duration) and/or atomic Transaction records (locked states, staged/committed changes, rollbacks).",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        view: z
          .enum(["both", "signals", "transactions"])
          .optional()
          .describe("Which records to return (default: 'both')"),
        modelId: z.number().int().min(1).optional().describe("Optional Model ID filter for signals"),
        signal: z.string().optional().describe("Optional Signal name filter"),
        transactionStatus: z
          .enum(["started", "committed", "rolledback"])
          .optional()
          .describe("Optional Transaction status filter"),
        limit: z.number().int().min(1).max(500).optional().describe("Max records per section (default: 30)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, view, modelId, signal, transactionStatus, limit }) => {
      try {
        const mode = view ?? "both";
        const effectiveLimit = limit ?? 30;
        let activeSessionInfo;
        let signalData: unknown;
        let transactionData: unknown;

        if (mode === "both" || mode === "signals") {
          const res = await sessionManager.query(
            "getSignalHistory",
            {
              ...(modelId !== undefined ? { modelId } : {}),
              ...(signal !== undefined ? { signal } : {}),
              limit: effectiveLimit,
            },
            sessionId,
          );
          activeSessionInfo = res.session;
          signalData = res.data;
        }
        if (mode === "both" || mode === "transactions") {
          const targetSessionId = sessionId ?? activeSessionInfo?.sessionId;
          const res = await sessionManager.query(
            "getTransactionHistory",
            {
              ...(transactionStatus !== undefined ? { status: transactionStatus } : {}),
              limit: effectiveLimit,
            },
            targetSessionId,
          );
          activeSessionInfo = res.session;
          transactionData = res.data;
        }
        return jsonResult({
          session: activeSessionInfo,
          ...(signalData !== undefined ? { signals: signalData } : {}),
          ...(transactionData !== undefined ? { transactions: transactionData } : {}),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "trace_causality",
    {
      title: "Trace Execution Causality DAG",
      description:
        "Reconstruct the dynamic Causality DAG from an operationId: 'backward' answers 'Why did this run?' across joined causes and async boundaries; 'forward' answers 'What downstream evaluations, effects, snapshots, and models did this affect?'. Never infers unobserved causes; explicitly reports evicted/external boundaries.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        operationId: z.number().int().min(1).describe("Starting operationId from timeline, evaluation, signal, or transaction"),
        direction: z.enum(["backward", "forward"]).describe("Causal traversal direction"),
        maxNodes: z.number().int().min(1).max(500).optional().describe("Max DAG nodes to return closest to root (default: 100)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, operationId, direction, maxNodes }) => {
      try {
        const method = direction === "backward" ? "traceBackward" : "traceForward";
        const result = await sessionManager.query(
          method,
          {
            operationId,
            maxNodes: maxNodes ?? 100,
          },
          sessionId,
        );
        const nodes = (result.data as { readonly nodes?: ReadonlyArray<{ readonly operationId?: number; readonly modelId?: number }> } | undefined)?.nodes;
        const rootModelId = nodes?.find((n) => n.operationId === operationId)?.modelId;
        return jsonResult({
          ...result,
          uiPath: buildUiDeepLink({
            tab: "causality",
            ...(rootModelId !== undefined ? { modelId: rootModelId } : {}),
            operationId,
            direction,
          }),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_recording_status",
    {
      title: "Read Current Recording Status",
      description: "Refresh this session before controlling it. Read data.recording.revision for expectedRevision. Unrecorded intervals have unknown coverage. Session lists may be stale.",
      inputSchema: { sessionId: z.string().optional() },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId }) => {
      try {
        return jsonResult(await sessionManager.query("ping", {}, sessionId));
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "control_recording",
    {
      title: "Control Live Recording",
      description:
        "Shared by all tools. On manual-recording-v1 sessions call get_recording_status first and pass expectedRevision. Start/stop subscription, pause/resume/clear the short-term event buffer, start/stop/reset long-term streaming statistics (unaffected by clear), or configure buffer size, depth, and disposed-access tracking.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional live session ID (defaults to active session)"),
        action: z
          .enum([
            "start",
            "stop",
            "pause",
            "resume",
            "clear",
            "configure",
            "startLongTermStats",
            "stopLongTermStats",
            "resetLongTermStats",
          ])
          .describe("Recording control action"),
        expectedRevision: z.number().int().nonnegative().optional(),
        includeValues: z.boolean().optional().describe("Include event values on start (default true, subject to app policy)"),
        confirmClear: z.boolean().optional().describe("Confirm erasing the selected session history for all tools"),
        maxEvents: z.number().int().min(1).max(100_000).optional().describe("New ring-buffer maxEvents (for action='configure')"),
        maxDepth: z.number().int().min(1).max(32).optional().describe("New serialization maxDepth (for action='configure')"),
        trackDisposedAccess: z
          .boolean()
          .optional()
          .describe(
            "Experimental (for action='configure'). Record calls to setters and dispatches of disposed Models as disposed-access events with a caller stack; turn on when instance-growth or a leak is suspected, then off again",
          ),
        lightweightCapture: z
          .boolean()
          .optional()
          .describe(
            "Experimental (for action='startLongTermStats', default true). Omit deep user-value cloning while recording long-term distributions to reduce Inspector serialization overhead",
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ sessionId, action, maxEvents, maxDepth, trackDisposedAccess, lightweightCapture, expectedRevision, includeValues, confirmClear }) => {
      try {
        if (action === "clear" && (!sessionId?.trim() || !confirmClear)) {
          return errorResult(new Error("Clear requires an explicit sessionId and confirmClear: true"));
        }
        const result = await sessionManager.query(
          "control",
          {
            action, expectedRevision, includeValues, confirmClear,
            ...(maxEvents !== undefined ? { maxEvents } : {}),
            ...(maxDepth !== undefined ? { maxDepth } : {}),
            ...(trackDisposedAccess !== undefined ? { trackDisposedAccess } : {}),
            ...(lightweightCapture !== undefined ? { lightweightCapture } : {}),
          },
          sessionId,
        );
        return jsonResult(result);
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "export_session",
    {
      title: "Export Session Snapshot to JSON",
      description:
        "Export the target session's Models, live Hook snapshots, Relationship Graph, Timeline events, and drop ranges to a JSON file for offline analysis or bug reports. Restricted servers require a new path relative to --session-dir.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        outputPath: z.string().min(1).describe("Destination file path for the exported JSON session"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ sessionId, outputPath }) => {
      try {
        const result = await sessionManager.exportSessionToFile(await sessionFile(sessionDir, outputPath, true), sessionId, sessionDir !== undefined);
        return jsonResult(result);
      } catch (error: unknown) {
        return fileError(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_diagnostics_summary",
    {
      title: "Get Performance & Problems Diagnostics Summary",
      description:
        "Aggregate diagnostics across the collector's full retained buffer: slowest Models, wasted commits (outputChanged === false), repeated retries, terminal errors, duplicate active Signal->Slot connections, and top Signal frequencies (including nested Signals).",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max items per ranking list (default: 20)"),
        fromSequence: z.number().int().min(1).optional().describe("Minimum sequence number (inclusive)"),
        toSequence: z.number().int().min(1).optional().describe("Maximum sequence number (inclusive)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, limit, fromSequence, toSequence }) => {
      try {
        const result = await sessionManager.query(
          "getDiagnosticsSummary",
          {
            ...(limit !== undefined ? { limit } : {}),
            ...(fromSequence !== undefined ? { fromSequence } : {}),
            ...(toSequence !== undefined ? { toSequence } : {}),
          },
          sessionId,
        );
        return jsonResult({
          ...result,
          uiPath: buildUiDeepLink({
            tab: "diagnostics",
            ...(fromSequence !== undefined ? { fromSequence } : {}),
            ...(toSequence !== undefined ? { toSequence } : {}),
          }),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  const ANOMALY_RULE_IDS = [
    "evaluation-storm",
    "flush-storm",
    "signal-storm",
    "propagation-cascade",
    "snapshot-churn",
    "wasted-evaluation-streak",
    "unstable-reference-churn",
    "slow-evaluation",
    "slow-flush-or-effect",
    "instance-growth",
    "connection-growth",
    "stalled-future",
    "stalled-resource",
    "stalled-transaction",
    "stalled-external",
    "late-future-rejection",
    "disposed-operation-access",
  ] as const;
  const thresholdsSchema = z
    .record(z.string(), z.number().min(0))
    .optional()
    .describe("Optional per-rule threshold overrides, e.g. { evaluationStormCount: 30, stalledFutureMs: 10000 }");

  mcpServer.registerTool(
    "get_anomalies",
    {
      title: "Get Runtime Anomalies (experimental)",
      description:
        "Experimental. Triage the retained buffer automatically: evaluation/flush/Signal storms, propagation cascades, snapshot churn, wasted-evaluation streaks, unstable output references, slow evaluations/flushes/Effects, instance and connection growth, stalled async work, late Future rejections and calls into disposed Models. Each incident has severity, completeness (exact or lower-bound), sample operationIds for trace_causality, and a suggestion. Start here when the problem is not yet known.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        ruleIds: z.array(z.enum(ANOMALY_RULE_IDS)).optional().describe("Only these rules"),
        minSeverity: z.enum(["info", "warning", "critical"]).optional().describe("Lowest severity to return"),
        modelId: z.number().int().min(1).optional().describe("Only incidents of this Model"),
        fromSequence: z.number().int().min(1).optional().describe("Minimum sequence number (inclusive)"),
        toSequence: z.number().int().min(1).optional().describe("Maximum sequence number (inclusive)"),
        limit: z.number().int().min(1).max(500).optional().describe("Max incidents (default: 100)"),
        thresholds: thresholdsSchema,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, ...params }) => {
      try {
        const result = await sessionManager.query("getAnomalies", params, sessionId);
        return jsonResult({ ...result, uiPath: buildUiDeepLink({ tab: "diagnostics" }) });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_pending_operations",
    {
      title: "Get Pending & Stalled Operations (experimental)",
      description:
        "Experimental. List unfinished useFuture runs (with the serial queue), useResource opens/closes (including closes waiting for actions), open transactions with their locked states, unfinished external operations, and Future runs that rejected after cancellation. Live sessions check the Hook state, so finished work is never listed. Use it when something hangs or never completes.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        onlyStalled: z.boolean().optional().describe("Only operations past their stalled threshold"),
        stalledThresholdMs: z.number().min(0).optional().describe("One threshold for every kind"),
        modelId: z.number().int().min(1).optional().describe("Only operations of this Model"),
        thresholds: thresholdsSchema,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, ...params }) => {
      try {
        const result = await sessionManager.query("getPendingOperations", params, sessionId);
        return jsonResult({ ...result, uiPath: buildUiDeepLink({ tab: "diagnostics" }) });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_failure_context",
    {
      title: "Get Failure Context (experimental)",
      description:
        "Experimental. One call for a failure: the error, the Model's state (or its recorded summary if disposed), the last three evaluations with input/output diffs, the backward causal chain, the events around it, related anomalies, and a markdownBrief. Latest failure by default; pick one with operationId or modelId. The brief contains captured values and error messages.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        operationId: z.number().int().min(1).optional().describe("The failing operation"),
        modelId: z.number().int().min(1).optional().describe("Failures of this Model"),
        limit: z.number().int().min(1).max(20).optional().describe("How many failures, latest first (default: 1)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, ...params }) => {
      try {
        const result = await sessionManager.query("getFailureContext", params, sessionId);
        return jsonResult({
          ...result,
          uiPath: buildUiDeepLink({
            tab: "diagnostics",
            ...(params.modelId !== undefined ? { modelId: params.modelId } : {}),
            ...(params.operationId !== undefined ? { operationId: params.operationId } : {}),
          }),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_performance_profile",
    {
      title: "Get Performance Profile (experimental)",
      description:
        "Experimental. Split time by phase from the retained buffer: flush time and schedule latency (p50/p95/max), evaluation share of flushes, per-Model evaluations and wasted commits, Signal and Slot time with fan-out, Effect setup/cleanup, transaction lock time and rollbacks, Future/Resource waits, useMemo hit rate, and Machine commands.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        fromSequence: z.number().int().min(1).optional().describe("Minimum sequence number (inclusive)"),
        toSequence: z.number().int().min(1).optional().describe("Maximum sequence number (inclusive)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max entries per table (default: 20)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, ...params }) => {
      try {
        const result = await sessionManager.query("getPerformanceProfile", params, sessionId);
        return jsonResult({ ...result, uiPath: buildUiDeepLink({ tab: "diagnostics" }) });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_value_history",
    {
      title: "Get Value History",
      description:
        "Find changes to one Model input or output path across retained commits. " +
        "firstMatch is the earliest commit satisfying where, independent of row order and limit. " +
        "Check completeness and undecidedCommitCount before concluding that a condition never held. " +
        "completeness.complete is true only when the recording covers the Model from its creation to the query (offline: to the export). " +
        "fromSequence and toSequence do not narrow it; with where, undecidedCommitCount counts the undecided retained commits in the range.",
      inputSchema: z.strictObject({
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        modelId: z.number().int().min(1).describe("Numeric Model instance ID"),
        path: z.string().min(1).max(512).describe("Input or output path, e.g. output.balance or input.items[0]"),
        where: z.strictObject({
          op: z.enum(["<", "<=", ">", ">=", "==", "!="]),
          value: z.union([z.string(), z.number().finite(), z.boolean(), z.null()]),
        }).optional().describe("Scalar comparison without type coercion"),
        fromSequence: z.number().int().min(0).optional().describe("Minimum sequence number (inclusive)"),
        toSequence: z.number().int().min(0).optional().describe("Maximum sequence number (inclusive)"),
        limit: z.number().int().min(1).max(2000).optional().describe("Maximum rows (default: 200)"),
        order: z.enum(["oldest", "newest"]).optional().describe("Row order (default: oldest)"),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, ...params }) => {
      try {
        return jsonResult(await sessionManager.query("getValueHistory", params, sessionId));
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "get_long_term_stats",
    {
      title: "Get Long-Term Distribution & Leak Trends (experimental)",
      description:
        "Experimental. Read accumulated multi-hour / multi-day execution distributions (count, p50, p90, p95, mean, stdDev, max, causal spike operationIds, and sub-millisecond timer quantization counts), IO wait distributions (useFuture, useResource, external operations), and managed-entity leak trends (live Models, active connections, snapshot subscribers, pending Futures, open Resources). Merges the live session with persisted disk archives in read-only mode.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session when connected)"),
        label: z.string().optional().describe("Optional persisted storage label (defaults to session label or 'default'). A label whose storage differs from the session's reads only that label's persisted archive, without the live session"),
        includePersisted: z.boolean().optional().describe("Merge read-only persisted archives written by devtools-ui (default: true)"),
        limit: z.number().int().min(1).max(515).optional().describe("Max series per category (default: 50, max: 515)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, label, includePersisted = true, limit }) => {
      try {
        const sessions = sessionManager.listSessions();
        let hasTargetSession = sessionId !== undefined || sessions.length > 0;
        if (hasTargetSession && label !== undefined) {
          // A label names a storage file; one other than the target session's reads that file alone.
          const target = sessionManager.resolveSession(sessionId);
          if (sanitizeStatsStorageKey(label) !== sanitizeStatsStorageKey(target.label)) {
            if (sessionId !== undefined) {
              throw new Error(`label '${label}' names other storage than session '${target.sessionId}' (label '${target.label ?? "default"}'); pass one of them`);
            }
            hasTargetSession = false;
          }
        }
        let sessionResult: { readonly session: { readonly label?: string }; readonly data: unknown } | undefined;
        if (hasTargetSession) {
          sessionResult = await sessionManager.query(
            "getLongTermStats",
            { ...(limit !== undefined ? { limit } : {}) },
            sessionId,
          );
        }
        const liveReport = sessionResult?.data as LongTermStatsReport | undefined;
        const effectiveLabel = label ?? sessionResult?.session.label;
        const merged = includePersisted
          ? await readPersistedLongTermStatsReadOnly({
              ...(effectiveLabel !== undefined ? { label: effectiveLabel } : {}),
              ...(options?.statsDir !== undefined ? { statsDir: options.statsDir } : {}),
              ...(liveReport !== undefined ? { liveReport } : {}),
              ...(limit !== undefined ? { queryOptions: { limit } } : {}),
            })
          : liveReport;

        if (merged === undefined) {
          return jsonResult({
            found: false,
            label: effectiveLabel ?? "default",
            message: "No active session or persisted long-term stats archive found for this label.",
            uiPath: buildUiDeepLink({ tab: "diagnostics" }),
          });
        }

        return jsonResult({
          ...(sessionResult !== undefined ? { session: sessionResult.session } : {}),
          data: merged,
          uiPath: buildUiDeepLink({ tab: "diagnostics" }),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "dispatch_signal",
    {
      title: "Dispatch Exported Signal (Opt-in)",
      description:
        "Invoke an exported Signal on a live Behavon Model with JSON-serializable arguments (mutates app state; requires allowDispatch: true on connectInspectionBridge). Rejected on offline sessions or when allowDispatch is false. JSON limits apply (no BigInt/Date/Map/Set/functions). Wraps execution with reason 'devtools-dispatch'.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional live session ID (defaults to active session)"),
        modelId: z.number().int().min(1).describe("Numeric live Model instance ID"),
        signal: z.string().min(1).describe("Exported Signal name on the Model's Port"),
        args: z
          .array(z.unknown())
          .optional()
          .describe("JSON-serializable argument array passed to the Signal (default: [])"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ sessionId, modelId, signal, args }) => {
      try {
        const result = await sessionManager.query(
          "dispatchSignal",
          {
            modelId,
            signal,
            ...(args !== undefined ? { args } : {}),
          },
          sessionId,
        );
        const opId = (result.data as { readonly operationId?: number } | undefined)?.operationId;
        return jsonResult({
          ...result,
          ...(opId !== undefined
            ? {
                uiPath: buildUiDeepLink({
                  tab: "causality",
                  modelId,
                  operationId: opId,
                  direction: "forward",
                }),
              }
            : {}),
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerTool(
    "inspect_machine",
    {
      title: "Inspect useMachine Rules & Candidates",
      description:
        "Inspect all useMachine hooks on a live Model: current term, registered rules (label, lhs, rhs, conditional), pure side-effect-free candidate matches (never executes crl condition functions), module names, and optional trace entries.",
      inputSchema: {
        sessionId: z.string().optional().describe("Optional session ID (defaults to active session)"),
        modelId: z.number().int().min(1).describe("Numeric Model instance ID"),
        hookIndex: z.number().int().min(0).optional().describe("Optional specific useMachine hook index"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionId, modelId, hookIndex }) => {
      try {
        const res = await sessionManager.query("inspectModel", { modelId }, sessionId);
        const data = res.data as {
          found?: boolean;
          live?: boolean;
          model?: { id: number; name: string; hooks?: ReadonlyArray<{ kind: string; index: number }> };
          recorded?: unknown;
        };
        if (!data?.found) {
          return jsonResult({ session: res.session, found: false, modelId });
        }
        if (!data.live || !data.model) {
          return jsonResult({
            session: res.session,
            found: true,
            live: false,
            modelId,
            machines: [],
            recorded: data.recorded,
          });
        }
        const allMachines = (data.model.hooks ?? []).filter(
          (h) => h.kind === "machine" && (hookIndex === undefined || h.index === hookIndex),
        );
        return jsonResult({
          session: res.session,
          found: true,
          live: true,
          modelId: data.model.id,
          modelName: data.model.name,
          machines: allMachines,
        });
      } catch (error: unknown) {
        return errorResult(error);
      }
    },
  );

  mcpServer.registerResource(
    "behavon-docs-overview",
    "behavon://docs/overview",
    {
      title: "Behavon Overview & Debugging Guide",
      description: "Concise reference of Behavon core primitives and recommended DevTools MCP debugging workflow.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: BEHAVON_DOCS_OVERVIEW,
        },
      ],
    }),
  );

  mcpServer.registerResource(
    "behavon-docs-hooks",
    "behavon://docs/hooks",
    {
      title: "Behavon Hook Rules & Catalog",
      description: "Mandatory Behavon Hook rules and built-in Hook catalog.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: BEHAVON_DOCS_HOOKS,
        },
      ],
    }),
  );

  mcpServer.registerPrompt(
    "diagnose-error",
    {
      title: "Diagnose Model Error",
      description: "Structured workflow to diagnose a Behavon Model terminal error or thrown Signal/Slot.",
      argsSchema: {
        sessionId: z.string().optional().describe("Optional session ID"),
        modelId: z.string().optional().describe("Optional failing Model ID"),
      },
    },
    async ({ sessionId, modelId }) => {
      const sessionHint = sessionId ? ` using sessionId="${sessionId}"` : " (start by calling list_sessions if no active session is known)";
      const targetHint = modelId
        ? `Call get_failure_context(modelId=${modelId}). It returns the error, the Model state, the last evaluations with diffs, the causal chain, surrounding events and related anomalies in one result.`
        : `Call get_failure_context to get the latest failure with its state, recent evaluations, causal chain, surrounding events and related anomalies in one result.`;
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Diagnose the Behavon runtime error${sessionHint}.`,
                `1. ${targetHint}`,
                `2. If the tool reports that the session lacks the capability (older behavon), fall back to get_diagnostics_summary, list_models (hasTerminalError=true or errorCount > 0), inspect_model and get_evaluation_reasons(outcome="error", includeDiff=true).`,
                `3. If the causal chain is cut (completeness="lower-bound" or unobservedBoundaries), call trace_causality(operationId, direction="backward") on the earliest step, and get_signals_and_transactions for thrown Signals/Slots or rolled-back Transactions.`,
                `4. Summarize the root cause, the causal chain, and concrete fix suggestions.`,
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  mcpServer.registerPrompt(
    "trace-unexpected-update",
    {
      title: "Trace Unexpected Re-evaluation",
      description: "Explain why a Behavon Model re-evaluated unexpectedly and what changed.",
      argsSchema: {
        sessionId: z.string().optional().describe("Optional session ID"),
        modelId: z.string().optional().describe("Optional Model ID"),
        operationId: z.string().optional().describe("Optional evaluation operationId"),
      },
    },
    async ({ sessionId, modelId, operationId }) => {
      const sessionHint = sessionId ? ` using sessionId="${sessionId}"` : " (start with list_sessions if needed)";
      const startStep = operationId
        ? `Start from operationId=${operationId}: call trace_causality(operationId=${operationId}, direction="backward") and get_evaluation_reasons(includeDiff=true).`
        : modelId
          ? `Call get_evaluation_reasons(modelId=${modelId}, includeDiff=true) to inspect the recent evaluations and diffs of Model #${modelId}, then call trace_causality(operationId, direction="backward") on the unexpected evaluation.`
          : `Call list_models and get_evaluation_reasons(includeDiff=true) to locate the unexpected evaluation, then call trace_causality(operationId, direction="backward").`;
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Investigate an unexpected Behavon Model re-evaluation${sessionHint}.`,
                `1. ${startStep}`,
                `2. Inspect outputDiff and inputDiff to distinguish genuine output changes from wasted commits (outputChanged=false).`,
                `3. Optionally run trace_causality(operationId, direction="forward") to check downstream impact.`,
                `4. Report the exact Local Causes, changed fields, and how to prevent redundant updates.`,
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  mcpServer.registerPrompt(
    "audit-performance",
    {
      title: "Audit Behavon Performance & Problems",
      description: "Audit slow Models, wasted evaluations, retry loops, and duplicate Signal->Slot connections.",
      argsSchema: {
        sessionId: z.string().optional().describe("Optional session ID"),
      },
    },
    async ({ sessionId }) => {
      const sessionHint = sessionId ? ` using sessionId="${sessionId}"` : " (call list_sessions first if needed)";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Run a performance and health audit on the Behavon session${sessionHint}.`,
                `1. Call get_anomalies for storms, cascades, wasted or unstable commits, slow work and growth, and get_pending_operations(onlyStalled=true) for stalled async work.`,
                `2. Call get_performance_profile to see where time goes in the current buffer, and get_long_term_stats if multi-run or long-term distributions (p50/p90/mean/stdDev/spikes), IO waits, or managed-entity leak trends were recorded; also call get_diagnostics_summary for Model rankings and duplicate connections.`,
                `3. For the top incidents, call trace_causality on their sampleOperationIds and get_evaluation_reasons(modelId, includeDiff=true) to see why Models re-evaluate.`,
                `4. Note completeness="lower-bound" or truncated=true: findings then cover only the retained window. If the new tools report a missing capability (older behavon), use get_diagnostics_summary alone.`,
                `5. Provide a prioritized list of concrete optimizations (memoization, connection deduplication, state partitioning).`,
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  const ownsSessionManager = options?.ownsSessionManager ?? true;
  return {
    mcpServer,
    sessionManager,
    async close(): Promise<void> {
      await mcpServer.close();
      if (ownsSessionManager) {
        await sessionManager.closeAll();
      }
    },
  };
}
