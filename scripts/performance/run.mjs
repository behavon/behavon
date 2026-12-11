import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { cpus, release } from "node:os";
import { cases } from "./cases.mjs";
import { digest, probeBuild } from "./probes.mjs";

export function stats(xs) {
  const sorted = xs.toSorted((a,b) => a-b);
  const median = a => (a[Math.floor((a.length-1)/2)] + a[Math.floor(a.length/2)])/2;
  const mid = median(sorted);
  return { median: mid, mad: median(xs.map(x => Math.abs(x-mid)).sort((a,b) => a-b)),
    p95: sorted[Math.ceil(.95*xs.length)-1] };
}

export function distribution(samples) {
  const result = {};
  const keys = Object.keys(samples[0]).sort();
  for (const sample of samples) assert.deepEqual(Object.keys(sample).sort(), keys);
  for (const key of keys) {
    const values = samples.map(x => x[key]);
    assert.ok(values.every(Number.isFinite), key);
    result[key] = stats(values);
  }
  return result;
}

function artifacts() {
  const hashes = {};
  for (const build of ["prod", "dev"]) {
    const dir = "dist/" + build;
    for (const path of readdirSync(dir, { recursive: true }).sort()) {
      if (!/\.js(\.map)?$/.test(path)) continue;
      const file = (dir + "/" + path).replaceAll("\\", "/");
      const data = readFileSync(file, "utf8");
      assert.doesNotMatch(data, /__behavonDiagnostic|scripts[\\/]performance|behavon-diagnostic/);
      if (file.endsWith(".map")) {
        assert.ok(JSON.parse(data).sources.every(s => !s.includes("scripts/performance")));
      } else hashes[file] = digest(data);
    }
    assert.ok(hashes[dir+"/index.js"] && hashes[dir+"/inspector.js"]);
  }
  return hashes;
}

async function sample(task, module, probe) {
  const raw = {};
  let phase = "setup";
  if (probe) globalThis.__behavonDiagnostic = (key, start, entries) => {
    const elapsed = performance.now() - start;
    const name = phase + "." + key;
    raw[name] = (raw[name] ?? 0) + elapsed;
    raw[name+".calls"] = (raw[name+".calls"] ?? 0) + 1;
    if (key === "captureEvaluationAttempt") raw[phase+".entries"] = (raw[phase+".entries"] ?? 0) + entries;
  };
  let work;
  try {
    const before = performance.now();
    work = task.factory(module.B, module.I);
    raw.setup = performance.now() - before;
    const heap = process.memoryUsage().heapUsed;
    phase = "batch";
    const start = performance.now();
    if (task.name.startsWith("sync-")) {
      for (let i = 1; i <= task.n; i++) work.step(i);
    } else {
      for (let i = 1; i <= task.n; i++) await work.step(i);
    }
    raw.batch = performance.now() - start;
    raw.heapDeltaBytes = process.memoryUsage().heapUsed - heap;
    for (const [name, fn] of Object.entries(work.phases ?? {})) {
      phase = name;
      const t = performance.now();
      fn();
      raw[name] = performance.now() - t;
    }
    if (probe) globalThis.__behavonDiagnostic = () => {};
    return { raw, outcome: work.verify(task.n) ?? {} };
  } finally {
    work?.close?.();
    if (probe) delete globalThis.__behavonDiagnostic;
  }
}

export async function run(filter = "all", rounds = 11, warmup = 3) {
  assert.ok(Number.isSafeInteger(rounds) && rounds >= 3 && Number.isSafeInteger(warmup) && warmup >= 1);
  const tasks = [];
  cases((id, name, factory, n = 256, build = "prod") => {
    if (filter === "all" || filter === id) tasks.push({ id, name, factory, n, build });
  });
  assert.ok(tasks.length, "Expected all or D1..D12");
  const hashes = artifacts();
  const modules = {};
  for (const build of ["prod","dev"]) modules[build] = {
    B: (await import("../../dist/"+build+"/index.js")).default,
    I: await import("../../dist/"+build+"/inspector.js"),
  };
  const timer = [];
  for (let i = 0; i < 1000; i++) {
    const t = performance.now();
    timer.push(performance.now()-t);
  }
  const environment = { node: process.version, v8: process.versions.v8, platform: process.platform,
    arch: process.arch, os: release(), cpu: cpus()[0].model, flags: process.execArgv,
    options: process.env.NODE_OPTIONS ?? "" };
  const config = { filter, rounds, warmup, seed: 2901, unit: "ms per batch", schema: 1 };
  const rows = {};
  let seed = config.seed;
  for (const probe of [false, true]) {
    const selected = tasks.filter(t => !probe || !["D1","D12"].includes(t.id));
    if (!selected.length) continue;
    if (probe) {
      modules.probe = await probeBuild();
      hashes.probe = modules.probe.hash;
    }
    for (let round = -warmup; round < rounds; round++) {
      for (let i = selected.length-1; i > 0; i--) {
        seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
        const j = seed % (i+1);
        [selected[i], selected[j]] = [selected[j], selected[i]];
      }
      for (const [order, task] of selected.entries()) {
        const key = task.id+"/"+task.name;
        const build = probe ? "probe" : task.build;
        const row = rows[key+(probe ? "/probe" : "")] ??= { build, n: task.n, samples: [] };
        try {
          const { raw, outcome } = await sample(task, modules[build], probe);
          row.outcome ??= outcome;
          assert.deepEqual(outcome, rows[key].outcome);
          if (round >= 0) row.samples.push({ ...raw, order });
        } catch (error) {
          throw new Error(key+" "+build+" round "+round, { cause: error });
        }
      }
    }
  }
  for (const row of Object.values(rows)) row.stats = distribution(row.samples);
  const harness = Object.fromEntries(["run","cases","probes"].map(name =>
    [name, digest(readFileSync(new URL("./"+name+".mjs", import.meta.url)))]));
  return { date: new Date(), config, environment, timer: stats(timer), harness, hashes, rows };
}

export function compare(a,b) {
  for (const key of ["config","environment","harness"]) assert.deepEqual(a[key], b[key], key);
  assert.deepEqual(Object.keys(a.rows).sort(), Object.keys(b.rows).sort());
  const result = {};
  for (const [key, row] of Object.entries(a.rows)) {
    const next = b.rows[key];
    const semantic = ({ evaluations, computed, ...rest }) => rest;
    assert.deepEqual([row.n,row.build,semantic(row.outcome)], [next.n,next.build,semantic(next.outcome)], key);
    for (const entry of [row,next]) {
      assert.equal(entry.samples.length, a.config.rounds);
      assert.deepEqual(entry.stats, distribution(entry.samples));
    }
    result[key] = {};
    for (const field of ["evaluations","computed"]) {
      if (field in row.outcome) result[key][field] = { before:row.outcome[field], after:next.outcome[field] };
    }
    result[key].added = Object.keys(next.stats).filter(k => !(k in row.stats));
    result[key].removed = Object.keys(row.stats).filter(k => !(k in next.stats));
    for (const [phase,s] of Object.entries(row.stats)) {
      const t = next.stats[phase];
      if (phase === "order" || !t) continue;
      result[key][phase] = { before:s.median, after:t.median, delta:t.median-s.median,
        percent:s.median ? 100*(t.median/s.median-1) : null };
    }
  }
  return result;
}

if (import.meta.main) {
  const [filter = "all", path = "plan/behavon-diagnostics.json", count] = process.argv.slice(2);
  if (filter === "compare") {
    const load = file => JSON.parse(readFileSync(file,"utf8"));
    console.log(JSON.stringify(compare(load(path),load(count))));
  } else {
    const report = await run(filter, count === undefined ? 11 : Number(count));
    writeFileSync(path, JSON.stringify(report)+"\n");
    console.table(Object.entries(report.rows).filter(([k]) => !k.endsWith("/probe")).sort()
      .map(([key,r]) => ({ key, n:r.n, ...r.stats.batch })));
  }
}
