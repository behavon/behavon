import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

type Config = Record<string, string | number>;

const here = dirname(fileURLToPath(import.meta.url));
const runner = pathToFileURL(join(here, "run.mjs")).href;
const { parseArgs, checkKeys, checkValues, envNames, label, measurementEnv, search } = (await import(/* @vite-ignore */ runner)) as {
  parseArgs: (argv: readonly string[]) => Config;
  checkKeys: (config: Config) => void;
  checkValues: (config: Config) => void;
  search: (round: string, base: Config) => unknown;
  envNames: Record<string, string>;
  label: (config: Config) => string;
  measurementEnv: (kind: string, config: Config, extraEnv?: Config, base?: Record<string, string>) => Record<string, string>;
};

/** Splits a command line on spaces; the README commands use no quoting. */
const words = (line: string) => line.trim().split(/\s+/);

describe("run.mjs parseArgs", () => {
  it("keeps a round name made of digits as the string it was given", () => {
    expect(parseArgs(["--round", "33", "--impl", "r1"])).toEqual({ round: "33", impl: "r1" });
    expect(parseArgs(["--round", "007"]).round).toBe("007");
    expect(parseArgs(["--round", "verify33"]).round).toBe("verify33");
  });

  it("still reads the numeric options as numbers", () => {
    const config = parseArgs(["--divisions", "10000", "--active", "20", "--strategy", "label"]);
    expect(config).toEqual({ divisions: 10000, active: 20, strategy: "label" });
    expect(String(config.divisions)).toBe("10000");
  });

  it("rejects an option without a value", () => {
    expect(() => parseArgs(["--round"])).toThrow("Missing value for --round");
    expect(() => parseArgs(["--divisions="])).toThrow("Missing value for --divisions");
  });

  it("rejects the four forms of the backlog scenario", () => {
    expect(() => parseArgs(words("--round v --impl r1 --division 80000 --activ 20"))).toThrow("Unknown option --division");
    expect(() => parseArgs(["--activ", "20"])).toThrow("Unknown option --activ");
    expect(() => parseArgs(["--Divisions", "5"])).toThrow("Unknown option --Divisions");
    expect(() => parseArgs(["--impl", "--divisions", "80000", "20"])).toThrow("Missing value for --impl");
    expect(() => parseArgs(["divisions", "5"])).toThrow("Expected an option starting with --, got divisions");
    expect(() => parseArgs(["--divisions=80000", "--activ=20"])).toThrow("Unknown option --activ");
  });

  it("reads the --name=value form, whose value may start with --", () => {
    expect(parseArgs(["--divisions=80000", "--active=20", "--round", "x"])).toEqual({ divisions: 80000, active: 20, round: "x" });
    expect(parseArgs(["--variant=--odd"])).toEqual({ variant: "--odd" });
  });

  it("rejects an option given twice in either form", () => {
    expect(() => parseArgs(["--divisions", "5", "--divisions", "6"])).toThrow("Option --divisions is given more than once");
    expect(() => parseArgs(["--divisions=5", "--divisions", "6"])).toThrow("Option --divisions is given more than once");
  });

  it("accepts the round, the variant and every measured option", () => {
    expect(parseArgs(["--round", "x", "--variant", "bitset", "--impl", "r1", "--held", "boxes"]))
      .toEqual({ round: "x", variant: "bitset", impl: "r1", held: "boxes" });
  });

  it("passes --repeats on, clears a leftover value, and names it in the log label", () => {
    const config = parseArgs(["--repeats", "5", "--divisions", "100"]);
    expect(measurementEnv("queries", config, {}, {}).ECS_VERIFY_REPEATS).toBe("5");
    expect(measurementEnv("queries", { divisions: 100 }, {}, { ECS_VERIFY_REPEATS: "9" }).ECS_VERIFY_REPEATS).toBeUndefined();
    expect(label(config)).toBe("repeats=5,divisions=100");
  });

  it("parses every command shown in the READMEs", () => {
    let count = 0;
    for (const readme of ["README.md", "README.ko.md"]) {
      for (const line of readFileSync(join(here, readme), "utf8").split(/\r?\n/)) {
        const match = /node (?:examples\/)?ecs-verification\/run\.mjs\s+\w+\s+(.*)$/.exec(line);
        if (!match) continue;
        expect(() => parseArgs(words(match[1])), line).not.toThrow();
        count += 1;
      }
    }
    expect(count).toBeGreaterThanOrEqual(8);
  });

  it("knows every key that rounds.mjs passes to run, latency and search", () => {
    // Template strings become plain strings, so their ${...} is not read as an object literal.
    const source = readFileSync(join(here, "rounds.mjs"), "utf8").replaceAll(/`[^`]*`/g, '""');
    const bodies = [
      ...source.slice(source.indexOf("const implementations"), source.indexOf("const ticks")).matchAll(/\{([^{}]*)\}/g),
      ...source.matchAll(/const ticks = \{([^{}]*)\}/g),
      ...source.slice(source.indexOf("const axes"), source.indexOf("];", source.indexOf("const axes"))).matchAll(/\{([^{}]*)\}/g),
      ...source.matchAll(/\b(?:latency|run|search)\([^{}]*?\{([^{}]*)\}/g),
    ].map((match) => match[1]);
    const keys = new Set<string>();
    for (const body of bodies) {
      for (const entry of body.split(",").map((part) => part.trim())) {
        if (entry === "" || entry.startsWith("...")) continue;
        keys.add(/^"?([\w-]+)"?/.exec(entry)![1]);
      }
    }
    expect([...keys].sort()).toEqual(expect.arrayContaining(["active", "divisions", "held", "impl", "save", "ticks", "variant"]));
    for (const key of keys) expect(() => checkKeys({ [key]: 1 }), key).not.toThrow();
    expect(Object.keys(envNames)).toContain("repeats");
  });

  it("BUG-199: rejects a value the measurement would not read as given", () => {
    expect(() => parseArgs(["--journal", "true"])).toThrow("--journal must be one of 1, 0");
    expect(() => parseArgs(["--save", "yes"])).toThrow("--save must be one of 1, 0");
    expect(() => parseArgs(["--impl", "r1", "--strategy", "lable"])).toThrow("--strategy must be one of array, label, row");
    expect(() => parseArgs(["--flush", "rot"])).toThrow("--flush must be one of index, root, auto");
    expect(() => parseArgs(["--held", "bxes"])).toThrow("--held must be one of flat, rows, boxes");
    expect(() => parseArgs(["--impl", "r2"])).toThrow("--impl must be one of r0, r1");
    expect(() => checkValues({ journal: "true" })).toThrow("--journal must be one of 1, 0");
    expect(() => checkValues({ save: 1, journal: "1", impl: "r1", strategy: "row", flush: "auto", held: "boxes" })).not.toThrow();
    expect(parseArgs(["--save", "1", "--journal", "0"])).toEqual({ save: 1, journal: 0 });
  });
});

describe("run.mjs search", () => {
  it("BUG-198: rejects --divisions before any measurement starts", () => {
    expect(() => search("x", { divisions: 500 })).toThrow("search does not take --divisions");
  });
});
