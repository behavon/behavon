// Runs the measurement runner, one configuration per process, and keeps every raw log.
//
//   node ecs-verification/run.mjs point  --round verify33 --impl r1 --divisions 10000 --active 20
//   node ecs-verification/run.mjs search --round verify34 --impl r0 --active 20
//   node ecs-verification/run.mjs long   --round verify36 --impl r1 --divisions 80000 --active 20
//
// Run from the examples folder. Logs go to ../test-results/ecs/<round>/.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const examples = fileURLToPath(new URL("..", import.meta.url));
const vitest = path.join(examples, "node_modules/vitest/vitest.mjs");

export const envNames = {
  impl: "ECS_VERIFY_IMPL",
  divisions: "ECS_VERIFY_DIVISIONS",
  active: "ECS_VERIFY_ACTIVE",
  provinceDivisor: "ECS_VERIFY_PROVINCE_DIVISOR",
  countries: "ECS_VERIFY_COUNTRIES",
  equipment: "ECS_VERIFY_EQUIPMENT",
  battalions: "ECS_VERIFY_BATTALIONS",
  support: "ECS_VERIFY_SUPPORT",
  seed: "ECS_VERIFY_SEED",
  warmup: "ECS_VERIFY_WARMUP",
  ticks: "ECS_VERIFY_TICKS",
  window: "ECS_VERIFY_WINDOW",
  strategy: "ECS_VERIFY_STRATEGY",
  flush: "ECS_VERIFY_FLUSH",
  autoDivisor: "ECS_VERIFY_AUTO_DIVISOR",
  journal: "ECS_VERIFY_JOURNAL",
  held: "ECS_VERIFY_HELD",
  save: "ECS_VERIFY_SAVE",
  repeats: "ECS_VERIFY_REPEATS",
};

const componentKinds = new Set(["profile", "storecost", "queries", "pages"]);

export function logDir(round) {
  const dir = path.join(examples, "../test-results/ecs", round);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The environment of one measurement process. */
export function measurementEnv(kind, config, extraEnv = {}, base = process.env) {
  const env = { ...base, NODE_ENV: "production", ECS_VERIFY: kind, ...extraEnv };
  // A variable left over from the caller's shell must not leak into a run that does not set it.
  for (const variable of Object.values(envNames)) delete env[variable];
  for (const [key, value] of Object.entries(config)) {
    if (key in envNames) env[envNames[key]] = String(value);
  }
  // An experimental build is selected by name and loaded through its own Vitest config.
  delete env.ECS_VERIFY_VARIANT;
  if (config.variant !== undefined) env.ECS_VERIFY_VARIANT = String(config.variant);
  return env;
}

export function label(config) {
  return Object.entries(config)
    .filter(([key]) => key in envNames || key === "variant")
    .map(([key, value]) => `${key}=${value}`)
    .join(",");
}

let sequence = 0;

/** Runs one configuration in a fresh process. Returns the parsed result lines. */
export function run(kind, round, config, extraEnv = {}) {
  checkKeys(config);
  checkValues(config);
  const dir = logDir(round);
  // Continue after the logs already in the folder, so a later invocation never overwrites one.
  sequence = Math.max(sequence, readdirSync(dir).filter((name) => name.endsWith(".log")).length) + 1;
  const name = `${String(sequence).padStart(3, "0")}-${kind}-${label(config).replaceAll(/[^a-zA-Z0-9=,.-]/g, "_")}`;
  const env = measurementEnv(kind, config, extraEnv);
  const vitestConfig = config.variant === undefined ? "vitest.config.ts" : "ecs-verification/candidate.vitest.config.mjs";
  const started = Date.now();
  const file = path.join(dir, `${name}.log`);
  let output = "";
  // Vitest sometimes fails before it collects the file ("failed to find the current suite").
  // Such a run measured nothing, so it is started again after a pause. Its output stays in the log.
  for (let attempt = 1; ; attempt += 1) {
    const child = spawnSync(process.execPath, [
      vitest, "run", `ecs-verification/${componentKinds.has(kind) ? "components" : "measure"}.test.ts`,
      "--config", vitestConfig,
      "--mode", "production", "--maxWorkers=1", "--silent=false", "--reporter=verbose",
    ], { cwd: examples, env, encoding: "utf8", maxBuffer: 1 << 28 });
    output += `${child.stdout}\n${child.stderr}\n`;
    writeFileSync(file, output);
    if (child.status === 0) break;
    const collected = /ECS_VERIFY_|Tests {2}\d+ (passed|failed)/.test(`${child.stdout}`);
    if (collected || attempt === 8) throw new Error(`Run failed (${child.status}). See ${file}`);
    // Starting again at once fails the same way; the failure passes after some seconds.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
  }
  const records = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^(ECS_VERIFY_[A-Z]+) (\{.*\})$/.exec(line);
    if (match) records.push({ tag: match[1], ...JSON.parse(match[2]) });
  }
  if (records.length === 0) throw new Error(`No result line in ${file}`);
  const seconds = Math.round((Date.now() - started) / 1000);
  appendFileSync(path.join(dir, "summary.jsonl"), records.map((record) =>
    JSON.stringify({ log: path.basename(file), seconds, ...record })).join("\n") + "\n");
  return records;
}

export function latency(round, config) {
  const [result] = run("latency", round, config);
  const { all, light, heavy } = result;
  console.log(`${label(config)} | all p99 ${all.p99} median ${all.median} max ${all.max} | light p99 ${light.p99} | `
    + `heavy median ${heavy.median} p99 ${heavy.p99} | live ${result.liveMean} | heap ${result.heapAfterMiB}MiB`);
  return result;
}

/** Throws for a configuration key the runner would not pass on, so a typo never measures the default scale. */
export function checkKeys(config) {
  for (const key of Object.keys(config)) {
    if (!(key in envNames) && key !== "round" && key !== "variant") {
      throw new Error(`Unknown option --${key}. Known options: --round, --variant, ${Object.keys(envNames).map((name) => `--${name}`).join(", ")}`);
    }
  }
}

const allowedValues = {
  impl: ["r0", "r1"],
  strategy: ["array", "label", "row"],
  flush: ["index", "root", "auto"],
  held: ["flat", "rows", "boxes"],
  journal: ["1", "0"],
  save: ["1", "0"],
};

/** Throws for a value the measurement would not read as given, so a typo never measures another configuration. */
export function checkValues(config) {
  for (const [key, allowed] of Object.entries(allowedValues)) {
    if (Object.hasOwn(config, key) && !allowed.includes(String(config[key]))) {
      throw new Error(`--${key} must be one of ${allowed.join(", ")}, got ${config[key]}`);
    }
  }
}

export function parseArgs(argv) {
  const config = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) throw new Error(`Expected an option starting with --, got ${argv[i]}`);
    // `--name=value` carries its value in the same token, so that value may itself start with --.
    const equals = argv[i].indexOf("=");
    const key = argv[i].slice(2, equals === -1 ? undefined : equals);
    const option = `--${key}`;
    checkKeys({ [key]: true });
    if (Object.hasOwn(config, key)) throw new Error(`Option ${option} is given more than once`);
    let raw;
    if (equals === -1) {
      raw = argv[i + 1];
      if (raw === undefined || raw.startsWith("--")) throw new Error(`Missing value for ${option}`);
      i += 1;
    } else {
      raw = argv[i].slice(equals + 1);
      if (raw === "") throw new Error(`Missing value for ${option}`);
    }
    // The round is a folder name, so it stays a string even when it is all digits.
    config[key] = key !== "round" && /^\d+$/.test(raw) ? Number(raw) : raw;
  }
  checkValues(config);
  return config;
}

/**
 * Division-count search of one implementation at one activity ratio (plan 4.3, step 3).
 * Doubling or halving from the reference scale finds a keeping and a failing count for each limit;
 * three bisections narrow the boundary. One run serves both limits, because it reports the p99 itself.
 */
export function search(round, base, limits = [100, 200], startDivisions = 10_000) {
  if (Object.hasOwn(base, "divisions")) {
    throw new Error(`search does not take --divisions; it searches the division count itself, starting at ${startDivisions}`);
  }
  const measured = new Map();
  const p99At = (divisions) => {
    if (!measured.has(divisions)) measured.set(divisions, latency(round, { ...base, divisions }).all.p99);
    return measured.get(divisions);
  };
  const outcome = {};
  for (const limit of limits) {
    let keeps;
    let fails;
    let divisions = startDivisions;
    if (p99At(divisions) <= limit) {
      keeps = divisions;
      while (fails === undefined) {
        divisions *= 2;
        if (p99At(divisions) <= limit) keeps = divisions;
        else fails = divisions;
      }
    } else {
      fails = divisions;
      while (keeps === undefined && divisions > 100) {
        divisions = Math.max(100, Math.floor(divisions / 2));
        if (p99At(divisions) <= limit) keeps = divisions;
        else fails = divisions;
      }
    }
    if (keeps !== undefined) {
      for (let step = 0; step < 3; step += 1) {
        const middle = Math.round((keeps + fails) / 2);
        if (p99At(middle) <= limit) keeps = middle;
        else fails = middle;
      }
    }
    outcome[limit] = { keeps, fails, keepsP99: keeps === undefined ? undefined : measured.get(keeps), failsP99: measured.get(fails) };
    console.log(`SEARCH ${label(base)} limit ${limit}ms: keeps ${keeps} fails ${fails}`);
  }
  const record = { tag: "ECS_VERIFY_SEARCH", base, outcome, measured: [...measured].sort((a, b) => a[0] - b[0]) };
  appendFileSync(path.join(logDir(round), "summary.jsonl"), JSON.stringify(record) + "\n");
  return record;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const { round = "verify", ...config } = parseArgs(rest);
  if (command === "point") latency(round, config);
  else if (command === "search") search(round, config);
  else if (["long", "allocation", "cpu", ...componentKinds].includes(command)) {
    for (const record of run(command, round, config)) console.log(JSON.stringify(record));
  } else throw new Error("Usage: run.mjs point|search|long|allocation|cpu|profile|storecost|queries|pages --round <name> [--key value ...]");
}
