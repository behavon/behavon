import type {
  ExportedInspectionSession,
  InspectionBridgeProtocolMismatch,
  InspectionBridgeQueryMethod,
  InspectionBridgeSessionStatus,
  PeerSessionRemoteMeta,
} from "behavon/inspector";

export interface UiSessionInfo {
  readonly sessionId: string;
  readonly kind: "live" | "offline" | "in-process";
  readonly runtimeId: string;
  readonly label?: string;
  readonly connected: boolean;
  readonly createdAt: number;
  readonly status?: InspectionBridgeSessionStatus;
  readonly capabilities?: readonly string[];
  /** Set when the connected Behavon speaks another bridge protocol version; its queries then fail. */
  readonly protocolMismatch?: InspectionBridgeProtocolMismatch;
  /** Present when this session is proxied from a remote DevTools peer over PQC v2. */
  readonly remote?: PeerSessionRemoteMeta;
}

export interface UiSessionsListResponse {
  readonly ok: true;
  readonly bridgeUrls: readonly string[];
  readonly activeSessionId: string | null;
  readonly sessions: readonly UiSessionInfo[];
}

export interface UiQueryRequest {
  readonly sessionId?: string;
  readonly method: InspectionBridgeQueryMethod;
  readonly params?: Readonly<Record<string, unknown>>;
}

export type UiApiResponse<Result> =
  | { readonly ok: true; readonly result: Result }
  | { readonly ok: false; readonly error: string };

export interface UiLoadOfflineRequest {
  readonly session: ExportedInspectionSession;
  readonly label?: string;
}
