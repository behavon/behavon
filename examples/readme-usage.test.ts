import { describe, expect, it } from "vitest";
import { findMissingUsage, usageBlocks } from "./scripts/readme-usage-core";

const readme = (heading: string, tag = "tsx") => `# Title\n\n${heading}\n\n\`\`\`${tag}\nconst a = 1\n\`\`\`\n`;
const rules = (heading: string) => `\n${heading}\n\n\`\`\`ts\nat("x")\n\`\`\`\n`;
const check = (ko?: string, en?: string) =>
  findMissingUsage([{ example: "sample", readmes: { ...(ko === undefined ? {} : { ko }), ...(en === undefined ? {} : { en }) } }]);

const KO_MISSING = 'ko/sample: README has a ts/tsx block but none under "## 사용"';
const EN_MISSING = 'en/sample: README has a ts/tsx block but none under "## Usage"';
const differ = (ko: number, en: number) =>
  `sample: usage block counts differ (ko ${ko} under "## 사용", en ${en} under "## Usage")`;

describe("README usage code missing from the type check", () => {
  it("accepts matching usage sections, with LF and with CRLF", () => {
    expect(check(readme("## 사용"), readme("## Usage"))).toEqual([]);
    expect(check(readme("## 사용").replaceAll("\n", "\r\n"), readme("## Usage"))).toEqual([]);
  });

  it("reports the language whose heading is wrong", () => {
    expect(check(readme("## 실행 예"), readme("## Usage"))).toEqual([KO_MISSING, differ(0, 1)]);
    expect(check(readme("## 사용"), readme("## Use"))).toEqual([EN_MISSING, differ(1, 0)]);
  });

  it("reports both languages when both headings are wrong", () => {
    expect(check(readme("## 실행 예"), readme("## Use"))).toEqual([KO_MISSING, EN_MISSING]);
  });

  it("reports a differing block count when each language has usage code", () => {
    expect(check(readme("## 사용") + "\n```ts\nconst b = 2\n```\n", readme("## Usage"))).toEqual([differ(2, 1)]);
  });

  it("accepts READMEs without ts or tsx blocks", () => {
    expect(check("# 제목\n\n## 사용\n\n```sh\nnpm test\n```\n", "# Title\n")).toEqual([]);
  });

  it("does not extract rule sections, and requires a usage section next to them", () => {
    const ko = readme("## 사용") + rules("## 규칙 읽기");
    const en = readme("## Usage") + rules("## Reading the rules");
    expect(check(ko, en)).toEqual([]);
    expect(usageBlocks(ko, "## 사용")).toEqual([{ language: "tsx", code: "const a = 1" }]);
    expect(check(rules("## 규칙 읽기"), rules("## Reading the rules"))).toEqual([KO_MISSING, EN_MISSING]);
  });

  it.each(["TSX", "Ts"])("reports a %s tag, which is not extracted", (tag) => {
    expect(check(readme("## 사용", tag), readme("## Usage", tag))).toEqual([KO_MISSING, EN_MISSING]);
  });

  it("checks only its own usage section when the other language has no README", () => {
    expect(check(readme("## 사용"))).toEqual([]);
    expect(check(readme("## 실행 예"))).toEqual([KO_MISSING]);
  });
});
