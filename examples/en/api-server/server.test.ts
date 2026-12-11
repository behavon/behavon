import { createServer, request } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import Behavon, { type Model } from "behavon";
import { Gateway, Routes } from "./application";
import type { ApiRequest, Authenticated, LoginResult, PublicUser } from "./contracts";
import { createHandler } from "./http";
import { startServer } from "./server";
import type { UserServicePort } from "./user-service";

const json = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** A service whose `me` misbehaves, to see what the HTTP adapter does with it. */
const brokenServicePort = Behavon.createPort<UserServicePort>({
  register: Behavon.SlotType(),
  login: Behavon.SlotType(),
  me: Behavon.SlotType(),
});

const BrokenService: Model<"throws" | "silent" | "twice", undefined, UserServicePort> = (mode) => {
  const register = Behavon.useCallback((_request: ApiRequest<unknown, PublicUser>) => undefined, []);
  Behavon.useSlot(brokenServicePort, "register", register);
  const login = Behavon.useCallback((_request: ApiRequest<unknown, LoginResult>) => undefined, []);
  Behavon.useSlot(brokenServicePort, "login", login);
  const me = Behavon.useCallback((request: ApiRequest<Authenticated, PublicUser>) => {
    if (mode === "throws") throw new Error("bug in me");
    if (mode === "twice") {
      request.reply({ id: "1", email: "first@example.com", name: "First" });
      request.reply({ id: "2", email: "second@example.com", name: "Second" });
      throw new Error("after the answer");
    }
  }, [mode]);
  Behavon.useSlot(brokenServicePort, "me", me);
  return undefined;
};

async function serveBroken(mode: "throws" | "silent" | "twice") {
  const service = Behavon.createModel(BrokenService, mode);
  const gateway = Behavon.createModel(Gateway, undefined);
  const routes = Behavon.createModel(Routes, { gateway, service });
  const server = createServer(createHandler(gateway, { timeoutMs: 50 }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      routes.dispose();
      gateway.dispose();
      service.dispose();
    },
  };
}

describe("api-server over HTTP", () => {
  it("registers, logs in, and reads the current user", async () => {
    const server = await startServer({ port: 0 });
    const registered = await fetch(`${server.url}/users`, json({ email: "kim@example.com", password: "correct horse", name: "Kim" }));
    expect(registered.status).toBe(201);
    const login = await fetch(`${server.url}/sessions`, json({ email: "kim@example.com", password: "correct horse" }));
    expect(login.status).toBe(200);
    const { token } = await login.json() as LoginResult;
    const me = await fetch(`${server.url}/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(await me.json()).toEqual(await registered.json());
    await server.stop();
  });

  it("answers health, unknown paths, bad JSON, and failures with their status", async () => {
    const server = await startServer({ port: 0 });
    expect((await fetch(`${server.url}/health`)).status).toBe(200);
    expect((await fetch(`${server.url}/nowhere`)).status).toBe(404);
    const bad = await fetch(`${server.url}/users`, { method: "POST", body: "{" });
    expect([bad.status, await bad.json()]).toEqual([400, { error: { code: "INVALID_JSON", message: expect.any(String) } }]);
    const me = await fetch(`${server.url}/me`);
    expect([me.status, await me.json()]).toEqual([401, { error: { code: "UNAUTHORIZED", message: expect.any(String) } }]);
    await server.stop();
  });

  it("answers 400 to a request target that cannot be parsed, and keeps serving", async () => {
    const server = await startServer({ port: 0 });
    const { port } = new URL(server.url);
    const statusLine = await new Promise<string>((resolve, reject) => {
      const socket = connect(Number(port), "127.0.0.1", () => {
        socket.write("GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
      });
      let received = "";
      socket.on("data", (chunk) => { received += chunk.toString("latin1"); });
      socket.on("end", () => resolve(received.split("\r\n")[0] ?? ""));
      socket.on("error", reject);
    });
    expect(statusLine).toMatch(/^HTTP\/1\.1 400 /);
    expect((await fetch(`${server.url}/health`)).status).toBe(200);
    await server.stop();
  });

  it("answers 500 when a Slot throws, and keeps serving", async () => {
    const server = await serveBroken("throws");
    const first = await fetch(`${server.url}/me`);
    expect([first.status, await first.json()]).toEqual([500, { error: { code: "INTERNAL", message: "Could not process the request" } }]);
    expect((await fetch(`${server.url}/health`)).status).toBe(200);
    expect((await fetch(`${server.url}/me`)).status).toBe(500);
    await server.close();
  });

  it("answers 503 when no one answers in time", async () => {
    const server = await serveBroken("silent");
    const response = await fetch(`${server.url}/me`);
    expect([response.status, (await response.json() as { error: { code: string } }).error.code]).toEqual([503, "TIMEOUT"]);
    await server.close();
  });

  it("keeps the first answer and ignores what comes after it", async () => {
    const server = await serveBroken("twice");
    const response = await fetch(`${server.url}/me`);
    expect([response.status, await response.json()]).toEqual([200, { id: "1", email: "first@example.com", name: "First" }]);
    await server.close();
  });

  it("finishes the requests in progress before releasing the Models on stop", async () => {
    const server = await startServer({ port: 0 });
    const body = JSON.stringify({ email: "kim@example.com", password: "correct horse", name: "Kim" });
    let stopped: Promise<void> | undefined;
    // "100 Continue" arrives once the server has the request headers, so stop() is called mid-request.
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const pending = request(`${server.url}/users`, {
        method: "POST",
        headers: { "content-type": "application/json", expect: "100-continue" },
      }, (response) => {
        response.resume();
        resolve(response.statusCode);
      });
      pending.on("error", reject);
      pending.on("continue", () => {
        stopped = server.stop();
        pending.end(body);
      });
      pending.flushHeaders();
    });
    expect(status).toBe(201);
    await stopped;
    await expect(fetch(`${server.url}/health`)).rejects.toThrow();
  });
});
