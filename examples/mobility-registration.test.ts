import { describe, expect, it } from "vitest";
import { CASE_CATALOG } from "./catalog";
import { filterDemoCases } from "./demo-overview";
import { renderToStaticMarkup } from "react-dom/server";
import { demoCases as koCases } from "./ko/demo/cases";
import { demoCases as enCases } from "./en/demo/cases";

describe("mobility example discovery", () => {
  for (const [lang, cases, prepare] of [
    ["ko", koCases, "데이터 준비"],
    ["en", enCases, "Prepare data"],
  ] as const) {
    for (const [id, mode] of [["mobility-analytics", "dashboard"], ["analytics-benchmark", "benchmark"]] as const) {
      it(`${lang}: opens ${id} in its own mode with 100,000 rows and preparation controls`, () => {
        const instance = cases.find((entry) => entry.id === id)!.create();
        try {
          const html = renderToStaticMarkup(instance.element);
          expect(html).toContain(`data-mobility="${mode}"`);
          expect(html).toMatch(/<option value="100000" selected="">/);
          expect(html).toContain(prepare);
          expect(html).not.toContain("data-comparison");
          expect(html).not.toContain("<progress");
        } finally {
          instance.dispose();
        }
      });
    }
  }
  for (const lang of ["ko", "en"] as const) {
    it(`${lang}: finds both shared-screen cases through performance filters and links between them`, () => {
      const cases = CASE_CATALOG.map((entry) => ({
        ...entry,
        label: entry.title[lang],
        optionLabel: entry.id,
        whenToRead: entry.whenToRead[lang],
        entryFiles: entry.entryFiles[lang],
        topic: entry.topic[lang],
        guide: { summary: "" },
      }));
      const find = (query: string) => filterDemoCases(cases, {
        tier: "showcase", query, selectedTags: ["arrays-performance"],
      });
      const dashboard = find("mobility-analytics");
      const benchmark = find("analytics-benchmark");
      expect(dashboard.map((entry) => entry.id)).toEqual(["mobility-analytics"]);
      expect(benchmark.map((entry) => entry.id)).toEqual(["analytics-benchmark"]);
      expect(dashboard[0]!.related).toContain("analytics-benchmark");
      expect(benchmark[0]!.related).toContain("mobility-analytics");
      expect(dashboard[0]!.entryFiles).toContain("mobility-charts.tsx");
      expect(benchmark[0]!.entryFiles).toContain("mobility-worker.ts");
    });
  }
});
