// The measurement rounds of the verification plan. Run from the examples folder, one at a time,
// on an otherwise idle machine:
//   node ecs-verification/rounds.mjs base        reference scale, every implementation, forward then reverse order
//   node ecs-verification/rounds.mjs axes        one axis changed at a time, at the reference scale
//   node ecs-verification/rounds.mjs search      division-count search per implementation and activity ratio
//   node ecs-verification/rounds.mjs components  change profile, store write costs, lookups, paged column
//   node ecs-verification/rounds.mjs confirm     repeats the boundary counts that "search" found, three times each
//   node ecs-verification/rounds.mjs climb       continues one boundary that "confirm" left open
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { latency, logDir, run, search } from "./run.mjs";

// R1 is named by how it holds its stores. Every R1 here is the "array" strategy unless it says otherwise.
const implementations = {
  r0: { impl: "r0" },
  "r1-flat": { impl: "r1", held: "flat", flush: "auto" },
  "r1-flat-root": { impl: "r1", held: "flat", flush: "root" },
  "r1-rows": { impl: "r1", held: "rows", flush: "auto" },
  "r1-boxes": { impl: "r1", held: "boxes", flush: "auto" },
  "r1-row": { impl: "r1", strategy: "row" },
  "r1-label": { impl: "r1", strategy: "label" },
  "r2-bitset-flat": { impl: "r1", held: "flat", flush: "auto", variant: "bitset" },
  "r2-bitset-flat-root": { impl: "r1", held: "flat", flush: "root", variant: "bitset" },
  "r2-bitset-boxes": { impl: "r1", held: "boxes", flush: "auto", variant: "bitset" },
  "r2-range-flat-root": { impl: "r1", held: "flat", flush: "root", variant: "range" },
  "r2-double-flat-root": { impl: "r1", held: "flat", flush: "root", variant: "double" },
  "r2-lazy-flat-root": { impl: "r1", held: "flat", flush: "root", variant: "lazy" },
};

const ticks = { warmup: 240, ticks: 720 };
const [command, ...names] = process.argv.slice(2);
const selected = names.length > 0 ? names : undefined;

function pick(defaults) {
  const list = selected ?? defaults;
  for (const name of list) if (!(name in implementations)) throw new Error(`Unknown implementation ${name}`);
  return list;
}

if (command === "base") {
  const list = pick(["r0", "r1-flat", "r1-flat-root", "r1-rows", "r1-boxes", "r1-row", "r1-label"]);
  // Forward, then reverse, twice: no implementation always runs first or last.
  for (const order of [list, [...list].reverse(), list, [...list].reverse()]) {
    for (const name of order) {
      console.log(`# ${name}`);
      latency("verify-base", { ...implementations[name], ...ticks, ticks: 1200, save: 1 });
    }
  }
} else if (command === "candidates") {
  const list = pick([
    "r1-flat", "r2-bitset-flat", "r1-flat-root", "r2-bitset-flat-root", "r2-range-flat-root", "r2-double-flat-root",
    "r2-lazy-flat-root", "r1-boxes", "r2-bitset-boxes",
  ]);
  for (const active of [20, 10, 1]) {
    for (const order of [list, [...list].reverse()]) {
      for (const name of order) {
        console.log(`# ${name} active=${active}`);
        latency("verify-candidates", { ...implementations[name], ...ticks, active });
      }
    }
  }
} else if (command === "axes") {
  const axes = [
    {},
    { provinceDivisor: 2 }, { provinceDivisor: 4 }, { provinceDivisor: 8 },
    { countries: 99 }, { countries: 30 },
    { equipment: 50 }, { equipment: 12 },
    { battalions: 9, support: 2 },
  ];
  for (const name of pick(["r0", "r1-boxes", "r1-flat"])) {
    for (const axis of axes) {
      console.log(`# ${name}`);
      latency("verify-axes", { ...implementations[name], ...ticks, ...axis });
    }
  }
} else if (command === "search") {
  for (const name of pick(["r0", "r1-boxes", "r1-flat", "r1-label", "r2-bitset-flat-root"])) {
    for (const active of [20, 10, 1]) {
      console.log(`# ${name} active=${active}`);
      search(`verify-search-${name}`, { ...implementations[name], ...ticks, active });
    }
  }
} else if (command === "components") {
  for (const active of [20, 10, 1]) {
    for (const kind of ["profile", "storecost"]) {
      console.log(`# ${kind} active=${active}`);
      for (const record of run(kind, "verify-components", { active, divisions: 10_000 })) console.log(JSON.stringify(record));
    }
  }
  for (const kind of ["queries", "pages"]) {
    console.log(`# ${kind}`);
    for (const record of run(kind, "verify-components", { divisions: 10_000 })) console.log(JSON.stringify(record));
  }
} else if (command === "confirm") {
  // A search measures each count once, and one disturbed run moves a boundary. Here every boundary count
  // is measured three times, in passes hours apart (forward, reverse, forward over all implementations).
  // A count keeps a limit when the median of its three p99 values is within the limit. When the repeats
  // overturn a side of a boundary, the boundary moves one search step at a time until both sides hold.
  const repeats = 3;
  const limits = [100, 200];
  const round = "verify-confirm";
  const cells = [];
  for (const name of pick(["r0", "r1-boxes", "r1-flat-root", "r1-label", "r2-bitset-flat-root", "r1-flat"])) {
    const file = path.join(logDir(`verify-search-${name}`), "summary.jsonl");
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!line.includes('"ECS_VERIFY_SEARCH"')) continue;
      const record = JSON.parse(line);
      cells.push({ name, active: record.base.active, outcome: record.outcome, samples: new Map() });
    }
  }
  const measure = (cell, divisions) => {
    const result = latency(round, { ...implementations[cell.name], ...ticks, active: cell.active, divisions });
    if (!cell.samples.has(divisions)) cell.samples.set(divisions, []);
    cell.samples.get(divisions).push(result.all.p99);
  };
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const medianAt = (cell, divisions) => {
    while ((cell.samples.get(divisions)?.length ?? 0) < repeats) measure(cell, divisions);
    return median(cell.samples.get(divisions));
  };
  const points = [];
  for (const cell of cells) {
    const counts = new Set();
    for (const limit of limits) {
      if (cell.outcome[limit].keeps !== undefined) counts.add(cell.outcome[limit].keeps);
      counts.add(cell.outcome[limit].fails);
    }
    for (const divisions of [...counts].sort((a, b) => a - b)) points.push({ cell, divisions });
  }
  for (let pass = 0; pass < repeats; pass += 1) {
    console.log(`# pass ${pass + 1}`);
    for (const point of pass % 2 === 0 ? points : [...points].reverse()) measure(point.cell, point.divisions);
  }
  console.log("# boundaries");
  for (const cell of cells) {
    for (const limit of limits) {
      let { keeps, fails } = cell.outcome[limit];
      const step = fails - (keeps ?? 0);
      for (let moves = 0; moves < 6; moves += 1) {
        if (keeps !== undefined && medianAt(cell, keeps) > limit) {
          fails = keeps;
          keeps = keeps - step > 0 ? keeps - step : undefined;
        } else if (medianAt(cell, fails) <= limit) {
          keeps = fails;
          fails += step;
        } else break;
      }
      const record = {
        tag: "ECS_VERIFY_CONFIRM", name: cell.name, active: cell.active, limit, keeps, fails,
        keepsP99: keeps === undefined ? undefined : cell.samples.get(keeps), failsP99: cell.samples.get(fails),
        settled: (keeps === undefined || medianAt(cell, keeps) <= limit) && medianAt(cell, fails) > limit,
      };
      appendFileSync(path.join(logDir(round), "summary.jsonl"), JSON.stringify(record) + "\n");
      console.log(`CONFIRM ${JSON.stringify(record)}`);
    }
  }
} else if (command === "climb") {
  // Continues one boundary that "confirm" left open: from a count that keeps the limit, upward by a fixed
  // step, three runs per count, until the median p99 of a count exceeds the limit.
  //   node ecs-verification/rounds.mjs climb <implementation> <active> <limit> <first count> <step>
  const [name, active, limit, first, step] = [names[0], ...names.slice(1).map(Number)];
  if (!(name in implementations)) throw new Error(`Unknown implementation ${name}`);
  const round = "verify-confirm";
  let keeps;
  let keepsP99;
  for (let divisions = first; ; divisions += step) {
    const samples = [];
    for (let repeat = 0; repeat < 3; repeat += 1) {
      samples.push(latency(round, { ...implementations[name], ...ticks, active, divisions }).all.p99);
    }
    if ([...samples].sort((a, b) => a - b)[1] <= limit) {
      keeps = divisions;
      keepsP99 = samples;
      continue;
    }
    const record = { tag: "ECS_VERIFY_CLIMB", name, active, limit, keeps, fails: divisions, keepsP99, failsP99: samples };
    appendFileSync(path.join(logDir(round), "summary.jsonl"), JSON.stringify(record) + "\n");
    console.log(`CLIMB ${JSON.stringify(record)}`);
    break;
  }
} else {
  throw new Error("Usage: rounds.mjs base|candidates|axes|search|components|confirm|climb [implementation ...]");
}
