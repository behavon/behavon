// Extracts the example code blocks from docs/ko/ (the Korean edition) into tests/docs/.generated/ as modules.
// API pages contribute the blocks under "## 예제"; intro pages contribute every block, grouped by section.
// Each module gets `import Behavon from "behavon"` when missing and exports its top-level values,
// so tests/docs can import and check exactly what the documentation shows.
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docs = path.join(root, "docs", "ko");
const out = path.join(root, "tests/docs/.generated");

mkdirSync(out, { recursive: true });

const pages = [
  ...readdirSync(docs).filter((name) => name.endsWith(".md")).map((name) => ({
    file: path.join(docs, name),
    relative: name,
    sourceLabel: `docs/ko/${name}`,
    prefix: name.replace(/\.md$/, ""),
  })),
  ...readdirSync(path.join(docs, "api")).map((name) => ({
    file: path.join(docs, "api", name),
    relative: `api/${name}`,
    sourceLabel: `docs/ko/api/${name}`,
    prefix: `api-${name.replace(/\.md$/, "")}`,
  })),
  {
    file: path.join(root, "README.ko.md"),
    relative: "root-readme",
    sourceLabel: "README.ko.md",
    prefix: "root-readme",
  },
];

function blocks(text) {
  const result = [];
  let section = "";
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const openFence = /^(`{3,})(\S*)\s*$/.exec(line);
    if (openFence) {
      const marker = openFence[1];
      const language = openFence[2];
      const body = [];
      let closed = false;
      for (index += 1; index < lines.length; index += 1) {
        if (lines[index].trimEnd() === marker) {
          closed = true;
          break;
        }
        body.push(lines[index]);
      }
      if (!closed) {
        throw new Error(`Unclosed code fence (${marker}${language}) in section "${section}"`);
      }
      if (language === "ts" || language === "tsx") {
        result.push({ section, language, code: body.join("\n") });
      }
      continue;
    }
    if (line.startsWith("#")) section = line;
  }
  return result;
}

function topLevelValues(code, language) {
  const ast = parse(code, { sourceType: "module", plugins: ["typescript", ...(language === "tsx" ? ["jsx"] : [])] });
  const names = [];
  for (const statement of ast.program.body) {
    if (statement.type === "VariableDeclaration") {
      for (const declaration of statement.declarations) if (declaration.id.type === "Identifier") names.push(declaration.id.name);
    }
    if ((statement.type === "FunctionDeclaration" || statement.type === "ClassDeclaration") && statement.id) names.push(statement.id.name);
    if (statement.type === "ExportNamedDeclaration") {
      const declaration = statement.declaration;
      if (declaration?.type === "VariableDeclaration") {
        for (const item of declaration.declarations) if (item.id.type === "Identifier") names.push(`!${item.id.name}`);
      }
      if ((declaration?.type === "FunctionDeclaration" || declaration?.type === "ClassDeclaration") && declaration.id) names.push(`!${declaration.id.name}`);
    }
  }
  // Names already exported by the example itself are marked with "!" and skipped.
  return names.filter((name) => !name.startsWith("!"));
}

const written = [];
for (const page of pages) {
  const { file, relative, sourceLabel, prefix } = page;
  const isApi = relative.startsWith("api/");
  const groups = new Map();
  for (const block of blocks(readFileSync(file, "utf8"))) {
    if (isApi && !block.section.startsWith("## 예제")) continue;
    // core-concepts builds one example across its sections.
    const key = relative === "core-concepts.md" ? "all" : block.section;
    const group = groups.get(key) ?? { language: "ts", code: [] };
    if (block.language === "tsx") group.language = "tsx";
    group.code.push(block.code);
    groups.set(key, group);
  }
  let index = 0;
  for (const group of groups.values()) {
    index += 1;
    let code = group.code.join("\n\n");
    if (!/import Behavon\b/.test(code)) code = `import Behavon from "behavon";\n${code}`;
    const names = topLevelValues(code, group.language);
    const name = `${prefix}-${index}.${group.language}`;
    const exports = names.length > 0 ? `\nexport { ${names.join(", ")} };\n` : "\n";
    const targetPath = path.join(out, name);
    const nextContent = `// Generated from ${sourceLabel}. Do not edit.\n${code}\n${exports}`;
    const existingContent = existsSync(targetPath) ? readFileSync(targetPath, "utf8") : undefined;
    if (existingContent !== nextContent) {
      writeFileSync(targetPath, nextContent);
    }
    written.push(name);
  }
}
const writtenSet = new Set(written);
for (const existing of readdirSync(out)) {
  if (!writtenSet.has(existing)) {
    try {
      unlinkSync(path.join(out, existing));
    } catch {
      // Ignore concurrent removal.
    }
  }
}
console.log(`Extracted ${written.length} documentation examples into tests/docs/.generated`);
