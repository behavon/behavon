import { renderToStaticMarkup } from "react-dom/server";
import { DemoGuideView as KoPurposeGuide } from "./ko/demo/demo-guide";
import { DemoGuideView as EnPurposeGuide } from "./en/demo/demo-guide";
/* eslint-disable behavon-hooks/canonical-api -- test inspects all exported runtime keys of the behavon namespace */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as BehavonNamespace from "behavon";
import * as inspectorNamespace from "behavon/inspector";
import * as eslintNamespace from "behavon/eslint";
import * as timeNamespace from "behavon/time";
import * as testingNamespace from "behavon/testing";
import { describe, expect, it } from "vitest";
import {
  getExamplePurpose,
  CASE_CATALOG,
  CASE_CATALOG_BY_ID,
  EXAMPLE_TAGS,
  EXAMPLE_TAG_BY_ID,
  PUBLIC_FEATURE_CATALOG,
  STARTER_CASE_IDS,
} from "./catalog";
import { demoCases as enDemoCases } from "./en/demo/cases";
import { demoCases as koDemoCases } from "./ko/demo/cases";

const root = dirname(fileURLToPath(import.meta.url));
const { behavonHooksPlugin, behavonPublicHookNames } = eslintNamespace;

function exampleFolders(lang: "ko" | "en"): string[] {
  return readdirSync(join(root, lang), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "demo")
    .map((entry) => entry.name)
    .sort();
}

// ---------------------------------------------------------------------------
// "Uses an API" criterion (DOC-068). Kept in one place so it can be changed later.
// An example uses a name when its non-test .ts/.tsx sources bind it from a `behavon`
// module: a named import, or `<default or namespace import>.<name>` in code.
// Sources: examples/ko/<id> and examples/en/<id> (non-test files, either language)
// plus the catalog entryFiles of that example. Comments and string literals are ignored.
// Other folders that those sources import are not followed.
// ---------------------------------------------------------------------------
const isTestFile = (path: string) => /\.test\.tsx?$/.test(path);

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? entry.name === "node_modules" ? [] : listFiles(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}

/** Removes comments and, unless keepStrings, string literals (template `${}` code is kept). */
function stripSource(src: string, keepStrings: boolean): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < src.length && src[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      out += " ";
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += keepStrings ? src.slice(i, j + 1) : " ";
      i = j + 1;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      let body = "";
      while (j < src.length && src[j] !== "`") {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "$" && src[j + 1] === "{") {
          let depth = 1;
          let k = j + 2;
          while (k < src.length && depth > 0) {
            if (src[k] === "{") depth += 1;
            else if (src[k] === "}") depth -= 1;
            k += 1;
          }
          body += ` ${stripSource(src.slice(j + 2, k - 1), keepStrings)} `;
          j = k;
          continue;
        }
        if (keepStrings) body += src[j];
        j += 1;
      }
      out += keepStrings ? `\`${body}\`` : body;
      i = j + 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

interface ExampleSource {
  readonly code: string;
  readonly withStrings: string;
  readonly named: ReadonlySet<string>;
  readonly aliases: ReadonlySet<string>;
  readonly modules: ReadonlySet<string>;
}

const sourceCache = new Map<string, ExampleSource>();

function exampleSource(id: string): ExampleSource {
  const cached = sourceCache.get(id);
  if (cached) return cached;
  const entry = CASE_CATALOG_BY_ID.get(id);
  const files = new Set([
    ...listFiles(join(root, "ko", id)),
    ...listFiles(join(root, "en", id)),
    ...[...(entry?.entryFiles.ko ?? []), ...(entry?.entryFiles.en ?? [])].map((rel) => join(root, rel)),
  ]);
  const raw = [...files].filter((f) => /\.tsx?$/.test(f) && !isTestFile(f)).map((f) => readFileSync(f, "utf8"));
  const code = raw.map((text) => stripSource(text, false)).join("\n");
  const withStrings = raw.map((text) => stripSource(text, true)).join("\n");
  const named = new Set<string>();
  const aliases = new Set<string>();
  const modules = new Set<string>();
  for (const m of withStrings.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s*["'](behavon(?:\/[\w-]+)?)["']/g)) {
    modules.add(m[2]!);
    let clause = m[1]!;
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) {
      for (const part of braces[1]!.split(",")) {
        const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!.trim();
        if (name) named.add(name);
      }
      clause = clause.replace(braces[0], "");
    }
    for (const part of clause.split(",")) {
      const name = part.trim().replace(/^\*\s+as\s+/, "");
      if (name) aliases.add(name);
    }
  }
  const result = { code, withStrings, named, aliases, modules };
  sourceCache.set(id, result);
  return result;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether example `id` uses public name `name`. Accepted forms: `useState`, `type:Model`,
 * `useFuture:serial` (Hook plus a sub-feature text), `default`, and a module path such as `behavon/inspector`.
 */
function exampleUses(id: string, name: string): boolean {
  const src = exampleSource(id);
  if (/^behavon(\/|$)/.test(name)) return src.modules.has(name);
  if (name === "default") return src.aliases.size > 0;
  const [head, sub] = name.replace(/^type:/, "").split(":") as [string, string | undefined];
  const bound = src.named.has(head)
    || [...src.aliases].some((alias) => new RegExp(`(?<![\\w$])${escapeRegExp(`${alias}.${head}`)}(?![\\w$])`).test(src.code));
  if (!bound) return false;
  return sub === undefined || src.withStrings.includes(sub);
}

/** Public names a README "APIs used" line may mention: catalog symbols and export paths. */
const PUBLIC_NAMES = new Set<string>([
  ...PUBLIC_FEATURE_CATALOG
    .filter((item) => !item.symbol.startsWith("rule:") && item.symbol !== "default")
    .map((item) => item.symbol.replace(/^type:/, "").split(":")[0]!),
  ...PUBLIC_FEATURE_CATALOG.map((item) => item.exportPath),
]);

/** Reads backtick names and link texts from the README "APIs used" line, keeping public names only. */
function readmeApiNames(path: string, label: string): string[] {
  const line = readFileSync(path, "utf8").split(/\r?\n/).find((l) => l.includes(`**${label}**`));
  if (!line) return [];
  const spans = [
    ...[...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]!),
    ...[...line.matchAll(/\[([^\]`]+)\]\(/g)].map((m) => m[1]!),
  ];
  const names = new Set<string>();
  for (const span of spans) {
    for (const piece of span.split(" / ")) {
      const trimmed = piece.trim().replace(/^Behavon\./, "");
      const name = /^behavon(\/|$)/.test(trimmed) ? trimmed : trimmed.split(/[.<(:\s]/)[0]!;
      if (PUBLIC_NAMES.has(name)) names.add(name);
    }
  }
  return [...names].sort();
}

describe("example API lists match example sources (DOC-068)", () => {
  it.each(CASE_CATALOG.map((entry) => entry.id))("%s: every catalog api appears in its sources", (id) => {
    const entry = CASE_CATALOG_BY_ID.get(id)!;
    expect(entry.apis.filter((name) => !exampleUses(id, name))).toEqual([]);
  });

  it("links each public feature only to examples whose sources use it", () => {
    const broken: string[] = [];
    for (const item of PUBLIC_FEATURE_CATALOG) {
      for (const id of item.integratedOrShowcaseIds) {
        if (id === "demo") continue;
        if (!exampleUses(id, item.symbol)) broken.push(`${item.exportPath}#${item.symbol} -> ${id}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it.each(CASE_CATALOG.map((entry) => entry.id))("%s: README APIs used lines equal catalog apis", (id) => {
    const expected = [...CASE_CATALOG_BY_ID.get(id)!.apis].sort();
    expect(readmeApiNames(join(root, "ko", id, "README.md"), "사용 기능"), "ko README").toEqual(expected);
    expect(readmeApiNames(join(root, "en", id, "README.md"), "APIs used"), "en README").toEqual(expected);
  });
});

describe("public API feature correspondence & learning catalog", () => {
  it.each(["longTermHistogramBoundsMs", "mergeLongTermStatsReports"])(
    "maps %s to the basic inspector statistics exercise",
    (symbol) => {
      const entries = PUBLIC_FEATURE_CATALOG.filter(
        entry => entry.exportPath === "behavon/inspector" && entry.symbol === symbol,
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ basicId: "basic-inspector", status: "companion-helper" });
    },
  );

  it("classifies 100% of root behavon runtime exports without omissions", () => {
    const mapped = new Set(
      PUBLIC_FEATURE_CATALOG
        .filter((item) => item.exportPath === "behavon")
        .map((item) => item.symbol),
    );
    for (const key of Object.keys(BehavonNamespace)) {
      expect(mapped.has(key), `unclassified root behavon export: ${key}`).toBe(true);
    }
    // Distinct behavior modes explicitly covered as dedicated Basic exercises:
    expect(mapped.has("useArrayState:setAt.unsafe")).toBe(true);
    expect(mapped.has("useFuture:serial")).toBe(true);
    expect(mapped.has("transaction:atomic")).toBe(true);
    expect(exampleUses("basic-transaction-atomic", "transaction.atomic")).toBe(true);
  });

  it("classifies 100% of behavon/inspector runtime exports without omissions", () => {
    const mapped = new Set(
      PUBLIC_FEATURE_CATALOG
        .filter((item) => item.exportPath === "behavon/inspector")
        .map((item) => item.symbol),
    );
    for (const key of Object.keys(inspectorNamespace)) {
      expect(mapped.has(key), `unclassified behavon/inspector export: ${key}`).toBe(true);
    }
  });

  it("classifies 100% of behavon/eslint exports and all 5 lint rules", () => {
    const mapped = new Set(
      PUBLIC_FEATURE_CATALOG
        .filter((item) => item.exportPath === "behavon/eslint")
        .map((item) => item.symbol),
    );
    for (const key of Object.keys(eslintNamespace)) {
      expect(mapped.has(key), `unclassified behavon/eslint export: ${key}`).toBe(true);
    }
    expect(mapped.has("behavonPublicHookNames")).toBe(true);
    expect(mapped.has("behavonHooksPlugin")).toBe(true);
    expect(behavonPublicHookNames).toContain("useSelection");
    expect(new Set(behavonPublicHookNames).size).toBe(22);
    expect(behavonPublicHookNames.length).toBe(22);
    const rules = Object.keys(behavonHooksPlugin.rules ?? {});
    expect(rules.length).toBe(5);
    for (const ruleName of rules) {
      expect(mapped.has(`rule:${ruleName}`), `unclassified eslint rule: ${ruleName}`).toBe(true);
    }
  });

  it("lists exactly the use* exports of behavon in behavonPublicHookNames", () => {
    const exported = Object.keys(BehavonNamespace).filter((key) => /^use[A-Z]/.test(key)).sort();
    expect([...behavonPublicHookNames].sort()).toEqual(exported);

    // The value-returning Hook list is a second hand-kept list inside the rule source.
    const source = readFileSync(join(root, "..", "eslint.behavon-hooks.js"), "utf8");
    const valueHooksSource = /const valueHooks = new Set\(\[([^\]]*)\]\);/.exec(source)?.[1];
    expect(valueHooksSource, "valueHooks list not found in eslint.behavon-hooks.js").toBeDefined();
    const valueHooks = [...valueHooksSource!.matchAll(/"([^"]+)"/g)].map(([, name]) => name!);
    expect(valueHooks.length).toBeGreaterThan(0);
    expect(valueHooks.filter((name) => !behavonPublicHookNames.includes(name))).toEqual([]);
  });

  it("classifies 100% of behavon/time runtime exports without omissions", () => {
    const mapped = new Set(
      PUBLIC_FEATURE_CATALOG
        .filter((item) => item.exportPath === "behavon/time")
        .map((item) => item.symbol),
    );
    for (const key of Object.keys(timeNamespace)) {
      expect(mapped.has(key), `unclassified behavon/time export: ${key}`).toBe(true);
    }
  });

  it("classifies 100% of behavon/testing runtime exports without omissions", () => {
    const mapped = new Set(
      PUBLIC_FEATURE_CATALOG
        .filter((item) => item.exportPath === "behavon/testing")
        .map((item) => item.symbol),
    );
    for (const key of Object.keys(testingNamespace)) {
      expect(mapped.has(key), `unclassified behavon/testing export: ${key}`).toBe(true);
    }
  });

  it("covers every package.json export path", () => {
    const manifest = JSON.parse(readFileSync(join(root, "..", "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
    };
    const exported = Object.keys(manifest.exports)
      .map((key) => (key === "." ? "behavon" : `behavon/${key.slice(2)}`))
      .sort();
    const mapped = [...new Set(PUBLIC_FEATURE_CATALOG.map((item) => item.exportPath))].sort();
    expect(mapped).toEqual(exported);
  });

  it("links every public feature mapping to an existing Basic exercise and valid related cases", () => {
    for (const entry of PUBLIC_FEATURE_CATALOG) {
      const basic = CASE_CATALOG_BY_ID.get(entry.basicId);
      expect(basic, `${entry.exportPath}#${entry.symbol} -> missing basicId ${entry.basicId}`).toBeDefined();
      expect(basic?.tier, `${entry.basicId} must have tier 'basic'`).toBe("basic");
      for (const rel of entry.integratedOrShowcaseIds) {
        if (rel === "demo") continue;
        expect(
          CASE_CATALOG_BY_ID.has(rel),
          `${entry.exportPath}#${entry.symbol} -> unknown integrated/showcase id '${rel}'`,
        ).toBe(true);
      }
    }
  });

  it("registers 100% of example folders in both ko and en demoCases with matching IDs, tiers, and unbroken links", () => {
    const koFolders = exampleFolders("ko");
    const enFolders = exampleFolders("en");
    expect(koFolders).toEqual(enFolders);

    const catalogIds = CASE_CATALOG.map((item) => item.id).sort();
    expect(catalogIds).toEqual(koFolders);

    expect(koDemoCases.map((c) => c.id)).toEqual(enDemoCases.map((c) => c.id));
    expect([...koDemoCases.map((c) => c.id)].sort()).toEqual(koFolders);

    const validIds = new Set(koFolders);
    for (let i = 0; i < koDemoCases.length; i += 1) {
      const koCase = koDemoCases[i]!;
      const enCase = enDemoCases[i]!;
      expect(koCase.tier, koCase.id).toBe(enCase.tier);
      expect(koCase.apis, koCase.id).toEqual(enCase.apis);
      expect(koCase.prerequisites, koCase.id).toEqual(enCase.prerequisites);
      expect(koCase.related, koCase.id).toEqual(enCase.related);
      expect(koCase.environment, koCase.id).toBe(enCase.environment);
      expect(koCase.apis.length, `${koCase.id} apis`).toBeGreaterThan(0);
      expect(koCase.tryChanging, `${koCase.id} ko tryChanging`).not.toBe("");
      expect(enCase.tryChanging, `${enCase.id} en tryChanging`).not.toBe("");

      for (const pre of koCase.prerequisites) {
        expect(validIds.has(pre), `${koCase.id} has broken prerequisite '${pre}'`).toBe(true);
        expect(pre, `${koCase.id} cannot list itself as prerequisite`).not.toBe(koCase.id);
      }
      expect(koCase.related.length, `${koCase.id} should link to related examples`).toBeGreaterThan(0);
      for (const rel of koCase.related) {
        expect(validIds.has(rel), `${koCase.id} has broken related link '${rel}'`).toBe(true);
        expect(rel, `${koCase.id} cannot list itself as related`).not.toBe(koCase.id);
      }
    }
  });

  it("ensures every ko and en example README answers the 6 learning questions", () => {
    const koRequired = ["목적", "사용 기능", "선행 지식", "실행과 관찰", "직접 해보기", "관련 예제"];
    const enRequired = ["Purpose", "APIs used", "Prerequisites", "Run and observe", "Try changing", "Related examples"];

    for (const entry of CASE_CATALOG) {
      const koPath = join(root, "ko", entry.id, "README.md");
      const enPath = join(root, "en", entry.id, "README.md");
      expect(existsSync(koPath), koPath).toBe(true);
      expect(existsSync(enPath), enPath).toBe(true);

      const koText = readFileSync(koPath, "utf8");
      const enText = readFileSync(enPath, "utf8");
      expect(koText, `${koPath} missing ## 학습 가이드`).toContain("## 학습 가이드");
      expect(enText, `${enPath} missing ## Learning guide`).toContain("## Learning guide");

      for (const label of koRequired) {
        expect(koText, `${koPath} missing '${label}'`).toContain(`**${label}**`);
      }
      for (const label of enRequired) {
        expect(enText, `${enPath} missing '${label}'`).toContain(`**${label}**`);
      }
    }
  });

  it("assigns bilingual titles, whenToRead reasons, valid 1..4 tags, and existing entryFiles to all registered cases", () => {
    expect(CASE_CATALOG).toHaveLength(65);
    expect(EXAMPLE_TAGS.length).toBe(14);
    expect(STARTER_CASE_IDS).toEqual([
      "basic-state",
      "counter",
      "todo-list",
      "team-board",
      "search",
      "bank-transfer",
    ]);
    for (const starterId of STARTER_CASE_IDS) {
      expect(CASE_CATALOG_BY_ID.has(starterId), `unknown starterId ${starterId}`).toBe(true);
    }
    const tagCounts = new Map<string, number>(EXAMPLE_TAGS.map((t) => [t.id, 0]));
    for (const entry of CASE_CATALOG) {
      expect(entry.title.ko.trim(), `${entry.id} ko title`).not.toBe("");
      expect(entry.title.en.trim(), `${entry.id} en title`).not.toBe("");
      expect(entry.whenToRead.ko.trim(), `${entry.id} ko whenToRead`).not.toBe("");
      expect(entry.whenToRead.en.trim(), `${entry.id} en whenToRead`).not.toBe("");
      expect(entry.tags.length, `${entry.id} tag count`).toBeGreaterThanOrEqual(1);
      expect(entry.tags.length, `${entry.id} tag count`).toBeLessThanOrEqual(4);
      expect(new Set(entry.tags).size, `${entry.id} duplicate tags`).toBe(entry.tags.length);
      for (const tag of entry.tags) {
        expect(EXAMPLE_TAG_BY_ID.has(tag), `${entry.id} unknown tag ${tag}`).toBe(true);
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
      for (const lang of ["ko", "en"] as const) {
        expect(entry.entryFiles[lang].length, `${entry.id} ${lang} entryFiles`).toBeGreaterThan(0);
        for (const relPath of entry.entryFiles[lang]) {
          expect(existsSync(join(root, relPath)), `${entry.id} missing entryFile ${relPath}`).toBe(true);
        }
      }
    }
    for (const [tag, count] of tagCounts) {
      expect(count, `tag '${tag}' has zero assigned examples`).toBeGreaterThan(0);
    }
    expect(CASE_CATALOG_BY_ID.get("ecs")?.tags).toEqual(
      expect.arrayContaining(["simulation-game", "arrays-performance", "architecture-patterns"]),
    );
    expect(CASE_CATALOG_BY_ID.get("lolli-interpreter")?.tags).toContain("pl-logic");
    expect(CASE_CATALOG_BY_ID.get("lolli-interpreter")?.tags).not.toContain("ui-react");
    expect(CASE_CATALOG_BY_ID.get("selection-lab")?.tags).toContain("d3-viz");
    expect(CASE_CATALOG_BY_ID.get("selection-lab")?.tags).not.toContain("pl-logic");
  });

  it("forbids duplicate hardcoded label properties inside ko/en rawDemoCases", () => {
    for (const lang of ["ko", "en"] as const) {
      const source = readFileSync(join(root, lang, "demo", "cases.tsx"), "utf8");
      const rawStart = source.indexOf("const rawDemoCases");
      expect(rawStart).toBeGreaterThan(0);
      const rawSection = source.slice(rawStart);
      expect(rawSection, `${lang}/demo/cases.tsx still has hardcoded label: literals`).not.toMatch(
        /\blabel\s*:/,
      );
    }
  });
});

describe("DOC-102 example purposes", () => {
  it("classifies registered cases through both language adapters and rejects missing purposes", () => {
    for (const entry of CASE_CATALOG) {
const purpose = getExamplePurpose(entry.id);
    expect(["api", "integration", "problem-solving", "architecture", "verification"]).toContain(purpose);
    expect(koDemoCases.find(item => item.id === entry.id)?.purpose).toBe(purpose);
    expect(enDemoCases.find(item => item.id === entry.id)?.purpose).toBe(purpose);
    }
    expect(getExamplePurpose("selection-observatory")).toBe("verification");
    expect(getExamplePurpose("mobility-analytics")).toBe("problem-solving");
    expect(getExamplePurpose("analytics-benchmark")).toBe("verification");
    expect(() => getExamplePurpose("unregistered-example")).toThrow(/purpose/i);
  });
});

it("shows the primary purpose on both language case openings", () => {
 const ko = koDemoCases.find(item => item.id === "basic-state")!;
 const en = enDemoCases.find(item => item.id === "basic-state")!;
 expect(renderToStaticMarkup(KoPurposeGuide({ demoCase: ko }))).toContain('data-guide-purpose="true">API \uD559\uC2B5</div>');
 expect(renderToStaticMarkup(EnPurposeGuide({ demoCase: en }))).toContain('data-guide-purpose="true">API learning</div>');
});
