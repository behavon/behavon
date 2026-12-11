import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const tauriDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src-tauri");

function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(path.join(tauriDir, relative), "utf8"));
}

describe("Tauri configuration files", () => {
  it("REVIEW-162: the main window capability grants only core:default, and the generated schema agrees", () => {
    const capability = readJson("capabilities/default.json") as { readonly permissions: readonly string[] };
    expect(capability.permissions).toEqual(["core:default"]);

    const generated = readJson("gen/schemas/capabilities.json") as {
      readonly default: { readonly permissions: readonly string[] };
    };
    expect(generated.default.permissions).toEqual(["core:default"]);
  });

  it("REVIEW-172: the CSP connect-src allows the page itself and both Tauri IPC origins", () => {
    const config = readJson("tauri.conf.json") as { readonly app: { readonly security: { readonly csp: string } } };
    const directives = config.app.security.csp.split(";").map((part) => part.trim().split(/\s+/));
    const connectSrc = directives.find((parts) => parts[0] === "connect-src");
    expect(connectSrc).toBeDefined();
    expect(connectSrc!.slice(1)).toEqual(expect.arrayContaining(["'self'", "ipc:", "http://ipc.localhost"]));
  });
});
