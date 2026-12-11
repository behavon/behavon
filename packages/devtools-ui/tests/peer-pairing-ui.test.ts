// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import Behavon from "behavon";
import {
  computePeerPairingSas,
  connectInspectionBridge,
  prepareBridgeConnectUrl,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsUiServer, type DevToolsUiServer } from "../src/server/bridge-server.js";

async function waitForCondition(predicate: () => boolean, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const servers: DevToolsUiServer[] = [];
const cleanups: Array<() => void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const server of servers.splice(0)) await server.stop().catch(() => undefined);
});

async function post(httpUrl: string, token: string, path: string, body: unknown): Promise<Response> {
  return fetch(`${httpUrl}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("FEAT-025: peer pairing (UI server)", () => {
  it("pairs a token-less listener with a connecting UI over the HTTP API, then forwards live sessions", async () => {
    const paired: string[] = [];
    const host = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
      serveStatic: false,
      token: "ui-pair-host-token",
      onPeerTokenPaired: (token) => {
        paired.push(token);
      },
    });
    servers.push(host);
    const startedHost = await host.start();
    await host.configurePeer({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: "" });

    const wire = prepareBridgeConnectUrl(startedHost.bridgeUrls[0]!).connectUrl;
    const model = Behavon.createModel(() => Behavon.useState("paired-ui")[0], undefined);
    const bridge = connectInspectionBridge({
      uiHostUrl: startedHost.bridgeUrls[0]!,
      mcpHostUrl: undefined,
      sessionLabel: "app-on-ui-host",
      createSocket: (url: string): InspectionBridgeSocket => {
        if (url !== wire) throw new Error("MCP host is not running");
        return new WebSocket(url) as unknown as InspectionBridgeSocket;
      },
    });
    cleanups.push(() => {
      bridge.close();
      model.dispose();
    });

    const startRes = await post(startedHost.httpUrl, host.token, "/api/peer/pair/start", {});
    expect(startRes.status).toBe(200);
    const { result: offer } = (await startRes.json()) as { result: { pairingUri: string } };

    const consumer = createDevToolsUiServer({ host: "127.0.0.1", port: 0, serveStatic: false, token: "ui-pair-consumer" });
    servers.push(consumer);
    const startedConsumer = await consumer.start();
    const acceptRes = await post(startedConsumer.httpUrl, consumer.token, "/api/peer/pair/accept", {
      pairingUri: offer.pairingUri,
      role: "consumer",
    });
    expect(acceptRes.status).toBe(200);
    const { result } = (await acceptRes.json()) as { result: { sas: string; peerToken: string } };

    expect(paired).toEqual([result.peerToken]);
    expect(result.sas).toBe(computePeerPairingSas(result.peerToken));
    expect(host.getPeerStatus().pairing).toMatchObject({ state: "paired", sas: result.sas });
    expect(consumer.getPeerStatus().mode).toBe("consumer-connect");
    await waitForCondition(() =>
      consumer.listSessions().sessions.some((s) => s.label === "app-on-ui-host" && s.remote !== undefined),
    );

    const reuse = await post(startedConsumer.httpUrl, consumer.token, "/api/peer/pair/accept", {
      pairingUri: offer.pairingUri,
      role: "consumer",
    });
    expect(reuse.status).toBe(400);
  });

  it("refuses pairing routes without the API token", async () => {
    const server = createDevToolsUiServer({ host: "127.0.0.1", port: 0, serveStatic: false, token: "ui-pair-auth" });
    servers.push(server);
    const started = await server.start();
    const res = await fetch(`${started.httpUrl}/api/peer/pair/start`, { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });
});
