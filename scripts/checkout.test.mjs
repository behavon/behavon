import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("fresh autocrlf checkout preserves README LF and binary bytes", t => {
  const cwd = mkdtempSync(join(tmpdir(), "behavon-checkout-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "core.autocrlf=true",
    "-c", "core.safecrlf=false", ...args], { cwd });
  git("init", "-q");
  copyFileSync(new URL("../.gitattributes", import.meta.url), join(cwd, ".gitattributes"));
  // Text-like bytes ensure auto detection alone cannot protect these extensions.
  const bytes = Buffer.from("a\r\nb\nc\r\n");
  const icons = ["icon.png", "icon.ico", "icon.icns"];
  for (const file of icons) writeFileSync(join(cwd, file), bytes);
  writeFileSync(join(cwd, "README.md"), "one\ntwo\n");
  git("add", "--force", ".");
  git("checkout-index", "--all", "--prefix=fresh/");
  assert.equal(readFileSync(join(cwd, "fresh/README.md"), "utf8"), "one\ntwo\n");
  for (const file of icons) assert.deepEqual(readFileSync(join(cwd, "fresh", file)), bytes, file);
});
