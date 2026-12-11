import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readJson = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));

test("every TypeScript entry in package.json exports is packed", () => {
  // An entry built from src has its types in dist; ./eslint is a JavaScript file outside dist.
  const entries = Object.values(readJson("package.json").exports)
    .map(({ types }) => /^\.\/dist\/(.+)\.d\.ts$/.exec(types ?? "")?.[1])
    .filter((name) => name !== undefined)
    .map((name) => `src/${name}.ts`);
  assert.ok(entries.includes("src/index.ts"), "no TypeScript entry was found in package.json exports");

  const { include } = readJson("repomix.config.json");
  assert.deepEqual(entries.filter((entry) => !include.includes(entry)), [], "entries missing from repomix.config.json include");
});
