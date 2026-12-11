import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { collectReferencedDeclarations } from "./verify-pack-artifacts.mjs";

function fakePackage(files) {
  const dir = mkdtempSync(path.join(tmpdir(), "behavon-pack-decl-"));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

test("REVIEW-128: follows entry imports transitively, including imports of internal declarations", () => {
  const dir = fakePackage({
    "dist/index.d.ts": 'export type { A } from "./internal/a.js";\nimport type { B } from "./internal/b.js";\n',
    "dist/inspector.d.ts": 'export * from "./index.js";\nexport type C = import("./internal/c.js").C;\n',
    "dist/internal/a.d.ts": 'import type { D } from "./deep/d.js";\nexport type A = D;\n',
    "dist/internal/b.d.ts": "export type B = 1;\n",
    "dist/internal/c.d.ts": "export type C = 2;\n",
    "dist/internal/deep/d.d.ts": "export type D = 3;\n",
    "dist/internal/unused.d.ts": "export type U = 4;\n",
  });
  try {
    const found = collectReferencedDeclarations(dir, ["dist/index.d.ts", "dist/inspector.d.ts"]);
    assert.deepEqual([...found].sort(), [
      "dist/index.d.ts",
      "dist/inspector.d.ts",
      "dist/internal/a.d.ts",
      "dist/internal/b.d.ts",
      "dist/internal/c.d.ts",
      "dist/internal/deep/d.d.ts",
    ]);
    // A tarball file list that lacks one of them is caught by the required-path check.
    const packFiles = new Set(["dist/index.d.ts", "dist/inspector.d.ts", "dist/internal/a.d.ts", "dist/internal/b.d.ts", "dist/internal/c.d.ts"]);
    assert.deepEqual([...found].filter((f) => !packFiles.has(f)), ["dist/internal/deep/d.d.ts"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("REVIEW-128: stops on circular imports", () => {
  const dir = fakePackage({
    "dist/index.d.ts": 'export * from "./internal/x.js";\n',
    "dist/internal/x.d.ts": 'export * from "./y.js";\n',
    "dist/internal/y.d.ts": 'export * from "./x.js";\nexport * from "../index.js";\n',
  });
  try {
    const found = collectReferencedDeclarations(dir, ["dist/index.d.ts"]);
    assert.deepEqual([...found].sort(), ["dist/index.d.ts", "dist/internal/x.d.ts", "dist/internal/y.d.ts"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("REVIEW-128: an import that resolves to no declaration file fails", () => {
  const dir = fakePackage({ "dist/index.d.ts": 'export * from "./internal/missing.js";\n' });
  try {
    assert.throws(() => collectReferencedDeclarations(dir, ["dist/index.d.ts"]), /missing\.js/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
