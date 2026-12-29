import { EXAMPLE_PURPOSE_LABELS } from "../../example-purpose";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CASE_CATALOG,
  CASE_CATALOG_BY_ID,
  EXAMPLE_TAGS,
  EXAMPLE_TAG_BY_ID,
  STARTER_CASE_IDS,
  type ExampleTier,
} from "../../catalog";
import { demoCases as enCases } from "../../en/demo/cases";
import { demoCases as koCases, type DemoCase } from "./cases";

// The "try it in the demo" section of each example README (ko and en) is generated from the guide steps
// of its demo case in demo/cases.tsx. This test fails when a README differs from the guide;
// `npm run docs:demo-guide` (DEMO_GUIDE_WRITE_README=1) writes the sections instead, adding a missing
// section before the first anchor heading the README has, or at the end.
const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const WRITE = process.env.DEMO_GUIDE_WRITE_README === "1";
const WRITE_INDEX = process.env.EXAMPLES_INDEX_WRITE === "1";
const INDEX_START = "<!-- catalog-index:start (generated from catalog.ts; npm run docs:examples-index) -->";
const INDEX_END = "<!-- catalog-index:end -->";

const LANGS = {
  ko: {
    cases: koCases,
    heading: "## 데모에서 해 볼 것",
    intro: (label: string) => `데모 앱(\`npm run demo:ko\`)에서 '${label}' 사례를 열고 다음을 해 봅니다.`,
    anchors: ["## 구성", "## 구현 설명", "## 제한 사항", "## 한계"],
  },
  en: {
    cases: enCases,
    heading: "## Try it in the demo",
    intro: (label: string) => `Open '${label}' in the demo app (\`npm run demo:en\`) and try the following.`,
    anchors: ["## Files", "## Implementation notes", "## Limitations"],
  },
} as const;

const START = "<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->";
const END = "<!-- demo-guide:end -->";
const META_START = "<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->";
const META_END = "<!-- catalog-meta:end -->";

const TIER_TEXT = {
  ko: {
    basic: "Basic · 기능별 기초",
    integrated: "Integrated · 간단한 통합",
    showcase: "Showcase · 테마별 응용",
  },
  en: {
    basic: "Basic · Single feature",
    integrated: "Integrated · Small flow",
    showcase: "Showcase · Domain theme",
  },
} as const;

function buildLearningGuideBlock(lang: keyof typeof LANGS, item: DemoCase, allCases: readonly DemoCase[]): string {
  const byId = new Map(allCases.map((c) => [c.id, c]));
  const linkList = (ids: readonly string[], emptyText: string) =>
    ids.length === 0
      ? emptyText
      : ids
          .map((id) => {
            const target = byId.get(id);
            const title = target ? target.label : id;
            return `[${title}](../${id}/)`;
          })
          .join(", ");

  const apis = item.apis.map((api) => `\`${api}\``).join(", ");
  const stepsSummary = item.guide.steps.join(" ");

  if (lang === "ko") {
    const envNote =
      item.environment === "node-simulated"
        ? " (데모에서는 브라우저 인메모리 시뮬레이션으로 실행되며, Node 실행 코드도 함께 포함합니다.)"
        : "";
    return [
      "## 학습 가이드",
      "",
      `- **분류**: ${TIER_TEXT.ko[item.tier]} · **주제**: ${item.topic}${envNote}`,
      `1. **목적** — ${EXAMPLE_PURPOSE_LABELS[item.purpose][lang]}: ${item.guide.summary}`,
      `2. **사용 기능** — ${apis}`,
      `3. **선행 지식** — ${linkList(item.prerequisites, "없음 (첫 실습으로 바로 시작할 수 있습니다)")}`,
      `4. **실행과 관찰** — ${stepsSummary}`,
      `5. **직접 해보기** — ${item.tryChanging}`,
      `6. **관련 예제** — ${linkList(item.related, "없음")}`,
    ].join("\n");
  }

  const envNote =
    item.environment === "node-simulated"
      ? " (Runs against an in-memory simulation in the browser demo; Node runtime code is included alongside.)"
      : "";
  return [
    "## Learning guide",
    "",
    `- **Tier**: ${TIER_TEXT.en[item.tier]} · **Topic**: ${item.topic}${envNote}`,
    `1. **Purpose** — ${EXAMPLE_PURPOSE_LABELS[item.purpose][lang]}: ${item.guide.summary}`,
    `2. **APIs used** — ${apis}`,
    `3. **Prerequisites** — ${linkList(item.prerequisites, "None (start right here)")}`,
    `4. **Run and observe** — ${stepsSummary}`,
    `5. **Try changing** — ${item.tryChanging}`,
    `6. **Related examples** — ${linkList(item.related, "None")}`,
  ].join("\n");
}

function buildCatalogMetaBlock(lang: keyof typeof LANGS, item: DemoCase): string {
  const tags = item.tags
    .map((tagId) => `\`#${EXAMPLE_TAG_BY_ID.get(tagId)?.label[lang] ?? tagId}\``)
    .join(" ");
  if (lang === "ko") {
    const envNote =
      item.environment === "node-simulated"
        ? " · **환경**: 브라우저 시뮬레이션 (Node 원본 제공)"
        : "";
    return [
      META_START,
      `- **ID**: \`${item.id}\` · **분류**: ${TIER_TEXT.ko[item.tier]} · **주제**: ${item.topic}${envNote}`,
      `- **언제 보는가**: ${item.whenToRead}`,
      `- **테마 키워드**: ${tags}`,
      META_END,
    ].join("\n");
  }
  const envNote =
    item.environment === "node-simulated"
      ? " · **Environment**: Browser simulation (Node runtime source included)"
      : "";
  return [
    META_START,
    `- **ID**: \`${item.id}\` · **Tier**: ${TIER_TEXT.en[item.tier]} · **Topic**: ${item.topic}${envNote}`,
    `- **When to read**: ${item.whenToRead}`,
    `- **Keywords**: ${tags}`,
    META_END,
  ].join("\n");
}

function syncCanonicalCaseMetadata(
  rawText: string,
  lang: keyof typeof LANGS,
  item: DemoCase,
  allCases: readonly DemoCase[],
): string {
  // Normalize stray bare \r before ## headings if present
  let text = rawText.replace(/\r(?!\n)/g, "\n");
  // 1. Canonical H1 title matching catalog.ts
  text = text.replace(/^# [^\r\n]+/, `# ${item.label}`);

  // 2. Sync non-code relative links [Old Label](../targetId/) to canonical [Title](../targetId/)
  const byId = new Map(allCases.map((c) => [c.id, c]));
  text = text.replace(/\[([^\]`\r\n]+)\]\(\.\.\/([a-z0-9-]+)\/\)/g, (full, _oldLabel, targetId: string) => {
    const target = byId.get(targetId);
    return target !== undefined ? `[${target.label}](../${targetId}/)` : full;
  });

  // 3. Ensure ## 학습 가이드 / ## Learning guide carries the catalog-meta block
  const heading = lang === "ko" ? "## 학습 가이드" : "## Learning guide";
  const metaBlock = buildCatalogMetaBlock(lang, item);
  const metaStartIdx = text.indexOf("<!-- catalog-meta:start");
  const metaEndIdx = text.indexOf(META_END);
  if (metaStartIdx >= 0 && metaEndIdx >= 0) {
    return `${text.slice(0, metaStartIdx)}${metaBlock}${text.slice(metaEndIdx + META_END.length)}`;
  }

  if (!text.includes(heading)) {
    const block = buildLearningGuideBlock(lang, item, allCases);
    const lines = text.split("\n");
    const firstAnchor = lines.findIndex((line) => line.startsWith("## ") || line.startsWith("<!-- "));
    const inserted =
      firstAnchor >= 0
        ? `${lines.slice(0, firstAnchor).join("\n").trimEnd()}\n\n${block}\n\n${lines.slice(firstAnchor).join("\n")}`
        : `${text.trimEnd()}\n\n${block}\n`;
    return syncCanonicalCaseMetadata(inserted, lang, item, allCases);
  }

  // Insert metaBlock immediately under `## 학습 가이드` / `## Learning guide`, replacing any legacy `- **분류**:` / `- **Tier**:` bullet line
  const headingRe =
    lang === "ko"
      ? /(## 학습 가이드[ \t]*\r?\n)(?:\r?\n)?(?:- \*\*분류\*\*:[^\r\n]*\r?\n)?/
      : /(## Learning guide[ \t]*\r?\n)(?:\r?\n)?(?:- \*\*Tier\*\*:[^\r\n]*\r?\n)?/;
  return text.replace(headingRe, `$1\n${metaBlock}\n\n`);
}

function renderGuide(lang: keyof typeof LANGS, demoCase: DemoCase): string {
  const steps = demoCase.guide.steps.map((step, index) => `${index + 1}. ${step}`);
  return [START, LANGS[lang].intro(demoCase.label), "", ...steps, END].join("\n");
}

function withGuide(text: string, lang: keyof typeof LANGS, section: string): string {
  const start = text.indexOf("<!-- demo-guide:start");
  const end = text.indexOf(END);
  if (start >= 0 && end >= 0) return `${text.slice(0, start)}${section}${text.slice(end + END.length)}`;
  const block = `${LANGS[lang].heading}\n\n${section}\n\n`;
  const lines = text.split("\n");
  for (const anchor of LANGS[lang].anchors) {
    const at = lines.findIndex((line) => line.trimEnd() === anchor);
    if (at >= 0) {
      const offset = lines.slice(0, at).join("\n").length + (at > 0 ? 1 : 0);
      return `${text.slice(0, offset)}${block}${text.slice(offset)}`;
    }
  }
  return `${text.trimEnd()}\n\n${block.trimEnd()}\n`;
}

describe("example README demo guide sections", () => {
  for (const lang of ["ko", "en"] as const) {
    const cases = LANGS[lang].cases.filter((demoCase) => existsSync(join(examples, lang, demoCase.id, "README.md")));

    it(`${lang}: every demo case has its example README`, () => {
      expect(cases.map((demoCase) => demoCase.id)).toEqual(LANGS[lang].cases.map((demoCase) => demoCase.id));
    });

    for (const demoCase of cases) {
      it(`${lang}/${demoCase.id} README matches the demo guide`, () => {
        if (WRITE_INDEX) return;
        const path = join(examples, lang, demoCase.id, "README.md");
        const text = readFileSync(path, "utf8");
        const withMeta = syncCanonicalCaseMetadata(text, lang, demoCase, LANGS[lang].cases);
        const expected = withGuide(withMeta, lang, renderGuide(lang, demoCase));
        if (WRITE) {
          if (expected !== text) writeFileSync(path, expected);
          return;
        }
        expect(text, `${path}: run npm run docs:demo-guide in examples`).toBe(expected);
      });
    }
  }
});

export function buildCatalogIndexMarkdown(lang: "ko" | "en"): string {
  const ko = lang === "ko";
  const lines: string[] = [INDEX_START, ""];

  // 1. Recommended 6-step starter path
  lines.push(ko ? "## 처음 시작하는 추천 6단계 코스" : "## Recommended 6-step starter path", "");
  lines.push(
    ko
      ? "처음 Behavon 예제를 본다면 아래 6개를 순서대로 열어 보는 것만으로 상태·React 연결·모델 조립·비동기 취소·트랜잭션 롤백의 핵심 흐름을 모두 익힐 수 있습니다."
      : "If you are new to Behavon, open these 6 examples in order to cover state updates, React binding, multi-Model wiring, async cancellation, and atomic transaction rollback.",
    "",
  );
  lines.push(
    ko ? "| 단계 | 예제 (`id` · 제목) | 언제 보는가 |" : "| Step | Example (`id` · Title) | When to read |",
    "| --- | --- | --- |",
  );
  STARTER_CASE_IDS.forEach((id, index) => {
    const entry = CASE_CATALOG_BY_ID.get(id)!;
    lines.push(
      `| ${index + 1} | [\`${entry.id}\`](./${entry.id}/) · ${entry.title[lang]} | ${entry.whenToRead[lang]} |`,
    );
  });
  lines.push("");

  // 2. Browse by Theme & Domain Keywords
  lines.push(
    ko ? "## 관심 테마·키워드별 찾아보기" : "## Browse by theme & domain keywords",
    "",
    ko
      ? "하나의 예제가 여러 영역(예: `ecs` → 게임·시뮬레이션 + 대규모 배열 + 아키텍처)에 걸쳐 있습니다. 관심 있는 키워드를 펼쳐 바로 이동하세요. 브라우저 데모(`npm run demo:ko`)에서는 여러 키워드 칩을 동시에 눌러 교집합으로 필터링할 수 있습니다."
      : "Many examples span multiple concerns (e.g. `ecs` covers simulations, high-perf arrays, and architecture). Expand any keyword below to jump right in, or run `npm run demo:en` to filter interactively by combining multiple keyword chips.",
    "",
  );

  const groupNames = {
    core: ko ? "핵심 메커니즘" : "Core mechanisms",
    domain: ko ? "적용·시스템 영역" : "Application & system domains",
    specialty: ko ? "규칙·언어 전문 영역 (선택 심화)" : "Rule machines & PL specialty (optional deep dives)",
  } as const;

  for (const group of ["core", "domain", "specialty"] as const) {
    lines.push(`### ${groupNames[group]}`, "");
    for (const tag of EXAMPLE_TAGS.filter((t) => t.group === group)) {
      const matching = CASE_CATALOG.filter((entry) => entry.tags.includes(tag.id));
      lines.push(
        `<details>`,
        `<summary><strong>#${tag.label[lang]}</strong> (${matching.length}) — ${tag.description[lang]}</summary>`,
        "",
      );
      for (const entry of matching) {
        lines.push(
          `- [\`${entry.id}\`](./${entry.id}/) **${entry.title[lang]}** — ${entry.whenToRead[lang]}`,
        );
      }
      lines.push("", `</details>`, "");
    }
  }

  // 3. Complete catalog reference by tier; counts follow registrations.
  const tierMeta: readonly { tier: ExampleTier; heading: string }[] = [
    {
      tier: "basic",
      heading: ko ? "## 1. Basic · 기능별 기초" : "## 1. Basic · Single-feature exercises",
    },
    {
      tier: "integrated",
      heading: ko ? "## 2. Integrated · 간단한 통합" : "## 2. Integrated · Small flows",
    },
    {
      tier: "showcase",
      heading: ko ? "## 3. Showcase · 테마별 응용" : "## 3. Showcase · Domain themes",
    },
  ];

  for (const { tier, heading } of tierMeta) {
    const items = CASE_CATALOG.filter((entry) => entry.tier === tier);
    lines.push(
      `${heading} (${items.length})`,
      "",
      ko
        ? "| 예제 (`id` · 제목) | 언제 보는가 | 키워드 |"
        : "| Example (`id` · Title) | When to read | Keywords |",
      "| --- | --- | --- |",
    );
    for (const entry of items) {
      const tagText = entry.tags
        .map((tagId) => `\`#${EXAMPLE_TAG_BY_ID.get(tagId)?.label[lang] ?? tagId}\``)
        .join(" ");
      lines.push(
        `| [\`${entry.id}\`](./${entry.id}/) · ${entry.title[lang]} | ${entry.whenToRead[lang]} | ${tagText} |`,
      );
    }
    lines.push("");
  }

  lines.push(INDEX_END);
  return lines.join("\n");
}

function withCatalogIndex(text: string, block: string): string {
  const start = text.indexOf("<!-- catalog-index:start");
  const end = text.indexOf(INDEX_END);
  if (start >= 0 && end >= 0) {
    return `${text.slice(0, start)}${block}${text.slice(end + INDEX_END.length)}`;
  }
  return `${text.trimEnd()}\n\n${block}\n`;
}

describe("root examples README and bilingual catalog index tables", () => {
  it.each(["ko", "en"] as const)("%s index headings report actual catalog tier counts", (lang) => {
    const markdown = buildCatalogIndexMarkdown(lang);
    for (const [index, tier] of (["basic", "integrated", "showcase"] as const).entries()) {
      const heading = markdown.split("\n").find(line => line.startsWith(`## ${index + 1}. `));
      expect(heading, `${lang}/${tier}`).toMatch(new RegExp(`\\(${CASE_CATALOG.filter(entry => entry.tier === tier).length}\\)$`));
    }
  });

  it("provides examples/README.md as an editor/GitHub entrypoint with starter links and demo commands", () => {
    if (WRITE || WRITE_INDEX) return;
    const rootReadmePath = join(examples, "README.md");
    expect(existsSync(rootReadmePath), "missing examples/README.md").toBe(true);
    const content = readFileSync(rootReadmePath, "utf8");
    expect(content).toContain("ko/README.md");
    expect(content).toContain("en/README.md");
    expect(content).toContain("npm run demo:ko");
    expect(content).toContain("npm run demo:en");
    for (const id of STARTER_CASE_IDS) {
      expect(content, `examples/README.md missing starter link ${id}`).toContain(`ko/${id}/`);
      expect(content, `examples/README.md missing starter link ${id}`).toContain(`en/${id}/`);
    }
  });

  for (const lang of ["ko", "en"] as const) {
    it(`keeps examples/${lang}/README.md catalog index synchronized with catalog.ts`, () => {
      if (WRITE) return;
      const readmePath = join(examples, lang, "README.md");
      const text = readFileSync(readmePath, "utf8");
      const expected = withCatalogIndex(text, buildCatalogIndexMarkdown(lang));
      if (WRITE_INDEX) {
        if (expected !== text) writeFileSync(readmePath, expected);
        return;
      }
      expect(text, `${readmePath}: run npm run docs:examples-index in examples`).toBe(expected);
    });
  }
});
