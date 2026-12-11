import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Plugin } from "vite";

export function benchmarkPlugin(): Plugin {
  const page = "benchmark.html";
  const script = "benchmark.js";
  let root: string;
  let bundle: Promise<string> | undefined;
  const compile = () => bundle ??= promisify(execFile)(process.execPath, [
    join(root, "../../scripts/build-benchmark.mjs"),
  ], {
    cwd: join(root, "../benchmark"),
    env: { ...process.env, NODE_ENV: "production" },
    maxBuffer: 8 * 1024 * 1024,
  }).then(result => result.stdout);

  const html = `<!doctype html><meta charset="utf-8"><title>Production benchmark</title>
    <style>body{font-family:system-ui;margin:8px}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px}</style>
    <main></main><script type="module" src="./${script}"></script>`;
  return {
    name: "production-benchmark",
    configResolved(config) { root = config.root; },
    configureServer(server) {
      server.watcher.add(join(root, "../benchmark"));
      server.watcher.add(join(root, "../../benchmark"));
      server.watcher.on("change", file => {
        if (file.replaceAll("\\", "/").includes("/benchmark/")) bundle = undefined;
      });
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split("?")[0];
        if (path !== "/" + page && path !== "/" + script) return next();
        try {
          const isPage = path === "/" + page;
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Type", isPage ? "text/html" : "text/javascript");
          res.end(isPage ? html : await compile());
        } catch (error) {
          bundle = undefined;
          next(error);
        }
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: page, source: html });
      this.emitFile({ type: "asset", fileName: script, source: await compile() });
    },
  };
}
