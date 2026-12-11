// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocket } from "ws";
import { expect, it } from "vitest";
import Behavon from "behavon";
import { connectInspectionBridge, prepareBridgeConnectUrl, runtimeInspector, type GetHookSitesQueryResult, type InspectionBridgeSocket } from "behavon/inspector";
import { createDevToolsUiServer } from "../src/server/bridge-server.js";

it.each(["file", "http"] as const)("BUG-228: a real new live session resolves the changed %s URL", async (kind) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "behavon-bug-228-"));
  const script = path.join(dir, "live-model.js");
  let servedSource = "";
  const sourceServer = http.createServer((_req, res) => res.end(servedSource));
  if (kind === "http") await new Promise<void>((resolve) => sourceServer.listen(0, "127.0.0.1", resolve));
  const scriptUrl = kind === "file"
    ? pathToFileURL(script).href
    : `http://127.0.0.1:${(sourceServer.address() as { port: number }).port}/live-model.js`;
  const server = createDevToolsUiServer({ port: 0, serveStatic: false, persistLongTermStats: false });
  const started = await server.start();
  const wireUrl = prepareBridgeConnectUrl(started.bridgeUrls[0]!).connectUrl;
  const bridges: ReturnType<typeof connectInspectionBridge>[] = [];
  const models: { dispose(): void }[] = [];
  const useStateForEval = () => {
    const state = Behavon.useState(0);
    return state;
  };
  try {
    for (const binding of ["before", "afterRestart"]) {
      const source = `(function LiveModel() { const [${binding}, setVal] = useStateForEval(); return ${binding}; })\n//# sourceURL=${scriptUrl}`;
      servedSource = source;
      writeFileSync(script, source);
      const Model = eval(source) as () => number;
      const bridge = connectInspectionBridge({
        uiHostUrl: started.bridgeUrls[0]!,
        sessionLabel: binding,
        collectorOptions: { autoConnect: true },
        createSocket: (url): InspectionBridgeSocket => {
          if (url !== wireUrl) throw new Error("Unexpected bridge URL");
          return new WebSocket(url) as unknown as InspectionBridgeSocket;
        },
      });
      bridges.push(bridge);
      let sessionId: string | undefined;
      for (let attempt = 0; attempt < 100 && sessionId === undefined; attempt++) {
        sessionId = server.listSessions().sessions.find((session) => session.label === binding)?.sessionId;
        if (sessionId === undefined) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(sessionId).toBeDefined();
      const model = Behavon.createModel(Model, undefined);
      models.push(model);
      const id = runtimeInspector.getModelId(model)!;
      expect(bridge.collector.getHookSites?.(id)?.stacks?.[0]).toContain(scriptUrl);
      const result = await server.query("getHookSites", { modelId: id }, sessionId);
      expect((result.data as GetHookSitesQueryResult).names?.[0]).toBe(`${binding}.state`);
    }
  } finally {
    for (const bridge of bridges) bridge.close();
    for (const model of models) model.dispose();
    await server.stop();
    if (kind === "http") await new Promise<void>((resolve) => sourceServer.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});
