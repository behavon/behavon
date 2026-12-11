import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import Behavon from "behavon";
import {
  connectInspectionBridge,
  createInspectionCollector,
  prepareBridgeConnectUrl,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsMcpHttpServer } from "../src/index.js";

const mcpHostOnly = (mcpHostUrl: string) => {
  const expectedWireUrl = prepareBridgeConnectUrl(mcpHostUrl).connectUrl;
  return (url: string): InspectionBridgeSocket => {
    if (url !== expectedWireUrl) throw new Error("UI host is not running");
    return new WebSocket(url) as unknown as InspectionBridgeSocket;
  };
};

function parseToolJson<T = Record<string, unknown>>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  expect(result.isError).not.toBe(true);
  const first = (result.content as ReadonlyArray<{ type: string; text?: string }>)[0];
  expect(first?.type).toBe("text");
  return JSON.parse(first?.text ?? "{}") as T;
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("Phase 2: 4-stage PQC v2 remote peer (MCP ↔ MCP forward, reverse, multi-consumer, dynamic control, 426 guard)", () => {
  it("runs full 4-stage forward (B→A) and dynamic reverse (A→B) switch without dropping live Behavon or MCP sessions", async () => {
    const peerToken = "pqc-peer-secret-1234";

    // Machine A (Host: Behavon runtime side)
    const machineA = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "machine-a-local-tok",
      peer: {
        mode: "host-listen",
        listenHost: "127.0.0.1",
        listenPort: 0,
        peerToken,
        label: "machine-a",
      },
    });
    const startedA = await machineA.start();
    const peerStatusA = machineA.getPeerStatus();
    expect(peerStatusA.state).toBe("listening");
    expect(peerStatusA.listenUrl).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/peer$/);

    // E21: Plain HTTP request to external peer port must be rejected with 426 Upgrade Required
    const plainHttpPeerRes = await fetch(`http://127.0.0.1:${peerStatusA.listenPort}/mcp`, {
      method: "POST",
      body: "{}",
    });
    expect(plainHttpPeerRes.status).toBe(426);

    // Connect a live Behavon app to Machine A's local 127.0.0.1 WS bridge
    const RemoteOrderModel = () => {
      const [status] = Behavon.useState("confirmed-on-A");
      return status;
    };
    const model = Behavon.createModel(RemoteOrderModel, undefined);
    const bridge = connectInspectionBridge({
      mcpHostUrl: startedA.bridgeUrl!,
      uiHostUrl: undefined,
      sessionLabel: "app-on-machine-a",
      createSocket: mcpHostOnly(startedA.bridgeUrl!),
    });

    // Machine B (Consumer: Developer PC / AI Agent side) — forward B → A
    const machineB = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "machine-b-local-tok",
      peer: {
        mode: "consumer-connect",
        remoteUrl: peerStatusA.listenUrl!,
        peerToken,
        label: "machine-b",
      },
    });
    const startedB = await machineB.start();

    // Second Consumer (C) simultaneously connecting to the same Host A (E26: multi-consumer)
    const machineC = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "machine-c-local-tok",
      peer: {
        mode: "consumer-connect",
        remoteUrl: peerStatusA.listenUrl!,
        peerToken,
        label: "machine-c",
      },
    });
    await machineC.start();

    const mcpClientB = new Client({ name: "agent-on-b", version: "1.0.0" });
    const transportB = new StreamableHTTPClientTransport(new URL(startedB.httpUrl), {
      requestInit: { headers: { Authorization: `Bearer ${startedB.token}` } },
    });

    try {
      await waitForCondition(() =>
        machineB.sessionManager.listSessions().some((s) => s.label === "app-on-machine-a" && s.remote !== undefined),
      );
      await waitForCondition(() =>
        machineC.sessionManager.listSessions().some((s) => s.label === "app-on-machine-a" && s.remote !== undefined),
      );

      // Connect local AI agent to Machine B's local /mcp HTTP endpoint
      await mcpClientB.connect(transportB);

      const sessionsOnB = parseToolJson<{
        sessionCount: number;
        sessions: Array<{ sessionId: string; kind: string; label?: string; remote?: { peerLabel?: string } }>;
      }>(await mcpClientB.callTool({ name: "list_sessions", arguments: {} }));
      expect(sessionsOnB.sessionCount).toBe(1);
      expect(sessionsOnB.sessions[0]?.kind).toBe("live");
      expect(sessionsOnB.sessions[0]?.remote?.peerLabel).toBe("machine-a");

      const modelsOnB = parseToolJson<{ data: { models: Array<{ name: string }> } }>(
        await mcpClientB.callTool({ name: "list_models", arguments: {} }),
      );
      expect(modelsOnB.data.models.some((m) => m.name === "RemoteOrderModel")).toBe(true);

      const remoteId = sessionsOnB.sessions[0]!.sessionId;
      await expect(machineB.sessionManager.query("control", {
        action: "start", expectedRevision: 0, allowPeerControl: true,
      }, remoteId)).rejects.toThrow(/read-only/);
      expect(machineB.sessionManager.closeSession(remoteId)).toBe(false);
      expect(bridge.collector.connected).toBe(false);
      const writable = connectInspectionBridge({
        mcpHostUrl: startedA.bridgeUrl!, sessionLabel: "peer-write",
        allowPeerControl: true, createSocket: mcpHostOnly(startedA.bridgeUrl!),
      });
      try {
        const find = () => machineB.sessionManager.listSessions().find((s) => s.label === "peer-write");
        await waitForCondition(() => find()?.capabilities?.includes("peer-control-v1") === true);
        await machineB.sessionManager.query("control", { action: "start", expectedRevision: 0 }, find()!.sessionId);
        expect(writable.collector.connected).toBe(true);
        expect(bridge.collector.connected).toBe(false);
      } finally {
        writable.close();
      }

      // E20: Dynamic peer switch to REVERSE (A → B) via POST /api/peer/config WITHOUT restarting servers
      const bBase = `http://127.0.0.1:${startedB.port}`;
      const aBase = `http://127.0.0.1:${startedA.port}`;

      const switchBRes = await fetch(`${bBase}/api/peer/config`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${startedB.token}`,
        },
        body: JSON.stringify({
          mode: "consumer-listen",
          listenHost: "127.0.0.1",
          listenPort: 0,
          peerToken,
          label: "machine-b-rev",
        }),
      });
      expect(switchBRes.status).toBe(200);
      const switchBJson = (await switchBRes.json()) as { ok: boolean; result: { listenUrl: string } };
      expect(switchBJson.ok).toBe(true);

      const switchARes = await fetch(`${aBase}/api/peer/config`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${startedA.token}`,
        },
        body: JSON.stringify({
          mode: "host-reverse",
          remoteUrl: switchBJson.result.listenUrl,
          peerToken,
          label: "machine-a-rev",
        }),
      });
      expect(switchARes.status).toBe(200);

      await waitForCondition(() =>
        machineB.sessionManager.listSessions().some((s) => s.remote?.peerLabel === "machine-a-rev"),
      );

      // Existing MCP HTTP session on B and live Behavon app on A both stayed alive across the dynamic switch!
      const modelsAfterReverse = parseToolJson<{ data: { models: Array<{ name: string }> } }>(
        await mcpClientB.callTool({ name: "list_models", arguments: {} }),
      );
      expect(modelsAfterReverse.data.models.some((m) => m.name === "RemoteOrderModel")).toBe(true);

      // E29: Dynamic POST /api/peer/config EADDRINUSE failure must return 409 and preserve existing peer!
      const busyServer = http.createServer();
      await new Promise<void>((resolve) => busyServer.listen(0, "127.0.0.1", () => resolve()));
      const busyPort = (busyServer.address() as AddressInfo).port;
      try {
        const failRes = await fetch(`${bBase}/api/peer/config`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${startedB.token}`,
          },
          body: JSON.stringify({
            mode: "consumer-listen",
            listenHost: "127.0.0.1",
            listenPort: busyPort,
            peerToken,
          }),
        });
        expect(failRes.status).toBe(409);
      } finally {
        await new Promise<void>((resolve) => busyServer.close(() => resolve()));
      }
    } finally {
      await mcpClientB.close().catch(() => {});
      bridge.close();
      model.dispose();
      await machineC.stop();
      await machineB.stop();
      await machineA.stop();
    }
  });

  it("BUG-227: a control of an in-process session reaches the session list of a remote consumer", async () => {
    const peerToken = "pqc-peer-secret-1234";
    const host = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "host-local-tok",
      peer: { mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken },
    });
    await host.start();
    const consumer = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "consumer-local-tok",
      peer: { mode: "consumer-connect", remoteUrl: host.getPeerStatus().listenUrl!, peerToken },
    });
    const collector = createInspectionCollector();
    try {
      await consumer.start();
      collector.connect();
      const local = host.sessionManager.registerCollectorSession(collector, {
        label: "in-process-app",
        allowPeerControl: true,
      });
      const listed = () => consumer.sessionManager.listSessions().find((s) => s.label === "in-process-app");
      await waitForCondition(() => listed()?.status?.recording?.state === "recording");

      await host.sessionManager.query("control", {
        action: "pause", expectedRevision: collector.recording!.revision,
      }, local.sessionId);
      await waitForCondition(() => listed()?.status?.recording?.state === "paused");
      const paused = listed()!;
      expect(paused.status!.recording!.revision).toBe(collector.recording!.revision);

      await consumer.sessionManager.query("control", {
        action: "resume", expectedRevision: paused.status!.recording!.revision,
      }, paused.sessionId);
      await waitForCondition(() => listed()?.status?.recording?.state === "recording");
      expect(listed()!.status!.recording!.revision).toBe(collector.recording!.revision);
    } finally {
      collector.disconnect();
      await consumer.stop();
      await host.stop();
    }
  }, 30_000);

  it("BUG-117: a pre-auth client sending an oversized protocol is closed with 1008", async () => {
    const machine = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "machine-local-tok",
      peer: {
        mode: "host-listen",
        listenHost: "127.0.0.1",
        listenPort: 0,
        peerToken: "pqc-peer-secret-1234",
      },
    });
    await machine.start();
    const client = new WebSocket(machine.getPeerStatus().listenUrl!);
    try {
      const closed = new Promise<{ readonly code: number; readonly reason: string }>((resolve) => {
        client.addEventListener("close", (event) => resolve({ code: event.code, reason: event.reason }));
      });
      await new Promise<void>((resolve, reject) => {
        client.addEventListener("open", () => resolve());
        client.addEventListener("error", () => reject(new Error("peer socket failed to open")));
      });
      client.send(JSON.stringify({ protocol: "x".repeat(200) }));

      const result = await Promise.race([
        closed,
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3000)),
      ]);
      expect(result?.code).toBe(1008);
      expect(new TextEncoder().encode(result?.reason ?? "").length).toBeLessThanOrEqual(123);
    } finally {
      client.close();
      await machine.stop();
    }
  });
});
