import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { demoCases, type DemoCase } from "./cases";

const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const START = "<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->";
const END = "<!-- demo-guide:end -->";

function renderGuide(demoCase: DemoCase): string {
  const steps = demoCase.guide.steps.map((step, index) => `${index + 1}. ${step}`);
  return [
    START,
    `Open '${demoCase.label}' in the demo app (\`npm run demo:en\`) and try the following.`,
    "",
    ...steps,
    END,
  ].join("\n");
}

function withGuide(text: string, section: string): string {
  const start = text.indexOf("<!-- demo-guide:start");
  const end = text.indexOf(END);
  if (start >= 0 && end >= 0) return `${text.slice(0, start)}${section}${text.slice(end + END.length)}`;
  return `${text.trimEnd()}\n\n## Try it in the demo\n\n${section}\n`;
}

describe("English example README demo guide sections", () => {
  it("every en demo case has its example README", () => {
    const withReadme = demoCases.filter((demoCase) => existsSync(join(examples, "en", demoCase.id, "README.md")));
    expect(withReadme.map((demoCase) => demoCase.id)).toEqual(demoCases.map((demoCase) => demoCase.id));
  });

  for (const demoCase of demoCases) {
    it(`en/${demoCase.id} README matches the demo guide`, () => {
      const path = join(examples, "en", demoCase.id, "README.md");
      const text = readFileSync(path, "utf8");
      const expected = withGuide(text, renderGuide(demoCase));
      expect(text, `${path}: run npm run docs:demo-guide in examples`).toBe(expected);
    });
  }
});
