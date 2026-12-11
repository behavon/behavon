import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import Behavon, { type Model, type Signal } from "behavon";
import { createInspectionCollector, inspectionQueryCapabilities, runtimeInspector } from "behavon/inspector";
import { createBehavonDevToolsMcpServer, createDevToolsSessionManager } from "../src/index.js";
import { assertQuerySupported } from "../src/bridge-host.js";

interface BumpPort {
  readonly bump: Signal<readonly []>;
}
const bumpPort = Behavon.createPort<BumpPort>({ bump: Behavon.SignalType() });

const Fragile: Model<undefined, number, BumpPort> = () => {
  const [count, setCount] = Behavon.useState(0);
  if (count === 2) throw new Error("count reached 2");
  const bump = Behavon.useCallback(() => setCount((value) => value + 1), [setCount]);
  Behavon.useSignal(bumpPort, "bump", bump);
  Behavon.useExport(bumpPort, "bump");
  return count;
};

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

function toolJson<T>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  expect(result.isError).not.toBe(true);
  const first = (result.content as ReadonlyArray<{ type: string; text?: string }>)[0];
  return JSON.parse(first?.text ?? "{}") as T;
}

function toolError(result: Awaited<ReturnType<Client["callTool"]>>): string {
  expect(result.isError).toBe(true);
  return (result.content as ReadonlyArray<{ text?: string }>)[0]?.text ?? "";
}

describe("experimental diagnostics tools", () => {
  it("answers get_anomalies, get_pending_operations, get_failure_context and get_performance_profile on a session", async () => {
    const sessionManager = createDevToolsSessionManager();
    const { mcpServer } = createBehavonDevToolsMcpServer({ sessionManager });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "diagnostics-test", version: "1.0.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    const collector = createInspectionCollector();
    const fragile = Behavon.createModel(Fragile, undefined);
    const modelId = runtimeInspector.getModelId(fragile) as number;
    const originalEmit = process.emit;
    process.emit = ((event: string | symbol, ...args: unknown[]) =>
      event === "uncaughtException" ? true : Reflect.apply(originalEmit, process, [event, ...args])) as typeof process.emit;
    try {
      const session = sessionManager.registerCollectorSession(collector, { label: "diagnostics" });
      sessionManager.setActiveSession(session.sessionId);
      expect(session.capabilities).toEqual(expect.arrayContaining([...inspectionQueryCapabilities]));

      fragile.bump();
      await settle();
      fragile.bump();
      await settle();

      const tools = new Set((await client.listTools()).tools.map((tool) => tool.name));
      for (const name of ["get_anomalies", "get_pending_operations", "get_failure_context", "get_performance_profile"]) {
        expect(tools.has(name)).toBe(true);
      }

      const anomalies = toolJson<{ data: { incidents: unknown[] }; uiPath: string }>(
        await client.callTool({ name: "get_anomalies", arguments: { minSeverity: "info" } }),
      );
      expect(Array.isArray(anomalies.data.incidents)).toBe(true);
      expect(anomalies.uiPath).toBe("?tab=diagnostics");
      expect(toolError(await client.callTool({ name: "get_anomalies", arguments: { minSeverity: "loud" } }))).toMatch(
        /minSeverity/,
      );

      const pending = toolJson<{ data: { operations: unknown[] } }>(
        await client.callTool({ name: "get_pending_operations", arguments: { onlyStalled: true } }),
      );
      expect(pending.data.operations).toEqual([]);

      const failure = toolJson<{
        data: { totalFailures: number; contexts: Array<{ failure: { kind: string }; markdownBrief: string }> };
        uiPath: string;
      }>(await client.callTool({ name: "get_failure_context", arguments: { modelId, limit: 2 } }));
      expect(failure.data.totalFailures).toBe(2);
      expect(failure.data.contexts[1]!.failure.kind).toBe("evaluation-error");
      expect(failure.data.contexts[1]!.markdownBrief).toContain("count reached 2");
      expect(failure.uiPath).toBe(`?tab=diagnostics&model=${modelId}`);

      const profile = toolJson<{ data: { flush: { flushMs: { count: number } } } }>(
        await client.callTool({ name: "get_performance_profile", arguments: {} }),
      );
      expect(profile.data.flush.flushMs.count).toBeGreaterThan(0);

      const status = toolJson<{ data: { trackDisposedAccess: boolean } }>(
        await client.callTool({ name: "control_recording", arguments: { action: "configure", trackDisposedAccess: true } }),
      );
      expect(status.data.trackDisposedAccess).toBe(true);

      // The debugging skill shipped with behavon names only tools this server registers.
      const skill = readFileSync(new URL("../../../skills/behavon-debugging/SKILL.md", import.meta.url), "utf8");
      const skillTools = [...skill.matchAll(/`([a-z]+_[a-z_]+)`/g)].map((match) => match[1]!);
      expect(skillTools.length).toBeGreaterThan(5);
      for (const name of skillTools) expect(tools.has(name), name).toBe(true);

      const prompt = await client.getPrompt({ name: "diagnose-error", arguments: {} });
      expect(JSON.stringify(prompt.messages)).toContain("get_failure_context");
      const audit = await client.getPrompt({ name: "audit-performance", arguments: {} });
      expect(JSON.stringify(audit.messages)).toContain("get_anomalies");
    } finally {
      process.emit = originalEmit;
      collector.disconnect();
      await client.close();
    }
  });

  it("refuses the new queries on a bridge that did not advertise their capability", () => {
    expect(() => assertQuerySupported("getAnomalies", ["live-handles"])).toThrow(
      /does not support getAnomalies \(no 'anomalies-v1' capability.*get_diagnostics_summary/,
    );
    expect(() => assertQuerySupported("getFailureContext", undefined)).toThrow(/failure-context-v1/);
    expect(() => assertQuerySupported("getPerformanceProfile", ["perf-profile-v1"])).not.toThrow();
    expect(() => assertQuerySupported("getDiagnosticsSummary", undefined)).not.toThrow();
  });
});
