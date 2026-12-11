import type { InspectionBridgeSessionStatus } from "behavon/inspector";
import type { DevToolsClientAdapter } from "../api/devtools-client.js";
import { buildDeepLinkUrl, parseDeepLinkParams } from "./ui-persistence.js";

export interface ReportNotes {
  readonly steps: string;
  readonly expected: string;
  readonly actual: string;
}

function locationOf(url: string) {
  const params = parseDeepLinkParams(new URL(url, "https://local.invalid").search);
  if (!params.tab) throw new Error("Invalid report location");
  // Rebuild only Inspector coordinates. Never include the host, userinfo or token fragment.
  const safe = buildDeepLinkUrl(params, "https://local.invalid");
  return new URL(safe).search;
}

export async function createIssueReport(
  adapter: DevToolsClientAdapter,
  sessionId: string,
  url: string,
  notes: ReportNotes,
  attach: boolean,
) {
  const location = locationOf(url);
  const { bridgeId, eventSequence } = parseDeepLinkParams(location);
  const current = await adapter.query<InspectionBridgeSessionStatus>(sessionId, "ping", {});
  if (bridgeId && current.bridgeId !== bridgeId) {
    throw new Error("Session changed. Refresh before exporting.");
  }
  const session = attach ? await adapter.exportCurrentSession(sessionId) : undefined;
  const status = session ?? current;
  let event: "unselected" | "retained" | "missing" = "unselected";
  if (eventSequence !== undefined) {
    const found = session
      ? session.events.some((e) => e.sequence === eventSequence)
      : (await adapter.query<{ totalMatching: number }>(sessionId, "getEvents", {
          fromSequence: eventSequence, toSequence: eventSequence, limit: 1, includeIntervals: false,
        })).totalMatching > 0;
    event = found ? "retained" : "missing";
  }
  const { build, recording } = status;
  const qaReport = {
    format: "behavon-issue-v1", createdAt: Date.now(), location, event,
    steps: notes.steps, expected: notes.expected, actual: notes.actual,
    retainedEvents: session?.events.length ?? current.bufferedEventCount,
    build: build ? { mode: build.mode, version: build.version, appVersion: build.appVersion, appCommit: build.appCommit } : null,
    recording: recording ? {
      state: recording.state, interval: recording.interval, revision: recording.revision,
      includeValues: recording.includeValues, clearedAt: recording.clearedAt,
    } : null,
  };
  // With an explicit attachment, keep the standard session envelope for offline readers.
  return { ...session, qaReport };
}

export type IssueReport = Awaited<ReturnType<typeof createIssueReport>>["qaReport"];

export function readIssueReport(input: unknown): IssueReport | undefined {
  if (!input || typeof input !== "object" || !("qaReport" in input)) return;
  const report = input.qaReport as IssueReport;
  if (!report || report.format !== "behavon-issue-v1" ||
      typeof report.location !== "string" || !report.location.startsWith("?") ||
      ![report.steps, report.expected, report.actual].every((v) => typeof v === "string") ||
      !["retained", "missing", "unselected"].includes(report.event) ||
      !Number.isFinite(report.createdAt) ||
      (report.build !== null && typeof report.build !== "object") ||
      (report.recording !== null && typeof report.recording !== "object")) {
    throw new Error("Invalid QA report");
  }
  return { ...report, location: locationOf(report.location) };
}
