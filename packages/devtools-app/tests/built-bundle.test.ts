import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The other tests render the sources, where the test config resolves one React for every import.
// This one builds the frontend with the app's own vite.config.ts and runs the built bundle, so it
// fails when the bundle cannot render (BUG-202: two React copies in the bundle left #root empty).

const appDir = path.resolve(import.meta.dirname, "..");
let workDir = "";
let bundlePath = "";

beforeAll(async () => {
  // Inside the package, where the test runner can import the result.
  const cacheDir = path.join(appDir, "node_modules", ".cache");
  mkdirSync(cacheDir, { recursive: true });
  workDir = mkdtempSync(path.join(cacheDir, "built-bundle-"));
  const outDir = path.join(workDir, "dist");
  await build({
    root: appDir,
    configFile: path.join(appDir, "vite.config.ts"),
    logLevel: "silent",
    build: { outDir, emptyOutDir: true },
  });
  const assets = path.join(outDir, "assets");
  const scripts = readdirSync(assets).filter((name) => name.endsWith(".js"));
  expect(scripts).toHaveLength(1);
  // Node reads a .js file outside a package as CommonJS; the bundle is an ES module.
  bundlePath = path.join(workDir, "bundle.mjs");
  copyFileSync(path.join(assets, scripts[0]), bundlePath);
}, 120_000);

afterAll(() => {
  if (workDir !== "") rmSync(workDir, { recursive: true, force: true });
});

describe("built frontend bundle", () => {
  it("renders the DevTools screen into #root without an uncaught error", async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const uncaught: string[] = [];
    const onError = (event: ErrorEvent): void => {
      uncaught.push(String((event.error as Error | undefined)?.message ?? event.message));
    };
    const onRejection = (event: PromiseRejectionEvent): void => {
      uncaught.push(String((event.reason as Error | undefined)?.message ?? event.reason));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await import(/* @vite-ignore */ pathToFileURL(bundlePath).href);
      const root = document.getElementById("root") as HTMLElement;
      await vi.waitFor(
        () => {
          expect(root.childElementCount).toBeGreaterThan(0);
          expect(root.textContent).toContain("Model Inspector");
        },
        { timeout: 10_000 },
      );
      expect(root.textContent).toContain("Behavon DevTools");
      expect(uncaught).toEqual([]);
      const hookErrors = consoleError.mock.calls
        .map((call) => call.map(String).join(" "))
        .filter((line) => /Invalid hook call|reading 'use/.test(line));
      expect(hookErrors).toEqual([]);
    } finally {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      consoleError.mockRestore();
    }
  }, 30_000);
});
