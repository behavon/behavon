// Extracts the code under "## 사용" (ko) and "## Usage" (en) in every example README into
// .generated/readme-usage/ as modules, so `npm run typecheck` checks exactly what the README shows.
// A README snippet carries no imports: each name it uses that the example folder exports is imported
// from the file that exports it, any other name behavon exports is imported from "behavon", and `root`
// is declared as a React root.
//
// Exits with code 1, before writing any module, when usage code would be left out of the type check:
// 1. the number of extracted blocks differs between the ko and en README of an example, or
// 2. a README has a ts or tsx block (any letter case) but none is extracted from its usage section.
// Code in other sections is not checked. When only one language has a README, rule 1 is skipped for that
// example and rule 2 still applies.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "@babel/core";
import * as behavon from "behavon";
import { findMissingUsage, HEADINGS, usageBlocks } from "./readme-usage-core.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, ".generated", "readme-usage");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

function parse(code, filename) {
  return parseSync(code, {
    babelrc: false,
    configFile: false,
    filename,
    parserOpts: { sourceType: "module", plugins: ["typescript", ...(filename.endsWith(".tsx") ? ["jsx"] : [])] },
  }).program;
}

function resolveModule(from, specifier) {
  const base = path.resolve(path.dirname(from), specifier);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) if (existsSync(candidate)) return candidate;
  return undefined;
}

// name -> { file, type } for every named export of a source file, following re-exports.
const exportCache = new Map();
function exportsOf(file) {
  if (exportCache.has(file)) return exportCache.get(file);
  const names = new Map();
  exportCache.set(file, names);
  for (const statement of parse(readFileSync(file, "utf8"), file).body) {
    if (statement.type === "ExportAllDeclaration") {
      const target = resolveModule(file, statement.source.value);
      if (target) for (const [name, entry] of exportsOf(target)) if (!names.has(name)) names.set(name, entry);
      continue;
    }
    if (statement.type !== "ExportNamedDeclaration") continue;
    const typeOnly = statement.exportKind === "type";
    const declaration = statement.declaration;
    if (declaration) {
      const isType = typeOnly || ["TSInterfaceDeclaration", "TSTypeAliasDeclaration"].includes(declaration.type);
      if (declaration.type === "VariableDeclaration") {
        for (const item of declaration.declarations) if (item.id.type === "Identifier") names.set(item.id.name, { file, type: false });
      } else if (declaration.id) names.set(declaration.id.name, { file, type: isType });
    }
    for (const specifier of statement.specifiers ?? []) {
      const exported = specifier.exported.name ?? specifier.exported.value;
      const isType = typeOnly || specifier.exportKind === "type";
      names.set(exported, { file, type: isType });
    }
  }
  return names;
}

function declaredNames(program) {
  const names = new Set();
  const collect = (pattern) => {
    if (!pattern) return;
    if (pattern.type === "Identifier") names.add(pattern.name);
    else if (pattern.type === "ObjectPattern") for (const property of pattern.properties) collect(property.type === "RestElement" ? property.argument : property.value);
    else if (pattern.type === "ArrayPattern") for (const element of pattern.elements) collect(element);
    else if (pattern.type === "AssignmentPattern") collect(pattern.left);
    else if (pattern.type === "RestElement") collect(pattern.argument);
  };
  for (const statement of program.body) {
    const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (declaration?.type === "VariableDeclaration") for (const item of declaration.declarations) collect(item.id);
    else if (declaration?.id) names.add(declaration.id.name);
    if (statement.type === "ImportDeclaration") for (const specifier of statement.specifiers) names.add(specifier.local.name);
  }
  return names;
}

const readmes = [];
for (const lang of Object.keys(HEADINGS)) {
  for (const example of readdirSync(path.join(root, lang)).sort()) {
    const folder = path.join(root, lang, example);
    const readme = path.join(folder, "README.md");
    if (!statSync(folder).isDirectory() || !existsSync(readme)) continue;
    readmes.push({ lang, example, folder, text: readFileSync(readme, "utf8") });
  }
}

const byExample = new Map();
for (const { lang, example, text } of readmes) byExample.set(example, { ...byExample.get(example), [lang]: text });
const problems = findMissingUsage([...byExample].map(([example, texts]) => ({ example, readmes: texts })));
if (problems.length > 0) {
  console.error(`README usage code missing from the type check:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  process.exit(1);
}

const written = [];
for (const { lang, example, folder, text } of readmes) {
  const blocks = usageBlocks(text, HEADINGS[lang]);
  if (blocks.length === 0) continue;
  const language = blocks.some((block) => block.language === "tsx") ? "tsx" : "ts";
  const code = blocks.map((block) => block.code).join("\n\n");
  const name = `${lang}-${example}.${language}`;
  const declared = declaredNames(parse(code, name));

  const available = new Map();
  for (const file of readdirSync(folder).sort()) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
    // A component and a view type may share a name (QuoteView); the snippet uses the value.
    for (const [exported, entry] of exportsOf(path.join(folder, file))) {
      if (!available.has(exported) || (available.get(exported).type && !entry.type)) available.set(exported, entry);
    }
  }
  const used = new Set(code.match(/[A-Za-z_$][\w$]*/g));
  const imports = new Map();
  for (const identifier of used) {
    const entry = available.get(identifier);
    if (!entry || declared.has(identifier)) continue;
    const specifier = path.relative(out, entry.file).replaceAll("\\", "/").replace(/\.tsx?$/, "");
    const list = imports.get(specifier) ?? [];
    list.push(entry.type ? `type ${identifier}` : identifier);
    imports.set(specifier, list);
  }
  const header = [`// Generated from ${lang}/${example}/README.md (${HEADINGS[lang]}). Do not edit.`];
  for (const [specifier, list] of [...imports].sort()) header.push(`import { ${list.sort().join(", ")} } from "${specifier}";`);
  const fromBehavon = [...used].filter((identifier) => identifier !== "default" && identifier in behavon && !available.has(identifier) && !declared.has(identifier));
  const behavonDefault = used.has("Behavon") && !declared.has("Behavon") && !available.has("Behavon");
  if (behavonDefault || fromBehavon.length > 0) {
    const named = fromBehavon.length > 0 ? `{ ${fromBehavon.sort().join(", ")} }` : "";
    header.push(`import ${[behavonDefault ? "Behavon" : "", named].filter(Boolean).join(", ")} from "behavon";`);
  }
  if (used.has("root") && !declared.has("root")) {
    header.push(`import type { Root } from "react-dom/client";`, "declare const root: Root;");
  }
  writeFileSync(path.join(out, name), `${header.join("\n")}\n\n${code}\n\nexport {};\n`);
  written.push(name);
}
console.log(`Extracted ${written.length} README usage snippets into .generated/readme-usage`);
