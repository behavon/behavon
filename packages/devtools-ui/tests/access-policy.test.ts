import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { prepareBridgeConnectUrl } from "behavon/inspector";
import { createDevToolsUiServer, type DevToolsUiServer } from "../src/server/index.js";

interface RawResponse {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
}

function rawRequest(
  baseUrl: string,
  options: { readonly method?: string; readonly path: string; readonly headers?: Readonly<Record<string, string>> },
): Promise<RawResponse> {
  const url = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: url.hostname, port: url.port, method: options.method ?? "GET", path: options.path, headers: options.headers },
      (res) => {
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function openSocket(url: string): Promise<"open" | number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once("open", () => {
      socket.close();
      resolve("open");
    });
    socket.once("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
      socket.terminate();
    });
    socket.once("error", (error) => {
      if (socket.readyState !== WebSocket.CLOSED) reject(error);
    });
  });
}

describe("DevTools UI server access policy", () => {
  let server: DevToolsUiServer;
  let httpUrl = "";
  let bridgeUrl = "";
  let port = "";

  beforeAll(async () => {
    server = createDevToolsUiServer({ port: 0 });
    const started = await server.start();
    httpUrl = started.httpUrl;
    bridgeUrl = started.bridgeUrls[0]!;
    port = new URL(httpUrl).port;
  });

  afterAll(async () => {
    await server.stop();
  });

  it("requires a valid API token on /api/* and sends no CORS permission", async () => {
    const unauth = await rawRequest(httpUrl, { path: "/api/sessions" });
    expect(unauth.status).toBe(401);
    expect(unauth.headers["access-control-allow-origin"]).toBeUndefined();

    const wrongToken = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(wrongToken.status).toBe(401);

    const validBearer = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: { Authorization: `Bearer ${server.token}` },
    });
    expect(validBearer.status).toBe(200);
    expect(validBearer.headers["access-control-allow-origin"]).toBeUndefined();

    const validCustomHeader = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: { "X-Behavon-Token": server.token },
    });
    expect(validCustomHeader.status).toBe(200);

    const sameOriginHttp = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        "Sec-Fetch-Site": "same-origin",
        Authorization: `Bearer ${server.token}`,
      },
    });
    expect(sameOriginHttp.status).toBe(200);

    const sameOriginHttpsProxy = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: {
        Host: "devtools.internal",
        Origin: "https://devtools.internal",
        "Sec-Fetch-Site": "same-origin",
        Authorization: `Bearer ${server.token}`,
      },
    });
    expect(sameOriginHttpsProxy.status).toBe(200);

    const dnsRemoteWithToken = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: {
        Host: `devtools.internal:${port}`,
        Authorization: `Bearer ${server.token}`,
      },
    });
    expect(dnsRemoteWithToken.status).toBe(200);

    const dnsRemoteWithoutToken = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: { Host: `devtools.internal:${port}` },
    });
    expect(dnsRemoteWithoutToken.status).toBe(401);
  });

  it("refuses cross-origin browser requests even when a valid API token is present", async () => {
    const otherOrigin = await rawRequest(httpUrl, {
      method: "POST",
      path: "/api/query",
      headers: {
        Origin: "http://evil.example",
        "Content-Type": "application/json",
        Authorization: `Bearer ${server.token}`,
      },
    });
    expect(otherOrigin.status).toBe(403);

    const preflight = await rawRequest(httpUrl, {
      method: "OPTIONS",
      path: "/api/query",
      headers: { Origin: "http://evil.example", "Access-Control-Request-Method": "POST" },
    });
    expect(preflight.status).toBe(403);
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();

    const crossSite = await rawRequest(httpUrl, {
      path: "/api/sessions",
      headers: { "Sec-Fetch-Site": "cross-site", Authorization: `Bearer ${server.token}` },
    });
    expect(crossSite.status).toBe(403);
  });

  it("rejects raw ?token= at Upgrade and omits ?tokenId= from wire URL (BUG-087)", async () => {
    expect(bridgeUrl).toContain(`token=${encodeURIComponent(server.token)}`);
    const wireUrl = prepareBridgeConnectUrl(bridgeUrl).connectUrl;
    expect(wireUrl).not.toContain("token=");
    expect(wireUrl).not.toContain("tokenId=");
    await expect(openSocket(bridgeUrl)).resolves.toBe(400);
    await expect(openSocket(wireUrl)).resolves.toBe("open");
  });

  it("uses a given token (>= 8 chars) and rejects an empty or short one", async () => {
    const fixed = createDevToolsUiServer({ port: 0, token: "fixed-token" });
    try {
      const { bridgeUrls } = await fixed.start();
      expect(fixed.token).toBe("fixed-token");
      await expect(openSocket(prepareBridgeConnectUrl(bridgeUrls[0]!).connectUrl)).resolves.toBe("open");
    } finally {
      await fixed.stop();
    }
    expect(() => createDevToolsUiServer({ token: "" })).toThrow(/at least 8 characters/);
    expect(() => createDevToolsUiServer({ token: "short77" })).toThrow(/at least 8 characters/);
  });
});
