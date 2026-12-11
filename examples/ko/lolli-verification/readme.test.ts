import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderContextSection, type Lang } from "./context-explanation";
import { renderPropertySection } from "./property-explanation";

// The context and property sections of the ko and en READMEs are generated from context-explanation.ts and
// property-explanation.ts. This test fails when a README differs from the code;
// `npm run docs:lolli-verification` (LOLLI_VERIFICATION_WRITE_README=1) writes the sections instead.
const here = dirname(fileURLToPath(import.meta.url));
const READMES: Readonly<Record<Lang, string>> = {
  ko: join(here, "README.md"),
  en: join(here, "..", "..", "en", "lolli-verification", "README.md"),
};
const SECTIONS: readonly { readonly marker: string; readonly render: (lang: Lang) => string }[] = [
  { marker: "context-section", render: renderContextSection },
  { marker: "property-section", render: renderPropertySection },
];

function withSection(text: string, marker: string, content: string): string {
  const start = new RegExp(`<!-- ${marker}:start[^>]*-->\\r?\\n`).exec(text);
  const end = text.indexOf(`<!-- ${marker}:end -->`);
  if (start === null || end < 0) throw new Error(`README has no ${marker} markers`);
  const from = start.index + start[0].length;
  return `${text.slice(0, from)}${content}\n${text.slice(end)}`;
}

describe("lolli-verification README generated sections", () => {
  for (const lang of ["ko", "en"] as const) {
    it(`${lang} README matches the code`, () => {
      const path = READMES[lang];
      const text = readFileSync(path, "utf8");
      const expected = SECTIONS.reduce((current, section) => withSection(current, section.marker, section.render(lang)), text);
      if (process.env.LOLLI_VERIFICATION_WRITE_README === "1") {
        if (expected !== text) writeFileSync(path, expected);
        return;
      }
      expect(text, `${path}: run npm run docs:lolli-verification in examples`).toBe(expected);
    });
  }
});
