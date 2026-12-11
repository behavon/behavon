import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = fileURLToPath(new URL("..", import.meta.url));

/** The devtools-mcp version the MCP sidecar reports, read from its package.json at build time. */
export function readDevToolsMcpVersion() {
  const pkg = JSON.parse(readFileSync(path.resolve(appDir, "../devtools-mcp/package.json"), "utf8"));
  if (typeof pkg.version !== "string" || pkg.version.length === 0) {
    throw new Error("packages/devtools-mcp/package.json has no version");
  }
  return pkg.version;
}

/**
 * The esbuild options every sidecar bundle uses. The bundle is CJS, where `import.meta.url` is
 * empty, so the MCP server cannot read its package.json at run time; the version is injected as
 * `__BEHAVON_DEVTOOLS_MCP_VERSION__` instead (BUG-172).
 */
export function sidecarEsbuildOptions({ entry, outfile }) {
  return {
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    target: "node24",
    format: "cjs",
    outfile,
    external: ["bufferutil", "utf-8-validate"],
    define: { __BEHAVON_DEVTOOLS_MCP_VERSION__: JSON.stringify(readDevToolsMcpVersion()) },
    // Minify and drop comments/source maps so the embedded server JS is not trivially readable once
    // extracted. esbuild emits no source map unless asked, so there is nothing to strip there.
    minify: true,
    legalComments: "none",
    sourcemap: false,
    logLevel: "warning",
  };
}
