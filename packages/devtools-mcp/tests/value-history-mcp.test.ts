import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import Behavon, { type Model, type Signal } from "behavon";
import { createInspectionCollector, runtimeInspector } from "behavon/inspector";
import { expect, it } from "vitest";
import { assertQuerySupported } from "../src/bridge-host.js";
import { createBehavonDevToolsMcpServer, createDevToolsSessionManager } from "../src/index.js";

interface BalancePort {
  readonly debit: Signal<readonly []>;
}

const port = Behavon.createPort<BalancePort>({ debit: Behavon.SignalType() });
const Account: Model<undefined, { balance: number; owner: string }, BalancePort> = () => {
  const [balance, setBalance] = Behavon.useState(10);
  const debit = Behavon.useCallback(() => setBalance((value) => value - 20), [setBalance]);
  Behavon.useSignal(port, "debit", debit);
  Behavon.useExport(port, "debit");
  return { balance, owner: "private owner" };
};

it("returns only the selected path and finds the first match outside the row limit", async () => {
  const sessionManager = createDevToolsSessionManager();
  const { mcpServer } = createBehavonDevToolsMcpServer({ sessionManager });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "value-history-test", version: "1.0.0" });
  await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);
  const collector = createInspectionCollector();
  const account = Behavon.createModel(Account, undefined);
  try {
    const session = sessionManager.registerCollectorSession(collector, { label: "account" });
    const modelId = runtimeInspector.getModelId(account);
    account.debit();
    await Promise.resolve();
    account.debit();
    await Promise.resolve();

    const args = { sessionId: session.sessionId, modelId, path: "output.balance" };
    const result = await client.callTool({
      name: "get_value_history",
      arguments: { ...args, fromSequence: 0, where: { op: "<", value: 0 }, limit: 1, order: "newest" },
    });
    const [{ text }] = result.content as Array<{ text: string }>;
    expect(result.isError, text).not.toBe(true);
    expect(text).not.toContain("private owner");
    expect(JSON.parse(text).data).toMatchObject({
      rows: [{ previous: -10, value: -30, matches: true }],
      firstMatch: { value: -10 },
      truncated: true,
      completeness: { complete: true },
    });

    const invalid = await client.callTool({
      name: "get_value_history",
      arguments: { ...args, where: { op: "=~", value: ".*" } },
    });
    expect(invalid.isError).toBe(true);
  } finally {
    account.dispose();
    collector.disconnect();
    await client.close();
  }
});

it("requires view-defaults-v1 for getViewDefaults", () => {
  expect(() => assertQuerySupported("getViewDefaults", ["perf-profile-v1"])).toThrow(
    /does not support getViewDefaults \(no 'view-defaults-v1' capability/,
  );
  expect(() => assertQuerySupported("getViewDefaults", ["view-defaults-v1"])).not.toThrow();
});

it("rejects getValueHistory on a bridge without value-history-v1", () => {
  expect(() => assertQuerySupported("getValueHistory", ["perf-profile-v1"])).toThrow(
    /does not support getValueHistory \(no 'value-history-v1' capability/,
  );
});
