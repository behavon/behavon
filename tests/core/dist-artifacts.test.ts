import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function runNodeScript(code: string, envOverrides: Record<string, string | undefined> = {}): string {
  const env = { ...process.env, ...envOverrides };
  return execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    env,
    encoding: "utf8",
  }).trim();
}

describe("QA package conditions", () => {
  it.each(["dev", "qa", "prod"])("separates Inspector events from development warnings in %s", (mode) => {
    const base = new URL("../../dist/" + mode + "/", import.meta.url);
    const script = `
      const B = await import(${JSON.stringify(new URL("index.js", base).href)});
      const I = await import(${JSON.stringify(new URL("inspector.js", base).href)});
      const collector = I.createInspectionCollector({ appVersion: "fixture", appCommit: "a123" });
      let warnings = 0;
      console.warn = () => warnings++;
      const model = B.createModel(() => {
        const future = B.useFuture(async () => 1, { concurrency: "latest" });
        future.abort();
        return 123;
      });
      const status = I.executeInspectionQuery(collector, "ping");
      const file = JSON.parse(JSON.stringify(collector.exportSession()));
      const replay = I.createOfflineInspectionCollector(file);
      delete file.build;
      delete file.recording;
      const legacy = I.createOfflineInspectionCollector(file);
      collector.connect();
      console.log(JSON.stringify({ warnings, connected: collector.connected, state: collector.recording.state, enabled: I.runtimeInspector.enabled,
        events: collector.getEvents().length > 0, build: status.build, replay: replay.build,
        legacy: legacy.build ?? legacy.recording ?? null }));
      model.dispose();
      collector.disconnect();
    `;
    const result = JSON.parse(runNodeScript(script, { NODE_ENV: mode === "prod" ? "development" : "production" }));
    expect(result).toMatchObject({
      connected: mode !== "prod", state: mode === "prod" ? "off" : "recording",
      warnings: mode === "dev" ? 1 : 0, enabled: mode !== "prod", events: mode !== "prod",
      build: { mode, version: expect.any(String), appVersion: "fixture", appCommit: "a123" },
      legacy: null,
    });
    expect(result.replay).toEqual(result.build);
  });
});

describe("dist/dev and behavon/eslint built artifacts (REVIEW-034)", () => {
  it("keeps dist/dev/index.js and dist/dev/inspector.js in development mode even under NODE_ENV=production and shares runtime state", () => {
    const devIndexUrl = new URL("../../dist/dev/index.js", import.meta.url).href;
    const devInspectorUrl = new URL("../../dist/dev/inspector.js", import.meta.url).href;
    const script = `
      const { default: Behavon } = await import(${JSON.stringify(devIndexUrl)});
      const { createInspectionCollector, runtimeInspector } = await import(${JSON.stringify(devInspectorUrl)});
      const collector = createInspectionCollector();
      const model = Behavon.createModel(() => 123, undefined);
      const id = runtimeInspector.getModelId(model);
      const models = collector.getModels();
      const events = collector.getEvents();
      model.dispose();
      collector.disconnect();
      console.log(JSON.stringify({
        runtimeId: runtimeInspector.runtimeId,
        id,
        modelCount: models.length,
        eventCount: events.length,
      }));
    `;
    const parsed = JSON.parse(runNodeScript(script, { NODE_ENV: "production" })) as {
      runtimeId: string;
      id: number | undefined;
      modelCount: number;
      eventCount: number;
    };
    expect(parsed.runtimeId).toMatch(/^behavon-runtime-\d+-/);
    expect(parsed.id).toBeTypeOf("number");
    expect(parsed.modelCount).toBeGreaterThanOrEqual(1);
    expect(parsed.eventCount).toBeGreaterThanOrEqual(1);
  });

  it("assigns distinct runtimeIds when dist/dev and dist default builds are loaded in the same process", () => {
    const devInspectorUrl = new URL("../../dist/dev/inspector.js", import.meta.url).href;
    const defaultInspectorUrl = new URL("../../dist/inspector.js", import.meta.url).href;
    const script = `
      const devMod = await import(${JSON.stringify(devInspectorUrl)});
      const defMod = await import(${JSON.stringify(defaultInspectorUrl)});
      console.log(JSON.stringify({
        devRuntimeId: devMod.runtimeInspector.runtimeId,
        defaultRuntimeId: defMod.runtimeInspector.runtimeId,
      }));
    `;
    const parsed = JSON.parse(runNodeScript(script, { NODE_ENV: "development" })) as {
      devRuntimeId: string;
      defaultRuntimeId: string;
    };
    expect(parsed.devRuntimeId).toMatch(/^behavon-runtime-\d+-/);
    expect(parsed.defaultRuntimeId).toMatch(/^behavon-runtime-\d+-/);
    expect(parsed.devRuntimeId).not.toBe(parsed.defaultRuntimeId);
  });

  it("loads behavon/eslint runtime plugin and public hook names", async () => {
    const eslintUrl = new URL("../../eslint.behavon-hooks.js", import.meta.url).href;
    const mod = await import(eslintUrl) as {
      behavonHooksPlugin?: { rules?: Record<string, unknown> };
      behavonPublicHookNames?: readonly string[];
    };
    expect(mod.behavonHooksPlugin).toBeDefined();
    expect(Object.keys(mod.behavonHooksPlugin?.rules ?? {})).toEqual(
      expect.arrayContaining([
        "canonical-api",
        "atomic-body-return",
        "evaluation-purity",
        "exhaustive-deps",
        "static-model-definition",
      ]),
    );
    expect(Array.isArray(mod.behavonPublicHookNames)).toBe(true);
    expect(mod.behavonPublicHookNames).toContain("useState");
    expect(mod.behavonPublicHookNames).toContain("useSelection");
  });
});

it.each(["dev", "qa", "prod", ""])("publishes stable selection members in %s", async mode => {
  const url = new URL("../../dist/" + (mode ? mode + "/" : "") + "index.js", import.meta.url);
  const B: typeof import("../../src/index") = await import(url.href);
  const id = B.createId(B.SnapshotType<import("../../src/index").SelectionTool<number>["document"]>());
  const target = { score: 0 };
  function Unit() {
    const tool = B.useSelection<number>();
    const [, publish] = B.useSnapshot(id);
    B.useEffect(() => {
      tool.document.selectAll().data([7, 8]).join(e => e.filter(d => d === 7).append(() => target))
        .property("score", (d: number) => d * 2);
      publish(tool.document);
      publish(tool.document);
    }, [tool, publish]);
    return undefined;
  }
  const model = B.createModel(Unit, undefined);
  const view = B.getSnapshot(id)()!;
  expect([...view.selection][0].__data__).toBe(7);
  expect(view.selection.length).toBe(1);
  expect(view.selectAll().node()).toBe(target);
  expect(target.score).toBe(14);
  expect([...view.selectAll()][0]).toBe([...view.selection][0]);
  model.dispose();
});

it.each(["dev", "qa", "prod", ""])("keeps per-instance snapshot notifications in %s", async mode => {
  const url = new URL("../../dist/" + (mode ? mode + "/" : "") + "index.js", import.meta.url);
  const B: typeof import("../../src/index") = await import(url.href);
  type Port = { apply: import("../../src/index").Signal<[number]>; value: import("../../src/index").SnapshotRootId<number> };
  const port = B.createPort<Port>({ apply: B.SignalType(), value: B.SnapshotType() });
  function Unit() {
    const id = B.useExport(port, "value");
    const [, publish] = B.useSnapshot(id);
    const state = B.useMutable(0);
    const set = B.useCallback((n: number) => { state.set(n); publish(state.get()); }, [state, publish]);
    B.useSignal(port, "apply", set);
    B.useExport(port, "apply");
    return undefined;
  }
  const left = B.createModel<undefined, undefined, Port>(Unit, undefined);
  const right = B.createModel<undefined, undefined, Port>(Unit, undefined);
  const values: unknown[] = [];
  const read = B.getSnapshot(left.value);
  const subscribe = B.subscribe(left.value);
  const off = subscribe(() => values.push(read()));
  expect(left.value).not.toBe(right.value);
  for (const n of [1, 0, -1]) { left.apply(n); expect(read()).toBe(n); }
  off();
  left.apply(3);
  expect(values).toEqual([1, 0, -1]);
  left.dispose();
  expect(() => subscribe(() => {})).toThrow();
  right.apply(2);
  expect(B.getSnapshot(right.value)()).toBe(2);
  right.dispose();
});

// REVIEW-182: the Inspector finds the Snapshot behind a consumed subscribe function. Builds without the Inspector must
// deliver the same values.
const snapshotConsumerScript = (base: URL) => `
  const { default: B } = await import(${JSON.stringify(new URL("index.js", base).href)});
  const { createInspectionCollector, runtimeInspector } = await import(${JSON.stringify(new URL("inspector.js", base).href)});
  const id = B.createId({ $: B.SnapshotType(), child: B.SnapshotType() });
  let publishChild;
  const owner = B.createModel(() => {
    const [, publish] = B.useSnapshot(id);
    B.useEffect(() => { publishChild = (value) => publish(id.child, value); }, [publish]);
  }, undefined);
  publishChild(1);
  const seen = [];
  const consumer = B.createModel(() => {
    const value = B.useSyncExternalStore(B.subscribe(id.child), B.getSnapshot(id.child));
    B.useEffect(() => { seen.push(value); }, [value]);
  }, undefined);
  const collector = createInspectionCollector();
  collector.connect();
  publishChild(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const result = { seen, enabled: runtimeInspector.enabled };
  if (runtimeInspector.enabled) {
    const consumerId = runtimeInspector.getModelId(consumer);
    const ownerId = runtimeInspector.getModelId(owner);
    const models = runtimeInspector.getModels();
    const relations = runtimeInspector.getRelations();
    result.ids = { consumerId, ownerId };
    result.modelIds = models.map((model) => model.id);
    result.hook = runtimeInspector.getModel(consumerId).hooks.find((hook) => hook.kind === "externalStore");
    result.ownerHook = runtimeInspector.getModel(ownerId).hooks.find((hook) => hook.kind === "snapshot");
    result.external = relations.find((relation) => relation.kind === "external-store");
    result.channel = relations.find((relation) => relation.kind === "snapshot-channel");
    result.cause = collector.getEvents().flatMap((event) => event.causes ?? []).find((cause) => cause.kind === "external-store");
  }
  const lateSubscribe = B.subscribe(id.child);
  consumer.dispose();
  owner.dispose();
  try { lateSubscribe(() => {}); } catch (error) { result.stale = error.message; }
  console.log(JSON.stringify(result));
`;

it.each([["dev", "production"], ["qa", "production"], ["", "development"]])(
  "reports snapshotPath and subscriberCount for a consumed Snapshot in dist/%s under NODE_ENV=%s",
  (mode, nodeEnv) => {
    const base = new URL("../../dist/" + (mode ? mode + "/" : ""), import.meta.url);
    const result = JSON.parse(runNodeScript(snapshotConsumerScript(base), { NODE_ENV: nodeEnv }));
    const label = result.ownerHook.familyLabel;
    const path = `${label}.child`;
    expect(label).toMatch(/^SnapshotId#\d+$/);
    expect(result).toMatchObject({
      seen: [1, 2],
      enabled: true,
      hook: { kind: "externalStore", value: 2, subscribed: true, snapshotPath: path },
      ownerHook: { rootPath: label, subscriberCount: 0 },
      external: { consumerModelId: result.ids.consumerId, subscribed: true, snapshotPath: path },
      channel: { ownerModelId: result.ids.ownerId, rootPath: label, subscriberCount: 1, consumerModelIds: [result.ids.consumerId] },
      cause: { kind: "external-store", modelId: result.ids.consumerId, snapshotPath: path },
      stale: `Behavon snapshot identity '${path}' has no live owner`,
    });
    expect(result.modelIds).toEqual(expect.arrayContaining([result.ids.ownerId, result.ids.consumerId]));
  },
);

it.each([["prod", "development"], ["", "production"]])(
  "delivers a consumed Snapshot without the Inspector in dist/%s under NODE_ENV=%s",
  (mode, nodeEnv) => {
    const base = new URL("../../dist/" + (mode ? mode + "/" : ""), import.meta.url);
    const result = JSON.parse(runNodeScript(snapshotConsumerScript(base), { NODE_ENV: nodeEnv }));
    expect(result).toEqual({
      seen: [1, 2],
      enabled: false,
      stale: expect.stringMatching(/^Behavon snapshot identity 'SnapshotId#\d+\.child' has no live owner$/),
    });
  },
);

// The build renames variables but keeps property names, so the registration reads `<map>.set(<node>.subscribe, <node>)`.
it.each([["dev", 1], ["qa", 1], ["", 1], ["prod", 0]])(
  "registers Snapshot subscribe functions for the Inspector in dist/%s: %i",
  (mode, count) => {
    const text = readFileSync(new URL("../../dist/" + (mode ? mode + "/" : "") + "index.js", import.meta.url), "utf8");
    expect(text).toContain("has no live owner");
    expect(text.match(/[\w$]+\.set\(\s*([\w$]+)\.subscribe\s*,\s*\1\s*\)/g) ?? []).toHaveLength(count);
  },
);

it("drops the rules inspection code from dist/prod and keeps the rules Hook check", () => {
  const read = (file: string) => readFileSync(new URL("../../dist/" + file, import.meta.url), "utf8");
  for (const marker of [
    "rule-input", "itemCount", "rule-facts-loaded", "rule-asked", "rule-decided", "rule-bindings-changed",
    "listener-delivered", "listener-returned", "listener-thrown", "input-null", "evictedCount",
  ]) {
    expect(read("index.js")).toContain(marker);
    expect(read("prod/index.js")).not.toContain(marker);
  }
  const output = runNodeScript(`
    const { default: B } = await import(${JSON.stringify(new URL("../../dist/prod/index.js", import.meta.url).href)});
    process.once("uncaughtException", error => console.log(error.message));
    const def = B.createRules({ signals: { event: true }, rules: {} });
    let change;
    B.createModel(() => {
      const [plain, set] = B.useState(false);
      B.useEffect(() => { change = set; }, [set]);
      if (plain) B.useMemo(() => 1, []);
      else B.useRules(def, { signals: { event: null } });
    }, undefined);
    change(true);
  `);
  expect(output).toBe("Changed rules Hook");
});

it.each(["dev", "qa", "prod", ""])("shares one runtime instance between behavon and behavon/testing in %s", (mode) => {
  const base = new URL("../../dist/" + (mode ? mode + "/" : ""), import.meta.url);
  const script = `
    const { default: B } = await import(${JSON.stringify(new URL("index.js", base).href)});
    const { Deadline } = await import(${JSON.stringify(new URL("time.js", base).href)});
    const { createTestDriver, createVirtualClock } = await import(${JSON.stringify(new URL("testing.js", base).href)});

    const clock = createVirtualClock(10);
    const deadline = B.createModel(Deadline, { scheduler: clock });
    const driver = createTestDriver(() => {
      const [count, setCount] = B.useState(0);
      const port = B.usePort(deadline);
      const onExpired = B.useCallback(() => {
        setCount((n) => n + 1);
      }, []);
      B.useListen(port.expired, onExpired);
      return count;
    }, undefined);

    const stepRes = await driver.step(async () => {
      deadline.armAt(60);
      await clock.advanceBy(50);
    });
    driver.dispose();
    deadline.dispose();

    const failPort = B.createPort({ trigger: B.SignalType() });
    const boom = new Error("dist scheduled boom");
    const failDriver = createTestDriver(() => {
      const [failed, setFailed] = B.useState(false);
      const trigger = B.useCallback(() => setFailed(true), []);
      B.useSignal(failPort, "trigger", trigger);
      B.useExport(failPort, "trigger");
      if (failed) throw boom;
      return 0;
    }, undefined);

    let capturedMessage = null;
    try {
      await failDriver.step(() => {
        failDriver.ref.trigger();
      });
    } catch (err) {
      capturedMessage = err instanceof Error ? err.message : String(err);
    }
    const aliveAfterFailure = failDriver.alive;
    failDriver.dispose();

    console.log(JSON.stringify({
      stepRes,
      capturedMessage,
      aliveAfterFailure,
    }));
  `;
  const parsed = JSON.parse(runNodeScript(script, { NODE_ENV: "production" })) as {
    stepRes: { output: number; previous: number; changed: boolean };
    capturedMessage: string | null;
    aliveAfterFailure: boolean;
  };
  expect(parsed).toEqual({
    stepRes: { output: 1, previous: 0, changed: true },
    capturedMessage: "dist scheduled boom",
    aliveAfterFailure: false,
  });
});
