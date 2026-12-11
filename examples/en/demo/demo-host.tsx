import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { ExampleTagId } from "../../catalog";
import { DemoOverview, type DemoFilterState } from "../../demo-overview";
import type { DemoCase, DemoInstance } from "./cases";
import { DemoGuideView } from "./demo-guide";

export interface DemoHostOptions {
  readonly onSelectCase?: (id: string) => void;
  readonly onFilterApi?: (api: string) => void;
  readonly onSelectTag?: (tag: ExampleTagId) => void;
  readonly onToggleTag?: (tag: ExampleTagId) => void;
  readonly onResetFilters?: () => void;
}

export interface ShowOverviewOptions {
  readonly lang: "ko" | "en";
  readonly filteredCases: readonly DemoCase[];
  readonly filter: DemoFilterState;
  readonly unknownHash?: string;
}

/**
 * Shows one case at a time (or the overview map) in one React root.
 * When switching, the next screen is rendered first; the previous Models are released
 * only after their screen is gone, so no component reads a released Model.
 */
export function createDemoHost(
  container: Element,
  cases: readonly DemoCase[],
  options?: DemoHostOptions,
) {
  const root = createRoot(container);
  let current: DemoInstance | undefined;
  let shown = 0;
  return {
    show(id: string): DemoCase {
      const selected = cases.find((item) => item.id === id) ?? cases[0];
      if (selected === undefined) throw new Error("no demo cases");
      const next = selected.create();
      const previous = current;
      // A new key every time, so even the same case gets a fresh screen for its fresh Models.
      shown += 1;
      flushSync(() =>
        root.render(
          <div key={shown}>
            <DemoGuideView
              demoCase={selected}
              allCases={cases}
              onSelectCase={options?.onSelectCase}
              onFilterApi={options?.onFilterApi}
              onSelectTag={options?.onSelectTag}
            />
            <section data-case>{next.element}</section>
          </div>,
        ),
      );
      current = next;
      previous?.dispose();
      return selected;
    },
    showOverview(overview: ShowOverviewOptions): void {
      const previous = current;
      shown += 1;
      flushSync(() =>
        root.render(
          <div key={shown}>
            <DemoOverview
              lang={overview.lang}
              allCases={cases}
              filteredCases={overview.filteredCases}
              filter={overview.filter}
              unknownHash={overview.unknownHash}
              onSelectCase={options?.onSelectCase}
              onToggleTag={options?.onToggleTag}
              onResetFilters={options?.onResetFilters}
            />
          </div>,
        ),
      );
      current = undefined;
      previous?.dispose();
    },
    dispose() {
      root.unmount();
      current?.dispose();
      current = undefined;
    },
  };
}
