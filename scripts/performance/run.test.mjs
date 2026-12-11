import test from "node:test";
import assert from "node:assert/strict";
import { stats, distribution, compare, run } from "./run.mjs";

test("nearest-rank p95 and median absolute deviation", () => {
  assert.deepEqual(stats([7,1,3,100]), { median:5, mad:3, p95:100 });
  assert.equal(stats(Array.from({ length:20 }, (_,i) => i+1)).p95, 19);
  assert.throws(() => distribution([{ batch:1 }, {}]));
  assert.throws(() => distribution([{ batch:NaN }]));
});

test("reject mismatches and corrupt distributions", async () => {
  const a = await run("D1", 3, 1);
  const b = structuredClone(a);
  const item = b.rows["D1/vary"];
  item.samples.forEach(x => x.batch += 1);
  item.stats = distribution(item.samples);
  assert.ok(Math.abs(compare(a,b)["D1/vary"].batch.delta - 1) < 1e-9);
  item.outcome.evaluations++;
  assert.equal(compare(a,b)["D1/vary"].evaluations.after, 1);
  item.outcome.value++;
  assert.throws(() => compare(a,b));
  item.outcome.value--;
  item.stats.batch.median++;
  assert.throws(() => compare(a,b));
  b.config.seed++;
  assert.throws(() => compare(a,b), /config/);
  await assert.rejects(run("D13"));
});

test("production, development and independent probe contracts", async () => {
  const { rows } = await run("all", 3, 1);
  for (let i = 1; i <= 12; i++) assert.ok(Object.keys(rows).some(k => k.startsWith("D"+i+"/")));
  for (const row of Object.values(rows)) {
    assert.equal(row.samples.length, 3);
    assert.ok(row.samples.every(x => x.batch >= 0 && x.setup >= 0));
  }
  const count = (name, key, n) => {
    for (const sample of rows[name+"/probe"].samples) assert.equal(sample[key], n, name+" "+key);
  };
  for (const mode of ["vary","repeat"]) {
    for (const id of ["D2","D3","D4"]) assert.equal(rows[id+"/"+mode].outcome.value, rows["D1/"+mode].outcome.value);
  }
  assert.equal(rows["D1/sync-vary"].outcome.value, rows["D2/sync-vary"].outcome.value);
  count("D3/repeat","batch.prepareModel.calls",256);
  count("D3/repeat","batch.commitTransaction.calls",1);
  count("D3/caller-guard","batch.prepareModel.calls",1);
  count("D4/vary","batch.useReducer reducer.calls",256);
  count("D5/hit-used","batch.sameDependencies.calls",256);
  count("D5/hit-used","batch.useMemo factory.calls",undefined);
  count("D5/miss-unused","batch.useMemo factory.calls",256);
  count("D6/128-1-cleanup","batch.useEffect.calls",8192);
  count("D6/128-1-cleanup","batch.useEffect cleanup.calls",64);
  count("D6/128-1-cleanup","batch.activateEffect.calls",64);
  count("D6/128-1-cleanup","batch.effectNext.calls",64);
  count("D6/128-128-cleanup","batch.effectNext.calls",8192);
  count("D7/16-repeat","batch.listener.calls",16);
  count("D7/16-vary","batch.listener.calls",4096);
  count("D8/32-1-rows0","batch.lookupSort.calls",64);
  count("D9/32-1-rows0","batch.register.calls",32);
  count("D9/32-1-rows0","disconnect.invalidateConnection.calls",32);
  count("D10/commit-32-32","batch.captureEvaluationAttempt.calls",1024);
  count("D10/commit-32-32","batch.entries",0);
  count("D10/rollback-32-32","batch.transactionRollback.calls",32);
  count("D11/eager","batch.prepareModel.calls",1);
  count("D11/deferred","dispose.disposeInstance.calls",1);
  assert.deepEqual(rows["D11/eager"].outcome, rows["D11/deferred"].outcome);
  assert.equal(rows["D12/prod-count"].outcome.events,0);
  assert.ok(rows["D12/dev-count"].outcome.events > 0);
  assert.equal(rows["D12/dev-count"].outcome.events, rows["D12/dev-observe"].outcome.events);
  assert.equal(globalThis.__behavonDiagnostic, undefined);
});
