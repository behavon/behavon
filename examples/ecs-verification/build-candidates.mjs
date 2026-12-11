// Builds experimental variants of the production bundle with another dirty-record representation
// in useArrayState (rounds 10-20 of the earlier ECS experiments). The source under src/ is not changed:
// the variant replaces src/internal/array-state.ts at load time and is written to
// test-results/ecs/verify-candidates/<variant>/prod/index.js. Run from the repository root:
//   node examples/ecs-verification/build-candidates.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../../", import.meta.url);
const sourceUrl = new URL("src/internal/array-state.ts", root);
const sourcePath = fileURLToPath(sourceUrl).replaceAll("\\", "/");
const configFile = fileURLToPath(new URL("vite.lib.config.ts", root));
const source = readFileSync(sourceUrl, "utf8");
const rootRequire = createRequire(new URL("package.json", root));
const { build } = await import(pathToFileURL(rootRequire.resolve("vite")).href);
const variants = ["base", "lazy", "range", "double", "bitset"];
const output = "test-results/ecs/verify-candidates";
const digest = (value) => createHash("sha256").update(value).digest("hex");
const distSha = digest(readFileSync(new URL("dist/prod/index.js", root)));

const lazy = `
function reconcileUntouchedReplacement(
  committed: ArrayStateContainer,
  candidate: ArrayStateContainer,
  committedLength: number,
  candidateLength: number,
): ReconcileResult {
  let dirtyChildren: Map<number, DirtyNode> | undefined;
  for (let i = 0; i < candidateLength; i++) {
    if (i >= committedLength || !Object.is(committed[i], candidate[i])) {
      dirtyChildren?.set(i, FULL_NEW_ARRAY_DIRTY_NODE);
    } else if (dirtyChildren === undefined) {
      dirtyChildren = new Map();
      // Every earlier slot changed. Translate the prefix without rereading either array.
      for (let prefix = 0; prefix < i; prefix++) dirtyChildren.set(prefix, FULL_NEW_ARRAY_DIRTY_NODE);
    }
  }
  const lengthChanged = committedLength !== candidateLength;
  if (dirtyChildren === undefined && candidateLength > 0) {
    return { value: candidate, dirty: lengthChanged ? FULL_NEW_ARRAY_DIRTY_NODE : FULL_SAME_LENGTH_ARRAY_DIRTY_NODE };
  }
  if ((dirtyChildren?.size ?? 0) === 0 && !lengthChanged) {
    return { value: committed, dirty: undefined };
  }
  const children = dirtyChildren ?? EMPTY_CHILDREN;
  const sortedIndices = Object.freeze([...children.keys()].sort((a, b) => a - b));
  return { value: candidate, dirty: Object.freeze({ full: false, lengthChanged, children, sortedIndices }) };
}
`;

const range = `
function dirtyChildAt(node: DirtyNode, index: number): DirtyNode | undefined {
  if (node.rangeStart !== undefined && index >= node.rangeStart && index < node.rangeEnd!) {
    return FULL_NEW_ARRAY_DIRTY_NODE;
  }
  return node.children.get(index);
}

function reconcileUntouchedReplacement(
  committed: ArrayStateContainer,
  candidate: ArrayStateContainer,
  committedLength: number,
  candidateLength: number,
): ReconcileResult {
  let rangeStart = 0;
  let rangeEnd = 0;
  let later: Map<number, DirtyNode> | undefined;
  for (let i = 0; i < candidateLength; i++) {
    if (i < committedLength && Object.is(committed[i], candidate[i])) continue;
    if (rangeEnd === 0) {
      rangeStart = i;
      rangeEnd = i + 1;
    } else if (i === rangeEnd) {
      rangeEnd++;
    } else {
      later ??= new Map();
      later.set(i, FULL_NEW_ARRAY_DIRTY_NODE);
    }
  }
  const lengthChanged = committedLength !== candidateLength;
  const rangeLength = rangeEnd - rangeStart;
  if (rangeLength === 0 && !lengthChanged) return { value: committed, dirty: undefined };
  if (rangeLength > 0 && rangeLength === candidateLength) {
    return { value: candidate, dirty: lengthChanged ? FULL_NEW_ARRAY_DIRTY_NODE : FULL_SAME_LENGTH_ARRAY_DIRTY_NODE };
  }
  const children = later ?? EMPTY_CHILDREN;
  let indices: readonly number[] | undefined;
  return {
    value: candidate,
    dirty: Object.freeze({
      full: false, lengthChanged, children, rangeStart, rangeEnd,
      get sortedIndices() {
        if (indices !== undefined) return indices;
        if (rangeLength === 0) return EMPTY_INDICES;
        const result = new Array<number>(rangeLength + children.size);
        let offset = 0;
        for (let i = rangeStart; i < rangeEnd; i++) result[offset++] = i;
        for (const i of children.keys()) result[offset++] = i;
        indices = Object.freeze(result);
        return indices;
      },
    }),
  };
}
`;

function replaceExactlyOnce(code, from, to) {
  if (code.indexOf(from) === -1 || code.indexOf(from) !== code.lastIndexOf(from)) {
    throw new Error(`The array-state source no longer has a unique candidate anchor: ${from}`);
  }
  return code.replace(from, to);
}

function doubleRangeSource() {
  let code = replaceExactlyOnce(range, "  return node.children.get(index);", `  if (node.secondStart !== undefined && index >= node.secondStart && index < node.secondEnd!) {
    return FULL_NEW_ARRAY_DIRTY_NODE;
  }
  return node.children.get(index);`);
  code = replaceExactlyOnce(code, "  let rangeEnd = 0;", `  let rangeEnd = 0;
  let secondStart = 0;
  let secondEnd = 0;`);
  code = replaceExactlyOnce(code, "      rangeEnd++;\n    } else {", `      rangeEnd++;
    } else if (secondEnd === 0) {
      secondStart = i;
      secondEnd = i + 1;
    } else if (i === secondEnd) {
      secondEnd++;
    } else {`);
  code = replaceExactlyOnce(code, "      full: false, lengthChanged, children, rangeStart, rangeEnd,",
    "      full: false, lengthChanged, children, rangeStart, rangeEnd, secondStart, secondEnd,");
  code = replaceExactlyOnce(code, "rangeLength + children.size", "rangeLength + secondEnd - secondStart + children.size");
  return replaceExactlyOnce(code, "        for (const i of children.keys())", `        for (let i = secondStart; i < secondEnd; i++) result[offset++] = i;
        for (const i of children.keys())`);
}

function bitsetSource() {
  let code = replaceExactlyOnce(range, "  return node.children.get(index);", `  const bits = node.laterBits;
  if (bits !== undefined && (bits[Math.floor(index / 32)] & (1 << (index % 32))) !== 0) {
    return FULL_NEW_ARRAY_DIRTY_NODE;
  }
  return node.children.get(index);`);
  code = replaceExactlyOnce(code, "  let later: Map<number, DirtyNode> | undefined;", `  let laterBits: Uint32Array | undefined;
  let laterCount = 0;`);
  code = replaceExactlyOnce(code, "      later ??= new Map();\n      later.set(i, FULL_NEW_ARRAY_DIRTY_NODE);",
    `      laterBits ??= new Uint32Array(Math.ceil(candidateLength / 32));
      laterBits[Math.floor(i / 32)] |= 1 << (i % 32);
      laterCount++;`);
  code = replaceExactlyOnce(code, "  const children = later ?? EMPTY_CHILDREN;\n", "");
  code = replaceExactlyOnce(code, "      full: false, lengthChanged, children, rangeStart, rangeEnd,",
    "      full: false, lengthChanged, children: EMPTY_CHILDREN, rangeStart, rangeEnd, laterBits,");
  code = replaceExactlyOnce(code, "rangeLength + children.size", "rangeLength + laterCount");
  return replaceExactlyOnce(code, "        for (const i of children.keys()) result[offset++] = i;", `        if (laterBits !== undefined) {
          for (let wordIndex = 0; wordIndex < laterBits.length; wordIndex++) {
            let word = laterBits[wordIndex];
            while (word !== 0) {
              const lowBit = word & -word;
              result[offset++] = wordIndex * 32 + 31 - Math.clz32(lowBit);
              word &= word - 1;
            }
          }
        }`);
}

function candidateSource(variant) {
  if (variant === "base") return source;
  const normalized = source.replace(/\r\n/g, "\n");
  const implementation = variant === "lazy" ? lazy : variant === "range" ? range
    : variant === "double" ? doubleRangeSource() : bitsetSource();
  let candidate = replaceExactlyOnce(normalized, "function reconcileNode(", implementation + "\nfunction reconcileNode(");
  candidate = replaceExactlyOnce(candidate, "  if (touched.replaced) {\n", `  if (touched.replaced) {
    if (touched.children.size === 0) {
      return reconcileUntouchedReplacement(committed, candidate, committedLength, candidateLength);
    }
`);
  if (variant === "range" || variant === "double" || variant === "bitset") {
    const laterFields = variant === "double" ? "\n  readonly secondStart?: number;\n  readonly secondEnd?: number;"
      : variant === "bitset" ? "\n  readonly laterBits?: Uint32Array;" : "";
    candidate = replaceExactlyOnce(candidate, "interface DirtyNode {", `interface DirtyNode {
  readonly rangeStart?: number;
  readonly rangeEnd?: number;${laterFields}`);
    const original = "node.children.get(index)";
    if (candidate.split(original).length !== 5) throw new Error("The dirty query lookup count changed");
    // Limit replacement to public query traversal. The helper itself keeps its normal Map lookup.
    const end = candidate.indexOf("export function createInitialArrayStateDirty(");
    candidate = candidate.slice(0, end).replaceAll(original, "dirtyChildAt(node, index)") + candidate.slice(end);
  }
  return candidate;
}

mkdirSync(new URL(output + "/", root), { recursive: true });
const outputs = {};
for (const variant of variants) {
  const code = candidateSource(variant);
  const outDir = `${output}/${variant}`;
  const outUrl = new URL(outDir + "/", root);
  const entry = new URL("prod/index.js", outUrl);
  const manifest = new URL("manifest.json", outUrl);
  const sourceSha = digest(code);
  if (!existsSync(outUrl)) {
    mkdirSync(outUrl);
    process.env.BEHAVON_BUILD_MODE = "prod";
    process.env.BEHAVON_OUT_DIR = outDir;
    let loaded = false;
    await build({
      root: fileURLToPath(root),
      configFile,
      plugins: [{
        name: `ecs-dirty-candidate-${variant}`,
        enforce: "pre",
        load(id) {
          // Windows reports the drive letter in either case.
          if (id.replaceAll("\\", "/").toLowerCase() !== sourcePath.toLowerCase()) return;
          loaded = true;
          return code;
        },
      }],
    });
    if (!loaded) throw new Error(`Array-state source was not loaded for ${variant}`);
    writeFileSync(manifest, JSON.stringify({ sourceSha, distSha, sha: digest(readFileSync(entry)) }));
  }
  const sha = digest(readFileSync(entry));
  const saved = JSON.parse(readFileSync(manifest, "utf8"));
  if (saved.sourceSha !== sourceSha || saved.distSha !== distSha || saved.sha !== sha
    || (variant === "base" ? sha !== distSha : sha === distSha)) {
    throw new Error(`Invalid or stale dirty candidate artifact: ${variant}`);
  }
  outputs[variant] = { path: fileURLToPath(entry), sha, sourceSha };
}

console.log("ECS_VERIFY_CANDIDATES_BUILT", JSON.stringify({ distSha, outputs }));
