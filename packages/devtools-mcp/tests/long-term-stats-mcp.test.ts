import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  createInspectionCollector,
  recordExternalEvent,
  type LongTermStatsReport,
} from "behavon/inspector";
import { createBehavonDevToolsMcpServer, createDevToolsSessionManager } from "../src/index.js";
import { assertQuerySupported } from "../src/bridge-host.js";

function toolJson<T>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  expect(result.isError).not.toBe(true);
  const first = (result.content as ReadonlyArray<{ type: string; text?: string }>)[0];
  return JSON.parse(first?.text ?? "{}") as T;
}

describe("MCP long-term stats tools & read-only disk merge (FEAT-031)", () => {
  it("controls live long-term recording and merges read-only persisted archives without writing files", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-mcp-"));
    const sessionManager = createDevToolsSessionManager();
    const { mcpServer } = createBehavonDevToolsMcpServer({ sessionManager, statsDir: tmpDir });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "lt-mcp-test", version: "1.0.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    // Seed a persisted archive written earlier by devtools-ui (plus a corrupt trailing crash line)
    const archivedCollector = createInspectionCollector();
    archivedCollector.startLongTermStats();
    recordExternalEvent({
      source: "db",
      externalId: "hist-1",
      eventKind: "query",
      label: "SELECT inventory",
      status: "completed",
      durationMs: 18,
    });
    const archivedReport = archivedCollector.getLongTermStats();
    archivedCollector.disconnect();

    await writeFile(
      path.join(tmpDir, "warehouse.jsonl"),
      `${JSON.stringify({
        kind: "run-snapshot",
        runId: archivedReport.status.runId,
        recordedAtWallMs: Date.now() - 60_000,
        report: archivedReport,
      })}\n{"corrupt":\n`,
      "utf8",
    );

    const liveCollector = createInspectionCollector();
    try {
      // 1. Query persisted archive BEFORE any live session connects
      const persistedOnly = toolJson<{ data: LongTermStatsReport; uiPath: string }>(
        await client.callTool({ name: "get_long_term_stats", arguments: { label: "warehouse" } }),
      );
      expect(persistedOnly.uiPath).toBe("?tab=diagnostics");
      expect(persistedOnly.data.io[0]?.waitMs.count).toBe(1);
      expect(persistedOnly.data.persisted?.corruptLineCount).toBe(1);

      // 2. Register live session with matching label and record new samples via control_recording
      const session = sessionManager.registerCollectorSession(liveCollector, { label: "warehouse" });
      sessionManager.setActiveSession(session.sessionId);

      const started = toolJson<{ data: { longTermStatsActive: boolean } }>(
        await client.callTool({
          name: "control_recording",
          arguments: { action: "startLongTermStats", lightweightCapture: true },
        }),
      );
      expect(started.data.longTermStatsActive).toBe(true);

      recordExternalEvent({
        source: "db",
        externalId: "live-2",
        eventKind: "query",
        label: "SELECT inventory",
        status: "completed",
        durationMs: 92,
      });

      const merged = toolJson<{ data: LongTermStatsReport }>(
        await client.callTool({ name: "get_long_term_stats", arguments: {} }),
      );
      expect(merged.data.mergedRunCount).toBe(2);
      const inv = merged.data.io.find((i) => i.targetLabel === "[db] SELECT inventory")!;
      expect(inv.waitMs.count).toBe(2);
      expect(inv.waitMs.maxMs).toBe(92);

      const stopped = toolJson<{ data: { longTermStatsActive: boolean } }>(
        await client.callTool({ name: "control_recording", arguments: { action: "stopLongTermStats" } }),
      );
      expect(stopped.data.longTermStatsActive).toBe(false);
    } finally {
      liveCollector.disconnect();
      await client.close();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-155: a label other than the session's reads only that label's archive", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-mcp-"));
    const sessionManager = createDevToolsSessionManager();
    const { mcpServer } = createBehavonDevToolsMcpServer({ sessionManager, statsDir: tmpDir });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "lt-mcp-test", version: "1.0.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);
    const archive = async (file: string, label: string) => {
      const collector = createInspectionCollector();
      collector.startLongTermStats();
      recordExternalEvent({ source: "db", externalId: file, eventKind: "query", label, status: "completed", durationMs: 5 });
      const report = collector.getLongTermStats();
      collector.disconnect();
      await writeFile(
        path.join(tmpDir, file),
        `${JSON.stringify({ kind: "run-snapshot", runId: report.status.runId, recordedAtWallMs: Date.now() - 60_000, report })}\n`,
        "utf8",
      );
    };
    await archive("other.jsonl", "ARCHIVED-OTHER");
    await archive("warehouse.jsonl", "ARCHIVED-WAREHOUSE");
    const liveCollector = createInspectionCollector();
    try {
      const session = sessionManager.registerCollectorSession(liveCollector, { label: "warehouse" });
      sessionManager.setActiveSession(session.sessionId);
      liveCollector.startLongTermStats();
      recordExternalEvent({ source: "db", externalId: "live", eventKind: "query", label: "LIVE", status: "completed", durationMs: 7 });

      const other = toolJson<{ session?: unknown; data: LongTermStatsReport }>(
        await client.callTool({ name: "get_long_term_stats", arguments: { label: "other" } }),
      );
      expect(other.session).toBeUndefined();
      expect(other.data.io.map((i) => i.targetLabel)).toEqual(["[db] ARCHIVED-OTHER"]);

      const same = toolJson<{ session?: { sessionId: string }; data: LongTermStatsReport }>(
        await client.callTool({ name: "get_long_term_stats", arguments: { label: "warehouse" } }),
      );
      expect(same.session?.sessionId).toBe(session.sessionId);
      expect(same.data.io.map((i) => i.targetLabel).sort()).toEqual(["[db] ARCHIVED-WAREHOUSE", "[db] LIVE"]);

      const conflict = await client.callTool({
        name: "get_long_term_stats",
        arguments: { sessionId: session.sessionId, label: "other" },
      });
      expect(conflict.isError).toBe(true);
    } finally {
      liveCollector.disconnect();
      await client.close();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects getLongTermStats on an older bridge lacking long-term-stats-v1 capability", () => {
    expect(() => assertQuerySupported("getLongTermStats", ["perf-profile-v1"])).toThrow(
      /does not support getLongTermStats \(no 'long-term-stats-v1' capability/,
    );
  });
});
