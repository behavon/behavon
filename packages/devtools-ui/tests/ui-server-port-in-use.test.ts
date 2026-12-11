import net from "node:net";
import { describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { createDevToolsUiServer } from "../src/server/index.js";

// REVIEW-161: a port conflict must reject start() instead of crashing on an unhandled 'error' event.
describe("UI server start on a port in use", () => {
  it("rejects with EADDRINUSE and leaves the process running", async () => {
    const blocker = net.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const port = (blocker.address() as net.AddressInfo).port;
    const uncaught: unknown[] = [];
    const onUncaught = (error: unknown) => { uncaught.push(error); };
    process.on("uncaughtException", onUncaught);
    try {
      const server = createDevToolsUiServer({ host: "127.0.0.1", port });
      await expect(server.start()).rejects.toMatchObject({ code: "EADDRINUSE" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(uncaught).toEqual([]);
      await server.stop();
    } finally {
      process.off("uncaughtException", onUncaught);
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  it("removes its pre-listen 'error' listener once listen succeeds, so a later server error is not swallowed", async () => {
    const created: WebSocketServer[] = [];
    const originalOn = WebSocketServer.prototype.on;
    const spy = vi.spyOn(WebSocketServer.prototype, "on").mockImplementation(function (this: WebSocketServer, ...args: Parameters<typeof originalOn>) {
      if (!created.includes(this)) created.push(this);
      return originalOn.apply(this, args);
    } as typeof originalOn);
    const server = createDevToolsUiServer({ host: "127.0.0.1", port: 0 });
    try {
      await server.start();
      expect(created).toHaveLength(1);
      expect(created[0]!.listenerCount("error")).toBe(0);
    } finally {
      spy.mockRestore();
      await server.stop();
    }
  });
});
