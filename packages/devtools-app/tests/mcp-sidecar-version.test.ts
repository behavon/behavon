// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error -- plain .mjs build helper without type declarations.
import { sidecarEsbuildOptions } from "../scripts/sidecar-esbuild-options.mjs";

// BUG-172: the MCP sidecar is a CJS bundle, where import.meta.url is empty and package.json cannot
// be read at run time. This bundles mcp-server.ts with the same esbuild options build-sidecars.mjs
// uses (without the SEA step) and checks the version the bundle reports in serverInfo.

const appDir = path.resolve(import.meta.dirname, "..");
const mcpDir = path.resolve(appDir, "../devtools-mcp");
let workDir = "";
let bundlePath = "";

beforeAll(async () => {
  const cacheDir = path.join(appDir, "node_modules", ".cache");
  mkdirSync(cacheDir, { recursive: true });
  workDir = mkdtempSync(path.join(cacheDir, "mcp-sidecar-version-"));
  const entry = path.join(workDir, "probe.ts");
  const serverModule = path.join(mcpDir, "src", "mcp-server.ts").replace(/\\/g, "/");
  writeFileSync(
    entry,
    `import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createBehavonDevToolsMcpServer } from ${JSON.stringify(serverModule)};
void (async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const instance = createBehavonDevToolsMcpServer();
  await instance.mcpServer.connect(serverSide);
  const client = new Client({ name: "version-probe", version: "1.0.0" });
  await client.connect(clientSide);
  process.stdout.write(JSON.stringify({ version: client.getServerVersion()?.version }));
  await client.close();
  process.exit(0);
})();
`,
  );
  bundlePath = path.join(workDir, "probe.cjs");
  await build({
    ...sidecarEsbuildOptions({ entry, outfile: bundlePath }),
    nodePaths: [path.join(mcpDir, "node_modules")],
  });
}, 120_000);

afterAll(() => {
  if (workDir !== "") rmSync(workDir, { recursive: true, force: true });
});

describe("bundled MCP sidecar version", () => {
  it("reports packages/devtools-mcp/package.json version in serverInfo", () => {
    const expected = (JSON.parse(readFileSync(path.join(mcpDir, "package.json"), "utf8")) as { version: string }).version;
    const out = execFileSync(process.execPath, [bundlePath], { cwd: workDir, encoding: "utf8", timeout: 30_000 });
    expect((JSON.parse(out) as { version: string }).version).toBe(expected);
  });
});

describe("version fallback guard", () => {
  // A hand-written version literal drifts on the next version bump; versions come from package.json.
  it("devtools-mcp and devtools-ui sources hold no semver literal fallback", () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) {
          readFileSync(full, "utf8").split(/\r?\n/).forEach((line, i) => {
            if (/["'`]\d+\.\d+\.\d+["'`]/.test(line)) offenders.push(`${path.relative(appDir, full)}:${i + 1}: ${line.trim()}`);
          });
        }
      }
    };
    walk(path.join(mcpDir, "src"));
    walk(path.resolve(appDir, "../devtools-ui/src"));
    expect(offenders).toEqual([]);
  });
});
