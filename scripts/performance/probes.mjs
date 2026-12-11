import assert from "node:assert/strict";
import { build } from "vite";
import { createHash } from "node:crypto";

export const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const core = [
  "invokeUserFunction", "enqueueStateUpdate", "invokeRetainedReducerDispatch", "flushScheduledModels",
  "isSameValueUpdateTransaction", "sameDependencies", "useMemo", "useEffect",
  "activateEffect", "consumeEffectCleanup", "useSnapshot", "dispatchConnections",
  "createConnectCell", "invalidateConnection", "captureEvaluationAttempt",
  "transactionStart", "transactionRun", "transactionCommit", "transactionRollback",
  "createModelInstance", "prepareModel", "commitTransaction", "disposeInstance",
];
const channels = ["createNode", "publishSnapshot", "notifySnapshotNode"];

// Source-only build. Fail closed on missing/ambiguous anchors.
function replaceOnce(code, anchor, replacement) {
  assert.equal(code.split(anchor).length, 2, anchor);
  return code.replace(anchor, () => replacement);
}

function instrument(code, names) {
  for (const name of names) {
    const anchor = "function " + name;
    const start = code.indexOf(anchor);
    assert.ok(start >= 0 && code.lastIndexOf(anchor) === start, name);
    const open = code.indexOf("{\n", start);
    const close = code.indexOf("\n}", open);
    assert.ok(open > start && close > open && open - start < 600, name);
    let size = "0";
    if (name === "captureEvaluationAttempt") {
      const copies = [...code.slice(open, close).matchAll(/(?:new (?:Set|Map)|checkpointSet)\(transaction\.(\w+)\)/g)];
      assert.ok(copies.length === 5 || copies.length === 7, "Review checkpoint collection probes");
      // The sets are allocated on first use: an absent one copies nothing.
      size = copies.map(([, field]) => "(transaction." + field + "?.size ?? 0)").join(" + ");
    }
    code = code.slice(0, open + 1) + "\nconst __t = performance.now(); try {" +
      code.slice(open + 1, close) +
      '\n} finally { globalThis.__behavonDiagnostic(' +
      (name === "invokeUserFunction" ? "boundary" : JSON.stringify(name)) + ', __t, ' + size + '); }' +
      code.slice(close);
  }
  return code;
}

export async function probeBuild() {
  const seen = new Set();
  const result = await build({
    configFile: false, logLevel: "silent",
    define: { __BEHAVON_DEVELOPMENT__: "false", __BEHAVON_INSPECTOR__: "false", __BEHAVON_BUILD_INFO__: JSON.stringify({ mode: "prod", version: "probe" }) },
    plugins: [{
      name: "behavon-diagnostic", enforce: "pre",
      transform(source, id) {
        const path = id.replaceAll("\\", "/");
        if (path.endsWith("/src/internal/snapshot-channels.ts")) {
          seen.add("channels");
          return replaceOnce(instrument(source.replaceAll("\r\n", "\n"), channels),
            "if (record.active) record.listener();",
            'if (record.active) { const t = performance.now(); record.listener(); globalThis.__behavonDiagnostic("listener", t, 0); }');
        }
        if (!path.endsWith("/src/index.ts")) return;
        seen.add("core");
        let code = instrument(source.replaceAll("\r\n", "\n"), core);
        const spans = [
          code.includes("const records = [...activeConnections]")
            ? ["lookupSort", "const records = [...activeConnections]", ".sort((left, right) => left.order - right.order);"]
            : ["lookupSort", "const bucket = sourceModel.outboundConnections?.get(signal);", "bucket.length === 1 ? bucket : bucket.slice();"],
          ["register", "activeConnections.add(record);"],
          code.includes("changedEffects.find(")
            ? ["effectSearch", "const activation = changedEffects.find((candidate) => candidate.cell === hook.cell);"]
            : ["effectNext", "const activation = (changedEffects as EffectActivation[])[effectIndex++];"],
        ];
        for (const [key, first, last] of spans) {
          const span = last ? code.slice(code.indexOf(first), code.indexOf(last, code.indexOf(first)) + last.length) : first;
          code = replaceOnce(code, span, "const __" + key + " = performance.now(); " + span +
            ' globalThis.__behavonDiagnostic("' + key + '", __' + key + ', 0);');
        }
        return code;
      },
    }],
    build: { write: false, lib: { entry: "src/index.ts", formats: ["es"] } },
  });
  assert.equal(seen.size, 2);
  const [chunk] = (result[0] ?? result).output;
  assert.equal(chunk.imports.length, 0);
  const module = await import("data:text/javascript;base64," + Buffer.from(chunk.code).toString("base64"));
  return { B: module.default, hash: digest(chunk.code) };
}
