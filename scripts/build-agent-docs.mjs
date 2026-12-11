// Builds the documents for AI coding agents from docs/en/, the English documentation:
// - llms.txt: an index of the documentation (llmstxt.org)
// - llms-full.txt: every docs/en page in reading order
// - skills/*/SKILL.md: hand-written guidance; the code between
//   `<!-- docs-example: <page>#<Heading> -->` and `<!-- /docs-example -->` is the first code block
//   under that heading of docs/en/<page>, copied by this script.
// docs/en code is checked against docs/ko by tests/docs/examples.test.ts, and the docs/ko examples are
// extracted and run, so the copied code is code that runs.
// `--check` writes nothing and fails when a file differs from what this script would write.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docs = path.join(root, "docs", "en");
const check = process.argv.includes("--check");
const repository = "https://github.com/behavon/behavon/blob/main";

function read(file) {
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

/** Pages in the order docs/en/README.md links them, README first. */
function pagesInReadingOrder() {
  const readme = read(path.join(docs, "README.md"));
  const pages = ["README.md"];
  for (const match of readme.matchAll(/\]\(\.\/([^)#]+\.md)(?:#[^)]*)?\)/g)) {
    const page = match[1];
    if (!pages.includes(page) && existsSync(path.join(docs, page))) pages.push(page);
  }
  return pages;
}

/** The first fenced code block under `## heading` (or `### heading`) of a docs/en page. */
function exampleBlock(reference) {
  const [page, heading] = reference.split("#");
  const file = path.join(docs, page);
  if (!existsSync(file)) throw new Error(`docs-example: docs/en/${page} does not exist`);
  const lines = read(file).split("\n");
  const start = lines.findIndex((line) => /^#{2,3} /.test(line) && line.replace(/^#{2,3} /, "").trim() === heading);
  if (start < 0) throw new Error(`docs-example: docs/en/${page} has no heading "${heading}"`);
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^#{1,3} /.test(lines[index])) break;
    const fence = /^(`{3,})\S*\s*$/.exec(lines[index]);
    if (!fence) continue;
    const end = lines.findIndex((line, at) => at > index && line === fence[1]);
    if (end < 0) throw new Error(`docs-example: unclosed code block in docs/en/${page}`);
    return lines.slice(index, end + 1).join("\n");
  }
  throw new Error(`docs-example: no code block under "${heading}" in docs/en/${page}`);
}

function fillExamples(text) {
  return text.replace(
    /<!-- docs-example: ([^ ]+) -->\n[\s\S]*?<!-- \/docs-example -->/g,
    (_, reference) => `<!-- docs-example: ${reference} -->\n${exampleBlock(reference)}\n<!-- /docs-example -->`,
  );
}

/** Rewrites links between docs/en pages so they still work from the repository root. */
function rootRelativeLinks(text, page) {
  const dir = path.posix.dirname(page);
  return text.replace(/\]\((\.\.?\/[^)\s]+)\)/g, (whole, target) => {
    const resolved = path.posix.normalize(path.posix.join("docs/en", dir, target));
    return `](${resolved})`;
  });
}

function buildLlmsTxt(pages) {
  const readme = read(path.join(docs, "README.md"));
  const description = JSON.parse(read(path.join(root, "package.json"))).description;
  const lines = [
    "# Behavon",
    "",
    `> ${description}. Models are functions that call React-style Hooks outside React; state, Signals, Slots, snapshots, transactions and rewriting machines have their own execution rules, documented below.`,
    "",
    "The npm package contains `llms-full.txt` (every page below in one file) and `skills/behavon-authoring/SKILL.md` and `skills/behavon-debugging/SKILL.md`.",
    "",
  ];
  const titles = new Map();
  for (const page of pages) {
    const title = /^# (.+)$/m.exec(read(path.join(docs, page)))?.[1] ?? page;
    titles.set(page, title);
  }
  // Each README heading with links becomes an llms.txt section of the same name.
  let section;
  let written;
  for (const line of readme.split("\n")) {
    const heading = /^##+ (.+)$/.exec(line);
    if (heading) {
      section = heading[1];
      continue;
    }
    const link = /^- \[(.+?)\]\(\.\/([^)#]+\.md)[^)]*\)(?::\s*(.*))?$/.exec(line);
    if (link === null || section === undefined) continue;
    if (written !== section) {
      lines.push("", `## ${section}`, "");
      written = section;
    }
    const [, label, page, note] = link;
    lines.push(`- [${label.replace(/`/g, "")}](${repository}/docs/en/${page}): ${note ?? titles.get(page) ?? page}`);
  }
  lines.push(
    "",
    "## Optional",
    "",
    `- [DevTools MCP](${repository}/packages/devtools-mcp/README.md): tools an agent uses to inspect a running Behavon app`,
    "",
  );
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

function buildLlmsFullTxt(pages) {
  const parts = [
    "# Behavon documentation (full text)",
    "",
    "Generated from docs/en/ by scripts/build-agent-docs.mjs. Each page starts with a `Source:` line.",
  ];
  for (const page of pages) {
    parts.push("", "---", "", `Source: docs/en/${page}`, "", rootRelativeLinks(read(path.join(docs, page)), page).trim());
  }
  return `${parts.join("\n")}\n`;
}

const pages = pagesInReadingOrder();
const outputs = [
  ["llms.txt", buildLlmsTxt(pages)],
  ["llms-full.txt", buildLlmsFullTxt(pages)],
  ...["behavon-authoring", "behavon-debugging"].map((name) => {
    const file = `skills/${name}/SKILL.md`;
    return [file, fillExamples(read(path.join(root, file)))];
  }),
];

let stale = 0;
for (const [file, content] of outputs) {
  const target = path.join(root, file);
  const current = existsSync(target) ? read(target) : undefined;
  if (current === content) continue;
  if (check) {
    stale += 1;
    console.error(`[docs:agents] ${file} is out of date; run npm run docs:agents`);
  } else {
    writeFileSync(target, content);
    console.log(`[docs:agents] wrote ${file}`);
  }
}
if (stale > 0) process.exit(1);
if (check) console.log("[docs:agents] agent documents are up to date");
