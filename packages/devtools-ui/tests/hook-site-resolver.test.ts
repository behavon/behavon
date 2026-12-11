import http from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import Behavon, { Fact, createRules } from "behavon";
import {
  createInspectionCollector,
  runtimeInspector,
  type ExportedInspectionSession,
  type GetHookSitesQueryResult,
} from "behavon/inspector";
import {
  createHookSiteResolver,
  extractBindingBefore,
  parseStackFrame,
} from "../src/server/hook-site-resolver.js";
import { createDevToolsUiServer } from "../src/server/bridge-server.js";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "behavon-hook-sites-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("FEAT-051: hook-site-resolver", () => {
  it("BUG-228: same-length inline HMR source replaces the old binding", async () => {
    let binding = "foo";
    const server = http.createServer((req, res) => {
      if (req.url?.startsWith("/runtime")) { res.end("export function activeHook() {}\nexport function useState() {}\n"); return; }
      const map = { version: 3, sources: ["models.ts"], sourcesContent: [`const [${binding}, setVal] = Behavon.useState(0);\n`], names: [], mappings: "AAAA,IAAM,IAAI,GAAG,OAAO,CAAC,QAAQ,CAAC,CAAC,CAAC" };
      res.end(`let a = Behavon.useState(0);\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString("base64")}\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const stack = (version: number) => `Error\n    at activeHook (${origin}/runtime.js:1:10)\n    at useState (${origin}/runtime.js:2:10)\n    at Model (${origin}/models.js?t=${version}:1:17)\n    at prepareModel (${origin}/runtime.js:1:1)`;
      const resolver = createHookSiteResolver();
      expect((await resolver.resolveSites([stack(1)], { allowedOrigin: origin })).names).toEqual(["foo"]);
      binding = "bar";
      expect((await resolver.resolveSites([stack(2)], { allowedOrigin: origin })).names).toEqual(["bar"]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("BUG-228: a new scope rereads an unchanged HTTP URL while the old scope retains its result", async () => {
    let binding = "alpha";
    const server = http.createServer((req, res) => {
      res.end(req.url?.startsWith("/runtime") ? "export function activeHook() {}\nexport function useState() {}\n" : `const [${binding}, setVal] = Behavon.useState(0);\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const stack = `Error\n    at activeHook (${origin}/runtime.js:1:10)\n    at useState (${origin}/runtime.js:2:10)\n    at Model (${origin}/models.js:1:34)\n    at prepareModel (${origin}/runtime.js:1:1)`;
      const resolver = createHookSiteResolver();
      expect((await resolver.resolveSites([stack], { allowedOrigin: origin, cacheScope: "old" })).names).toEqual(["alpha"]);
      binding = "omega55";
      expect((await resolver.resolveSites([stack], { allowedOrigin: origin, cacheScope: "new" })).names).toEqual(["omega55"]);
      expect((await resolver.resolveSites([stack], { allowedOrigin: origin, cacheScope: "old" })).names).toEqual(["alpha"]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("BUG-228: an old pending HTTP read cannot replace a new scope's cached script", async () => {
    let releaseOld: (() => void) | undefined;
    let signalOldRequest: (() => void) | undefined;
    const oldRequest = new Promise<void>((resolve) => { signalOldRequest = resolve; });
    const server = http.createServer((req, res) => {
      if (req.url?.startsWith("/runtime")) { res.end("export function activeHook() {}\nexport function useState() {}\n"); return; }
      if (!releaseOld) {
        releaseOld = () => res.end("const [before, setVal] = Behavon.useState(0);\n");
        signalOldRequest?.();
      } else {
        res.end("const [afterRestart, setVal] = Behavon.useState(0);\n");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const stack = `Error\n    at activeHook (${origin}/runtime.js:1:10)\n    at useState (${origin}/runtime.js:2:10)\n    at Model (${origin}/models.js:1:35)\n    at prepareModel (${origin}/runtime.js:1:1)`;
      const resolver = createHookSiteResolver();
      const pendingOld = resolver.resolveSites([stack], { allowedOrigin: origin, cacheScope: "old" });
      await oldRequest;
      expect((await resolver.resolveSites([stack], { allowedOrigin: origin, cacheScope: "new" })).names).toEqual(["afterRestart"]);
      releaseOld?.();
      expect((await pendingOld).names).toEqual(["before"]);
      expect((await resolver.resolveSites([stack], { allowedOrigin: origin, cacheScope: "new" })).names).toEqual(["afterRestart"]);
    } finally {
      releaseOld?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("BUG-228: a new scope rereads an unchanged file URL", async () => {
    const dir = makeTempDir();
    const runtime = pathToFileURL(path.join(dir, "runtime.js")).href;
    const script = path.join(dir, "models.js");
    writeFileSync(path.join(dir, "runtime.js"), "export function activeHook() {}\nexport function useState() {}\n");
    writeFileSync(script, "const [before, setVal] = Behavon.useState(0);\n");
    const stack = `Error\n    at activeHook (${runtime}:1:10)\n    at useState (${runtime}:2:10)\n    at Model (${pathToFileURL(script).href}:1:35)\n    at prepareModel (${runtime}:1:1)`;
    const resolver = createHookSiteResolver();
    expect((await resolver.resolveSites([stack], { cacheScope: "old" })).names).toEqual(["before"]);
    writeFileSync(script, "const [afterRestart, setVal] = Behavon.useState(0);\n");
    expect((await resolver.resolveSites([stack], { cacheScope: "new" })).names).toEqual(["afterRestart"]);
    expect((await resolver.resolveSites([stack], { cacheScope: "old" })).names).toEqual(["before"]);
  });

  it("parses V8, Firefox, Safari, and Windows stack frames while ignoring node:/eval/<anonymous>", () => {
    expect(parseStackFrame("    at useCounter (file:///C:/app%20(1)/src/models.ts:5:37)")).toEqual({
      fn: "useCounter",
      file: "file:///C:/app%20(1)/src/models.ts",
      line: 5,
      column: 37,
    });
    expect(parseStackFrame("    at Object.Cart [as model] (C:\\work\\app (한글)\\app.cjs:20:17)")).toEqual({
      fn: "Object.Cart [as model]",
      file: "C:\\work\\app (한글)\\app.cjs",
      line: 20,
      column: 17,
    });
    expect(parseStackFrame("    at http://127.0.0.1:5173/src/entry.ts?t=12345:2:14")).toEqual({
      fn: "",
      file: "http://127.0.0.1:5173/src/entry.ts?t=12345",
      line: 2,
      column: 14,
    });
    expect(parseStackFrame("foo/<@http://localhost:5173/src/app.ts:12:9")).toEqual({
      fn: "foo/<",
      file: "http://localhost:5173/src/app.ts",
      line: 12,
      column: 9,
    });
    expect(parseStackFrame("http://127.0.0.1:5173/src/safari.js:8:4")).toEqual({
      fn: "",
      file: "http://127.0.0.1:5173/src/safari.js",
      line: 8,
      column: 4,
    });
    expect(parseStackFrame("    at Module._compile (node:internal/modules/cjs/loader:10:5)")).toBeUndefined();
    expect(parseStackFrame("    at eval (eval at foo (file:///a.js:1:1), <anonymous>:1:1)")).toBeUndefined();
  });

  it("extracts binding names across destructuring, TS arrow types, defaults, holes, and comments/strings", () => {
    const cases: readonly [string, string | undefined][] = [
      ["const [items, setItems] = Behavon.useState([]);", "items"],
      ["const [, setCount] = Behavon.useState(0);", "setCount"],
      ["const { value: renamed } = Behavon.useFuture(fn);", "renamed"],
      ["const { snapshot } = Behavon.useFuture(fn);", "snapshot"],
      ["const [x = [1, 2], setX] = Behavon.useState(0);", "x"],
      ["const [{ a = 1 }, setA] = Behavon.useState({ a: 1 });", "a"],
      ["const pair: readonly [number, (v: number) => void] = Behavon.useState(0);", "pair"],
      ["const msg = 'a = b'; const [ok] = Behavon.useState(true);", "ok"],
      ["/* x = 1 */ const total = Behavon.useMemo(() => 1, []);", "total"],
      ["bag.items = Behavon.useState([]);", "bag.items"],
      ["this.count = Behavon.useState(0);", "this.count"],
      ["Behavon.useEffect(() => undefined, []);", undefined],
      ["if (x === Behavon.useState(0)) {}", undefined],
    ];
    for (const [line, expected] of cases) {
      const callIdx = line.indexOf("Behavon.");
      expect(callIdx).toBeGreaterThanOrEqual(0);
      const binding = extractBindingBefore(line, line, callIdx);
      expect(binding?.names[0]?.name, line).toBe(expected);
    }
  });

  it("resolves direct file://, inline base64 map, inline URL-encoded map, external .map?v=, and minified names[] map", async () => {
    const dir = makeTempDir();
    const runtimeFile = path.join(dir, "runtime.js");
    writeFileSync(runtimeFile, "export function activeHook() {}\nexport function useState() {}\n", "utf8");
    const runtimeUrl = pathToFileURL(runtimeFile).href;

    // 1. Direct JS file without source map
    const directFile = path.join(dir, "direct.js");
    writeFileSync(directFile, "const [items, setItems] = Behavon.useState([]);\n", "utf8");
    const directUrl = pathToFileURL(directFile).href;

    // 2. Inline base64 source map
    const inlineB64File = path.join(dir, "inline-b64.js");
    const b64Map = {
      version: 3,
      sources: ["orig.ts"],
      sourcesContent: ["const pair: readonly [number, (v: number) => void] = Behavon.useState(0);\n"],
      names: ["pair"],
      mappings: "AAAA,IAAMA,IAAI,GAAG,OAAO,CAAC,QAAQ,CAAC,CAAC,CAAC",
    };
    const smu = "//" + "# sourceMappingURL=";
    writeFileSync(
      inlineB64File,
      `let a = Behavon.useState(0);\n${smu}data:application/json;base64,${Buffer.from(JSON.stringify(b64Map)).toString("base64")}\n`,
      "utf8",
    );
    const inlineB64Url = pathToFileURL(inlineB64File).href;

    // 3. Inline URL-encoded source map (non-base64)
    const inlineUriFile = path.join(dir, "inline-uri.js");
    writeFileSync(
      inlineUriFile,
      `let b = Behavon.useState(0);\n${smu}data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(b64Map))}\n`,
      "utf8",
    );
    const inlineUriUrl = pathToFileURL(inlineUriFile).href;

    // 4. External .js.map?v=123#hash with minified names[] and NO sourcesContent
    const minFile = path.join(dir, "min.js");
    const minMapFile = path.join(dir, "min.js.map");
    const minMap = {
      version: 3,
      sources: ["missing-orig.ts"],
      names: ["count", "setCount"],
      // `let [e,t]=B.useState(0);` -> `e` at col 5 maps to name index 0 ("count")
      mappings: "AAAA,KAAKA,EAAE,CAACC,CAAC,EAAE,CAAC,CAAC,QAAQ",
    };
    writeFileSync(minMapFile, JSON.stringify(minMap), "utf8");
    writeFileSync(minFile, `let [e,t]=B.useState(0);\n${smu}min.js.map?v=123#hash\n`, "utf8");
    const minUrl = pathToFileURL(minFile).href;

    const resolver = createHookSiteResolver();
    const makeStack = (userUrl: string, col: number) =>
      [
        "Error",
        `    at activeHook (${runtimeUrl}:1:10)`,
        `    at useState (${runtimeUrl}:2:10)`,
        `    at MyModel (${userUrl}:1:${col})`,
        `    at prepareModel (${runtimeUrl}:1:1)`,
      ].join("\n");

    const { names: resolved, locations } = await resolver.resolveSites([
      makeStack(directUrl, 35),
      makeStack(inlineB64Url, 17),
      makeStack(inlineUriUrl, 17),
      makeStack(minUrl, 13),
    ]);

    expect(locations[0]).toEqual({ file: directFile, line: 1, column: 35 });
    expect(locations[1]).toEqual({ file: path.join(dir, "orig.ts"), line: 1, column: 14 });
    expect(resolved[0]).toBe("items");
    expect(resolved[1]).toBe("pair");
    expect(resolved[2]).toBe("pair");
    expect(resolved[3]).toBe("count");
  });

  it("chains custom Hooks (bound, nested, and unbound outer custom Hook without emitting '?')", async () => {
    const dir = makeTempDir();
    const runtimeFile = path.join(dir, "runtime.js");
    writeFileSync(runtimeFile, "export function activeHook() {}\n", "utf8");
    const runtimeUrl = pathToFileURL(runtimeFile).href;

    const appFile = path.join(dir, "custom.js");
    writeFileSync(
      appFile,
      [
        "function useStepCount() { const [count, setCount] = Behavon.useState(0); return count; }",
        "function useAutoSave() { const timer = Behavon.useMutable(null); return timer; }",
        "function MyModel() {",
        "  const first = useStepCount();",
        "  useAutoSave();",
        "}",
      ].join("\n"),
      "utf8",
    );
    const appUrl = pathToFileURL(appFile).href;

    const resolver = createHookSiteResolver();
    const boundStack = [
      "Error",
      `    at activeHook (${runtimeUrl}:1:1)`,
      `    at useStepCount (${appUrl}:1:61)`,
      `    at MyModel (${appUrl}:4:17)`,
      `    at prepareModel (${runtimeUrl}:1:1)`,
    ].join("\n");
    const unboundOuterStack = [
      "Error",
      `    at activeHook (${runtimeUrl}:1:1)`,
      `    at useAutoSave (${appUrl}:2:48)`,
      `    at MyModel (${appUrl}:5:3)`,
      `    at prepareModel (${runtimeUrl}:1:1)`,
    ].join("\n");

    const [boundName, unboundName] = await resolver.resolveStacks([boundStack, unboundOuterStack]);
    expect(boundName).toBe("first.count");
    expect(unboundName).toBe("useAutoSave.timer");
  });

  it("enforces security guards: blocks UNC paths, reserved device names, non-loopback HTTP, and HTTP redirects", async () => {
    const resolver = createHookSiteResolver();
    const dir = makeTempDir();
    const runtimeFile = path.join(dir, "runtime.js");
    writeFileSync(runtimeFile, "export function activeHook() {}\n", "utf8");
    const runtimeUrl = pathToFileURL(runtimeFile).href;

    // Spin up a local HTTP server that returns a 302 redirect
    const server = http.createServer((req, res) => {
      if (req.url === "/src/foreign.js") {
        const map = { version: 3, sources: ["https://example.org/app.ts"], mappings: "AAAA", sourcesContent: ["useEffect()"] };
        res.end(`useEffect();
//# sourceMapping${"URL"}=data:application/json,${encodeURIComponent(JSON.stringify(map))}`);
        return;
      }
      if (req.url === "/src/app.ts?t=1") {
        res.end("useEffect(() => {});");
        return;
      }
      res.statusCode = 302;
      res.setHeader("Location", "http://127.0.0.1/other.js");
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr !== null ? addr.port : 0;

    try {
      const makeStack = (fileUrl: string) =>
        [
          "Error",
          `    at activeHook (${runtimeUrl}:1:1)`,
          `    at Model (${fileUrl}:1:20)`,
          `    at prepareModel (${runtimeUrl}:1:1)`,
        ].join("\n");

      const origin = `http://127.0.0.1:${port}`;
      const { locations } = await resolver.resolveSites([
        null,
        makeStack(`${origin}/src/app.ts?t=1`),
        makeStack(`${origin}/redirect.js`),
        makeStack(`${origin}/src/foreign.js`),
      ]);
      expect(locations).toEqual([null, { origin, file: "src/app.ts", line: 1, column: 20 }, null, null]);

      writeFileSync(path.join(dir, "app.js"), "useEffect();");
      const browser = await resolver.resolveSites([makeStack(pathToFileURL(path.join(dir, "app.js")).href), makeStack(`${origin}/src/app.ts?t=1`)], {
        allowedOrigin: "http://localhost:5173",
      });
      expect(browser.locations).toEqual([null, null]);

      const results = await resolver.resolveStacks([
        makeStack("file://evil-server/share/app.js"),
        makeStack("\\\\evil-server\\share\\app.js"),
        makeStack("file:///C:/CON/app.js"),
        makeStack("http://example.com/app.js"),
        makeStack(`http://127.0.0.1:${port}/redirect.js`),
      ]);
      expect(results).toEqual([null, null, null, null, null]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("integrates with createDevToolsUiServer: resolves Hook names (including useRules) and exports hookNames without file paths", async () => {
    const server = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
      serveStatic: false,
      persistLongTermStats: false,
    });
    const collector = createInspectionCollector({ autoConnect: true });
    try {
      const rulesSpec = createRules({
        signals: { tick: {} },
        rules: {
          ping: { facts: { t: Fact.take("tick", { count: 1 }) }, verdict: () => true },
        },
        decisions: { act: { rules: ["ping"], resolve: () => ({ consume: [], result: null }) } },
      });
      const TestModel = () => {
        const [items, setItems] = Behavon.useState<string[]>([]);
        const rules = Behavon.useRules(rulesSpec, { signals: { tick: null } });
        Behavon.useEffect(() => undefined, [items]);
        return { items, setItems, rules };
      };
      const m = Behavon.createModel(TestModel, undefined);
      const id = runtimeInspector.getModelId(m)!;

      const session = server.registerCollectorSession(collector, { label: "hook-sites-integration" });
      const sitesRes = await server.query("getHookSites", { modelId: id }, session.sessionId);
      const sites = sitesRes.data as GetHookSitesQueryResult;
      expect(sites.found).toBe(true);
      expect(sites.stacks).toEqual([]);
      expect(sites.names?.[0]).toBe("items");
      expect(sites.names?.[1]).toBe("rules");
      // Slot 2 is useRules' internal useEffect -> null (not misleadingly named "rules")
      expect(sites.names?.[2]).toBeNull();
      // Slot 3 is unbound user useEffect -> null
      expect(sites.names?.[3]).toBeNull();

      expect(sites.locations?.[1]?.file).toContain("hook-site-resolver.test.ts");
      expect(sites.locations?.[1]).toEqual(sites.locations?.[2]);
      expect(sites.locations?.[3]?.file).toContain("hook-site-resolver.test.ts");

      const exportedRes = await server.query("exportSession", {}, session.sessionId);
      const exported = exportedRes.data as ExportedInspectionSession;
      expect(exported.hookNames?.[String(id)]).toEqual(["items", "rules", null, null]);
      expect(exported).not.toHaveProperty('locations');
      const serialized = JSON.stringify(exported.hookNames);
      expect(serialized).not.toContain("file://");
      expect(serialized).not.toContain("hook-site-resolver.test.ts");

      m.dispose();
    } finally {
      collector.disconnect();
      await server.stop();
    }
  });
});
