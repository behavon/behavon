import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderContextSection } from "../../ko/lolli-verification/context-explanation";
import { renderPropertySection } from "../../ko/lolli-verification/property-explanation";

const here = dirname(fileURLToPath(import.meta.url));
const readmePath = join(here, "README.md");

const SECTIONS: readonly { readonly marker: string; readonly render: () => string }[] = [
  { marker: "context-section", render: () => renderContextSection("en") },
  { marker: "property-section", render: () => renderPropertySection("en") },
];

function withSection(text: string, marker: string, content: string): string {
  const start = new RegExp(`<!-- ${marker}:start[^>]*-->\\r?\\n`).exec(text);
  const end = text.indexOf(`<!-- ${marker}:end -->`);
  if (start === null || end < 0) throw new Error(`README has no ${marker} markers`);
  const from = start.index + start[0].length;
  return `${text.slice(0, from)}${content}\n${text.slice(end)}`;
}

describe("lolli-verification README generated sections (en)", () => {
  it("en README matches the code", () => {
    const text = readFileSync(readmePath, "utf8");
    const expected = SECTIONS.reduce((current, section) => withSection(current, section.marker, section.render()), text);
    expect(text, `${readmePath}: run npm run docs:lolli-verification in examples`).toBe(expected);
  });
});
