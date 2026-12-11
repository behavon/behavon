import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BEHAVON_DOCS_HOOKS } from "../src/docs-resources.js";

// DOC-074: every Hook documented in docs/en/api has an entry in the embedded Hook catalog.
describe("BEHAVON_DOCS_HOOKS", () => {
  it("lists every docs/en/api use*.md Hook", () => {
    const apiDir = fileURLToPath(new URL("../../../docs/en/api/", import.meta.url));
    const hooks = readdirSync(apiDir)
      .filter((name) => /^use.*\.md$/.test(name))
      .map((name) => name.slice(0, -".md".length));
    expect(hooks.length).toBeGreaterThan(0);
    const missing = hooks.filter((hook) => !BEHAVON_DOCS_HOOKS.includes(`\`${hook}\``));
    expect(missing).toEqual([]);
  });
});
