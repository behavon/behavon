import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "vite";

// A production consumer must resolve both entries to the fixed production build.
function checkProductionConsumer(modules) {
  const paths = modules.map((id) => id.replaceAll("\\", "/")).filter((id) => id.includes("/behavon/dist/"));
  for (const name of ["index", "inspector", "time", "testing"]) {
    assert(paths.some((id) => id.endsWith("/behavon/dist/prod/" + name + ".js")), "Missing production entry " + name);
  }
  assert(!paths.some((id) => !id.includes("/behavon/dist/prod/")), "Unexpected non-production Behavon module");
}

// Resolve both public entry points from a real package installation outside the workspace.
async function verifyQaPackage(root) {
  const cwd = mkdtempSync(path.join(tmpdir(), "behavon-qa-"));
  const npm = (args, dir) => {
    const cli = process.env.npm_execpath;
    const windows = !cli && process.platform === "win32";
    return execFileSync(cli ? process.execPath : windows ? "cmd.exe" : "npm",
      [...(cli ? [cli] : windows ? ["/c", "npm"] : []), ...args], { cwd: dir, encoding: "utf8" });
  };
  try {
    const [{ filename }] = JSON.parse(npm(["pack", "--json", "--ignore-scripts", "--pack-destination", cwd], root));
    writeFileSync(path.join(cwd, "package.json"), '{"private":true,"type":"module"}');
    npm(["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--legacy-peer-deps", "./" + filename], cwd);
    const entry = path.join(cwd, "check.mjs");
    writeFileSync(entry, `
      import B from "behavon";
      import { runtimeInspector, createInspectionCollector, connectInspectionBridge } from "behavon/inspector";
      import { Heartbeat, Deadline } from "behavon/time";
      import { createTestDriver, createVirtualClock, drain } from "behavon/testing";
      {
        const clock = createVirtualClock(100);
        const deadline = B.createModel(Deadline, { scheduler: clock });
        const ticks = [];
        const driver = createTestDriver(() => {
          const [fired, setFired] = B.useState(0);
          const port = B.usePort(deadline);
          const onExpired = B.useCallback((event) => {
            ticks.push(event.now);
            setFired((n) => n + 1);
          }, []);
          B.useListen(port.expired, onExpired);
          return fired;
        }, undefined);
        const res = await driver.step(async () => {
          deadline.armAt(250);
          await clock.advanceBy(150);
        });
        if (!res.changed || res.output !== 1 || ticks.join() !== "250") {
          throw Error("behavon/testing smoke check failed");
        }
        driver.dispose();
        deadline.dispose();
        await drain();
      }
      let now = 0;
      const jobs = [], ticks = [];
      const scheduler = {
        now: () => now,
        scheduleAt(due, run) {
          const job = { due, run, cancelled: false };
          jobs.push(job);
          return () => { job.cancelled = true; };
        }
      };
      const beat = B.createModel(Heartbeat, { intervalMs: 1000, scheduler });
      const observer = B.createModel(() => {
        const port = B.usePort(beat);
        const receive = B.useCallback(event => {
          ticks.push(event.sequence);
          beat.start();
        }, []);
        B.useListen(port.tick, receive);
      }, undefined);
      beat.start();
      for (now of [1210, 2000]) {
        const job = jobs.shift();
        if (!job || job.cancelled || job.due > now) throw Error("Heartbeat missed its deadline");
        job.run();
      }
      if (ticks.join() !== "1,2" || jobs.length !== 1 || jobs[0].due !== 3000) throw Error("Heartbeat restarted");
      beat.stop();
      if (!jobs[0].cancelled) throw Error("Heartbeat did not stop");
      observer.dispose();
      beat.dispose();
      for (const [at, sequence, scheduled, next] of [[4.3, 43, 4.3, 4.4], [1.7, 16, 1.6, 1.7000000000000002]]) {
        let time = 0;
        const pending = [], seen = [];
        const timer = B.createModel(Heartbeat, { intervalMs: 0.1, scheduler: {
          now: () => time,
          scheduleAt(due, run) {
            pending.push({ due, run });
            return () => pending.pop();
          }
        } });
        const owner = B.createModel(() => {
          const port = B.usePort(timer);
          const receive = B.useCallback(event => { seen.push(event); }, []);
          B.useListen(port.tick, receive);
        }, undefined);
        timer.start();
        time = at;
        pending.shift().run();
        if (seen.length !== 1 || seen[0].sequence !== sequence || seen[0].scheduledAt !== scheduled ||
            seen[0].now !== at || pending.length !== 1 || pending[0].due !== next) {
          throw Error("Incorrect fractional Heartbeat at " + at);
        }
        owner.dispose();
        timer.dispose();
        if (pending.length) throw Error("Heartbeat left a pending timer");
      }
      const collector = createInspectionCollector();
      const model = B.createModel(() => 123);
      let sockets = 0;
      const bridge = connectInspectionBridge({ createSocket() { sockets++; throw Error("test transport"); } });
      console.log(JSON.stringify([runtimeInspector.enabled, collector.getModels().length,
        collector.getEvents().length > 0, bridge.collector.connected, sockets]));
      bridge.close();
      model.dispose();
      collector.disconnect();
    `);
    for (const [conditions, mode] of [
      [[], "default"], [["production"], "prod"], [["development"], "dev"],
      [["behavon-qa"], "qa"], [["production", "behavon-qa"], "qa"], [["development", "behavon-qa"], "qa"],
    ]) {
      const enabled = mode === "dev" || mode === "qa";
      const output = execFileSync(process.execPath, [...conditions.map((c) => "--conditions=" + c), entry], {
        cwd, env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8",
      });
      assert.deepEqual(JSON.parse(output), [enabled, enabled ? 1 : 0, enabled, false, enabled ? 2 : 0], conditions.join(","));
      const built = await build({
        root: cwd, configFile: false, logLevel: "silent", resolve: { conditions },
        build: { write: false, minify: false, rollupOptions: { input: entry } },
      });
      const modules = built.output.flatMap((chunk) => chunk.type === "chunk" ? Object.keys(chunk.modules) : []);
      if (mode === "prod") checkProductionConsumer(modules);
      else assert.throws(() => checkProductionConsumer(modules), /Missing production entry|Unexpected non-production/);
      const chunks = built.output.filter((item) => item.type === "chunk");
      if (mode !== "default") {
        const bundle = path.join(cwd, "consumer.mjs");
        assert.equal(chunks.length, 1);
        writeFileSync(bundle, chunks[0].code);
        const actual = execFileSync(process.execPath, ["--input-type=module", "-e",
          'globalThis.location = new URL("https://example.invalid/?behavon-qa=1&inspector=true"); await import("./consumer.mjs")'], {
          cwd, env: { ...process.env, NODE_ENV: mode === "prod" ? "development" : "production" }, encoding: "utf8",
        });
        assert.deepEqual(JSON.parse(actual), JSON.parse(output), "Bundled consumer " + conditions.join(","));
        console.log("[qa:verify]", conditions.join(","), Buffer.byteLength(chunks[0].code), "bytes (unminified)");
      }
      for (const name of ["index", "inspector", "time", "testing"]) {
        const suffix = "/behavon/dist/" + (mode === "default" ? "" : mode + "/") + name + ".js";
        assert(modules.some((id) => id.replaceAll("\\", "/").endsWith(suffix)), suffix);
      }
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

await verifyQaPackage(process.cwd());
console.log("[qa:verify] Installed Node and Vite conditions: OK");
