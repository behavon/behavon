import { build } from "vite";

// Separate process so neither the dev server nor Vitest controls package conditions.
const result = await build({
  configFile: false,
  root: process.cwd(),
  mode: "production",
  logLevel: "silent",
  build: {
    write: false,
    rolldownOptions: { input: "production.tsx" },
  },
});
const [chunk] = result.output;
if (result.output.length !== 1 || chunk.type !== "chunk") {
  throw new Error("Expected a self-contained benchmark entry");
}
const ids = Object.keys(chunk.modules).map(id => id.replaceAll("\\", "/"));
for (const path of ["/dist/prod/index.js", "/react.production.js", "/react-dom-client.production.js"]) {
  if (!ids.some(id => id.endsWith(path))) throw new Error("Missing production module " + path);
}
if (ids.some(id => /\/dist\/(?:dev|qa)\/|\.development\.js|\/inspector\.js/.test(id))) {
  throw new Error("Unexpected development module in benchmark");
}
process.stdout.write(chunk.code);
