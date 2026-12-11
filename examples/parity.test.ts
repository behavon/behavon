import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const root = dirname(fileURLToPath(import.meta.url));

function subdirsOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
}

describe("examples en/ko parity and demo build verification", () => {
  it("keeps identical example directories in examples/ko and examples/en", () => {
    expect(subdirsOf(join(root, "en"))).toEqual(subdirsOf(join(root, "ko")));
  });

  it("ensures every example directory in ko and en has at least one test file", () => {
    for (const lang of ["ko", "en"] as const) {
      for (const name of subdirsOf(join(root, lang))) {
        const tests = filesOf(join(root, lang, name)).filter((file) => /\.test\.tsx?$/.test(file));
        expect(tests.length, `${lang}/${name} should have at least one test file`).toBeGreaterThan(0);
      }
    }
  });

  it("ensures every *-view.tsx in ko and en has a matching *-view.test.tsx", () => {
    for (const lang of ["ko", "en"] as const) {
      for (const name of subdirsOf(join(root, lang))) {
        const dir = join(root, lang, name);
        for (const file of filesOf(dir)) {
          if (!file.endsWith("-view.tsx")) continue;
          const expectedTest = file.replace(/\.tsx$/, ".test.tsx");
          expect(existsSync(join(dir, expectedTest)), `missing ${lang}/${name}/${expectedTest}`).toBe(true);
        }
      }
    }
  });

  it("keeps *-view.tsx parity between ko and en", () => {
    for (const name of subdirsOf(join(root, "ko"))) {
      const koViews = filesOf(join(root, "ko", name)).filter((file) => file.endsWith("-view.tsx")).sort();
      const enViews = filesOf(join(root, "en", name)).filter((file) => file.endsWith("-view.tsx")).sort();
      expect(enViews, `examples/en/${name} and examples/ko/${name} must hold the same *-view.tsx files`).toEqual(koViews);
    }
  });

  for (const lang of ["ko", "en"] as const) {
    it(`builds the ${lang} demo app cleanly with Vite`, async () => {
      const output = await build({
        configFile: join(root, lang, "demo", "vite.config.ts"),
        logLevel: "silent",
        build: { write: false },
      });
      const outputs = Array.isArray(output) ? output : [output];
      const chunks = outputs.flatMap((bundle) => ("output" in bundle ? bundle.output : []));
      expect(chunks.some((item) => item.type === "chunk" && item.isEntry)).toBe(true);
      expect(chunks.map(item => item.fileName)).toEqual(expect.arrayContaining(["benchmark.html", "benchmark.js"]));
    }, 30_000);
  }
});
