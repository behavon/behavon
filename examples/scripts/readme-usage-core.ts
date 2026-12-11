// Reads example README text for extract-readme-usage.mjs. No file access and no other side effects, so
// ../readme-usage.test.ts can check it with strings. Node runs this file directly by stripping its types.
export type Lang = "ko" | "en";
export type UsageBlock = { readonly language: "ts" | "tsx"; readonly code: string };
/** The README text of one example. A language without a README is left out. */
export type ExampleReadmes = { readonly example: string; readonly readmes: Readonly<Partial<Record<Lang, string>>> };

export const HEADINGS: Readonly<Record<Lang, string>> = { ko: "## 사용", en: "## Usage" };
const LANGS: readonly Lang[] = ["ko", "en"];

/** The ts and tsx blocks under `heading`, which must match the whole heading line. */
export function usageBlocks(text: string, heading: string): UsageBlock[] {
  const result: UsageBlock[] = [];
  let inside = false;
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const openFence = /^(`{3,})(\S*)\s*$/.exec(line);
    if (openFence) {
      const marker = openFence[1]!;
      const language = openFence[2]!;
      const body: string[] = [];
      let closed = false;
      for (index += 1; index < lines.length; index += 1) {
        if (lines[index]!.trimEnd() === marker) {
          closed = true;
          break;
        }
        body.push(lines[index]!);
      }
      if (!closed) {
        throw new Error(`Unclosed code fence (${marker}${language}) under "${heading}"`);
      }
      if (inside && (language === "ts" || language === "tsx")) {
        result.push({ language, code: body.join("\n") });
      }
      continue;
    }
    if (line.startsWith("## ")) inside = line.trim() === heading;
  }
  return result;
}

/**
 * Whether the README opens a ts or tsx fence anywhere. Looser than usageBlocks on purpose (any case,
 * indentation, text after the tag), so a fence that usageBlocks does not recognize is still reported.
 */
export function hasTypeScriptFence(text: string): boolean {
  return /^[ \t]*`{3,}[ \t]*tsx?(?=\s|$)/im.test(text);
}

/** One message per README whose usage code would be left out of the type check; empty when none is. */
export function findMissingUsage(examples: readonly ExampleReadmes[]): string[] {
  const problems: string[] = [];
  for (const { example, readmes } of examples) {
    const counts: Partial<Record<Lang, number>> = {};
    for (const lang of LANGS) {
      const text = readmes[lang];
      if (text === undefined) continue;
      const count = usageBlocks(text, HEADINGS[lang]).length;
      counts[lang] = count;
      if (count === 0 && hasTypeScriptFence(text)) {
        problems.push(`${lang}/${example}: README has a ts/tsx block but none under "${HEADINGS[lang]}"`);
      }
    }
    if (counts.ko !== undefined && counts.en !== undefined && counts.ko !== counts.en) {
      problems.push(
        `${example}: usage block counts differ (ko ${counts.ko} under "${HEADINGS.ko}", en ${counts.en} under "${HEADINGS.en}")`,
      );
    }
  }
  return problems;
}
