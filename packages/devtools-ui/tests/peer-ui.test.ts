// @vitest-environment node
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import {
  connectInspectionBridge,
  prepareBridgeConnectUrl,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsUiServer } from "../src/server/bridge-server.js";

const uiHostOnly = (uiHostUrl: string) => {
  const expectedWireUrl = prepareBridgeConnectUrl(uiHostUrl).connectUrl;
  return (url: string): InspectionBridgeSocket => {
    if (url !== expectedWireUrl) throw new Error("MCP host is not running");
    return new WebSocket(url) as unknown as InspectionBridgeSocket;
  };
};

async function waitForCondition(predicate: () => boolean, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("Phase 2: devtools-ui PQC v2 remote peer (ui ↔ ui, kind preserved, 426 guard, dynamic /api/peer/config)", () => {
  it("forwards live Behavon session from Machine A UI to Machine B UI with kind='live' and remote metadata", async () => {
    const peerToken = "ui-peer-secret-1234";

    const serverA = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
      serveStatic: false,
      token: "ui-local-a-token",
      peer: {
        mode: "host-listen",
        listenHost: "127.0.0.1",
        listenPort: 0,
        peerToken,
        label: "ui-machine-a",
      },
    });
    const startedA = await serverA.start();
    const peerStatusA = serverA.getPeerStatus();
    expect(peerStatusA.state).toBe("listening");

    // E21: Plain HTTP to peer port must return 426 Upgrade Required
    const blockedRes = await fetch(`http://127.0.0.1:${peerStatusA.listenPort}/api/sessions`);
    expect(blockedRes.status).toBe(426);

    const UiRemoteModel = () => {
      const [msg] = Behavon.useState("hello-from-A");
      return msg;
    };
    const model = Behavon.createModel(UiRemoteModel, undefined);
    const bridge = connectInspectionBridge({
      uiHostUrl: startedA.bridgeUrls[0]!,
      mcpHostUrl: undefined,
      sessionLabel: "ui-app-on-a",
      createSocket: uiHostOnly(startedA.bridgeUrls[0]!),
    });

    const serverB = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
      serveStatic: false,
      token: "ui-local-b-token",
    });
    const startedB = await serverB.start();

    try {
      // Dynamic peer activation via local POST /api/peer/config (E20)
      const cfgRes = await fetch(`${startedB.httpUrl}/api/peer/config`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serverB.token}`,
        },
        body: JSON.stringify({
          mode: "consumer-connect",
          remoteUrl: peerStatusA.listenUrl!,
          peerToken,
          label: "ui-machine-b",
        }),
      });
      expect(cfgRes.status).toBe(200);

      await waitForCondition(() =>
        serverB.listSessions().sessions.some((s) => s.label === "ui-app-on-a" && s.remote !== undefined),
      );

      // GET /api/sessions on B returns remote session with kind === "live" preserved (App.tsx compatibility)
      const sessionsRes = await fetch(`${startedB.httpUrl}/api/sessions`, {
        headers: { Authorization: `Bearer ${serverB.token}` },
      });
      expect(sessionsRes.status).toBe(200);
      const sessionsJson = (await sessionsRes.json()) as {
        sessions: Array<{ sessionId: string; kind: string; remote?: { peerLabel?: string } }>;
      };
      const remoteSession = sessionsJson.sessions.find((s) => s.remote?.peerLabel === "ui-machine-a");
      expect(remoteSession).toBeDefined();
      expect(remoteSession!.kind).toBe("live");

      // Query listModels on B transparently routes over PQC v2 to A
      const queryRes = await fetch(`${startedB.httpUrl}/api/query`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serverB.token}`,
        },
        body: JSON.stringify({ sessionId: remoteSession!.sessionId, method: "listModels", params: {} }),
      });
      expect(queryRes.status).toBe(200);
      const queryJson = (await queryRes.json()) as {
        ok: boolean;
        result: { data: { models: Array<{ name: string }> } };
      };
      expect(queryJson.ok).toBe(true);
      expect(queryJson.result.data.models.some((m) => m.name === "UiRemoteModel")).toBe(true);

      const sid = remoteSession!.sessionId;
      for (const action of ["start", "clear", "configure"]) {
        await expect(serverB.query("control", {
          action, expectedRevision: 0, confirmClear: true, allowPeerControl: true,
        }, sid)).rejects.toThrow(/read-only/);
      }
      await expect(serverB.query("dispatchSignal", {}, sid)).rejects.toThrow(/read-only/);
      await expect(serverB.query("inspectObject", { objectId: 1, evaluateGetterKey: "name" }, sid))
        .rejects.toThrow(/read-only/);
      expect(serverB.closeSession(sid)).toBe(false);
      expect(bridge.collector.connected).toBe(false);
      const writable = connectInspectionBridge({
        uiHostUrl: startedA.bridgeUrls[0]!, sessionLabel: "peer-write",
        allowPeerControl: true, createSocket: uiHostOnly(startedA.bridgeUrls[0]!),
      });
      try {
        const find = () => serverB.listSessions().sessions.find((s) => s.label === "peer-write");
        await waitForCondition(() => find()?.capabilities?.includes("peer-control-v1") === true);
        const id = find()!.sessionId;
        await serverB.query("control", { action: "start", expectedRevision: 0 }, id);
        expect(writable.collector.connected).toBe(true);
        expect(bridge.collector.connected).toBe(false);
        await expect(serverB.query("dispatchSignal", {}, id)).rejects.toThrow();
        await serverB.query("control", { action: "stop", expectedRevision: 1 }, id);
        expect(writable.collector.connected).toBe(false);
      } finally {
        writable.close();
      }

      // GET /api/peer/status reports connected
      const statusRes = await fetch(`${startedB.httpUrl}/api/peer/status`, {
        headers: { Authorization: `Bearer ${serverB.token}` },
      });
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { ok: boolean; result: { state: string } };
      expect(statusJson.result.state).toBe("connected");
    } finally {
      bridge.close();
      model.dispose();
      await serverB.stop();
      await serverA.stop();
    }
  });
});
