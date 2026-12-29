// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { demoCases } from "./cases";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const run = async (action: () => void) => {
  await act(async () => {
    action();
    await settle();
  });
};

describe("the demo page", () => {
  // Keep cold module transformation outside the navigation timeout.
  beforeAll(async () => {
    const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "index.html"), "utf8");
    const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
    document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/, "");
    location.hash = "";
    await act(async () => {
      await import("./main");
      await settle();
    });
  });

  it("opens the overview map on empty hash, filters by multi-tags and search, recovers from empty filters, and navigates cases", async () => {
    const overviewBtn = document.querySelector("#overview-btn") as HTMLButtonElement;
    const picker = document.querySelector("#case") as HTMLSelectElement;
    const restart = document.querySelector("#restart") as HTMLButtonElement;
    const tierSelect = document.querySelector("#tier") as HTMLSelectElement;
    const searchField = document.querySelector("#search") as HTMLInputElement;
    const caseOptions = () => [...picker.options].filter((opt) => opt.value !== "");
    const summary = () => document.querySelector("[data-guide] p")?.textContent;
    const guideOf = (id: string) => demoCases.find((item) => item.id === id)?.guide.summary;
    const button = (label: string) =>
      [...document.querySelectorAll("[data-case] button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const count = () => document.querySelector("[data-case] output")?.textContent;

    // 1. Opening without a hash shows the self-explanatory Overview map (no active case running).
    expect(document.querySelector("[data-overview]")).not.toBeNull();
    expect(document.querySelector("[data-starter-path]")).not.toBeNull();
    expect(document.querySelector("[data-case]")).toBeNull();
    expect(restart.disabled).toBe(true);
    expect(caseOptions().map((option) => option.textContent)).toEqual(
      demoCases.map((item) => item.optionLabel),
    );

    // 2. Multi-tag filtering narrows cards and select options by intersection (AND), disables 0-count tags, and handles 0 results cleanly.
    const clearFiltersBtn = document.querySelector("#clear-filters") as HTMLButtonElement;
    expect(clearFiltersBtn).not.toBeNull();
    expect(clearFiltersBtn.disabled).toBe(true);

    const simTag = document.querySelector("[data-filter-tag='simulation-game']") as HTMLButtonElement;
    const perfTag = document.querySelector("[data-filter-tag='arrays-performance']") as HTMLButtonElement;
    const d3Tag = document.querySelector("[data-filter-tag='d3-viz']") as HTMLButtonElement;
    expect(simTag).not.toBeNull();
    expect(perfTag).not.toBeNull();

    await run(() => simTag.click());
    expect(simTag.getAttribute("aria-pressed")).toBe("true");
    expect(clearFiltersBtn.disabled).toBe(false);
    expect(d3Tag.disabled).toBe(true);
    expect(caseOptions().map((o) => o.value)).toEqual(["market-simulation", "ecs", "ecs-verification"]);
    expect([...document.querySelectorAll("[data-overview-card]")].map((el) => el.getAttribute("data-overview-card"))).toEqual([
      "market-simulation",
      "ecs",
      "ecs-verification",
    ]);

    await run(() => perfTag.click());
    expect(caseOptions().map((o) => o.value)).toEqual(["ecs", "ecs-verification"]);

    await run(() => {
      searchField.value = "__no_such_keyword__";
      searchField.dispatchEvent(new Event("input"));
    });
    expect(caseOptions()).toHaveLength(0);
    expect(document.querySelector("[data-empty-results]")).not.toBeNull();

    await run(() => clearFiltersBtn.click());
    expect(caseOptions()).toHaveLength(demoCases.length);
    expect(simTag.getAttribute("aria-pressed")).toBe("false");
    expect(d3Tag.disabled).toBe(false);
    expect(clearFiltersBtn.disabled).toBe(true);

    // 3. Clicking a card in the overview navigates to #counter and mounts the case.
    const counterLink = document.querySelector("[data-overview-link='counter']") as HTMLAnchorElement;
    expect(counterLink).not.toBeNull();
    await run(() => counterLink.click());
    await run(() => undefined);
    expect(location.hash).toBe("#counter");
    expect(picker.value).toBe("counter");
    expect(restart.disabled).toBe(false);
    expect(restart.textContent).toBe("처음부터 다시");
    expect(summary()).toBe(guideOf("counter"));

    // "Why it works this way" is folded until it is opened.
    const reasons = document.querySelector("[data-guide] details") as HTMLDetailsElement;
    expect(reasons.open).toBe(false);
    expect(reasons.querySelector("summary")?.textContent).toBe("왜 그렇게 되는가");

    // Start over opens the same case again from its initial state.
    await run(() => button("+5").click());
    expect(count()).toBe("5");
    await run(() => restart.click());
    expect(count()).toBe("0");
    expect(picker.value).toBe("counter");

    // Picking another case changes the address, and the address changes the case.
    await run(() => {
      picker.value = "turnstile";
      picker.dispatchEvent(new Event("change"));
    });
    await run(() => undefined);
    expect(location.hash).toBe("#turnstile");
    expect(summary()).toBe(guideOf("turnstile"));

    await run(() => {
      location.hash = "#elevator";
    });
    await run(() => undefined);
    expect(picker.value).toBe("elevator");
    expect(summary()).toBe(guideOf("elevator"));

    // An unknown hash falls back to the overview map with a clear notice instead of silently trapping in #basic-state.
    await run(() => {
      location.hash = "#nowhere";
    });
    await run(() => undefined);
    expect(document.querySelector("[data-overview]")).not.toBeNull();
    expect(document.querySelector("[data-unknown-hash='nowhere']")).not.toBeNull();
    expect(document.querySelector("[data-case]")).toBeNull();

    // Tier filter and API search narrow options.
    await run(() => {
      tierSelect.value = "basic";
      tierSelect.dispatchEvent(new Event("change"));
    });
    expect(caseOptions().every((opt) => demoCases.find((c) => c.id === opt.value)?.tier === "basic")).toBe(true);

    await run(() => {
      tierSelect.value = "all";
      tierSelect.dispatchEvent(new Event("change"));
      searchField.value = "useFuture";
      searchField.dispatchEvent(new Event("input"));
    });
    expect(caseOptions().map((opt) => opt.value)).toEqual(
      expect.arrayContaining(["basic-future-latest", "basic-future-serial", "search"]),
    );

    // Navigating to a showcase case while tier="showcase" is active, clicking a Basic prerequisite link resets the obstructing tier filter.
    await run(() => {
      searchField.value = "";
      searchField.dispatchEvent(new Event("input"));
      tierSelect.value = "showcase";
      tierSelect.dispatchEvent(new Event("change"));
      location.hash = "#reflective-order";
    });
    await run(() => undefined);
    expect(picker.value).toBe("reflective-order");
    expect(tierSelect.value).toBe("showcase");
    const prereqLink = document.querySelector("[data-guide-prereqs] a[data-case-link='basic-machine']") as HTMLAnchorElement;
    expect(prereqLink).not.toBeNull();
    await run(() => prereqLink.click());
    await run(() => undefined);
    expect(location.hash).toBe("#basic-machine");
    expect(picker.value).toBe("basic-machine");
    expect(tierSelect.value).toBe("all");

    // Clicking a short API button ('v') filters by exact API membership (api:v) rather than broad substring matching.
    const apiChipV = document.querySelector("[data-guide-apis] [data-api-tag='v']") as HTMLButtonElement;
    expect(apiChipV).not.toBeNull();
    await run(() => apiChipV.click());
    await run(() => undefined);
    expect(searchField.value).toBe("api:v");
    const expectedVCases = demoCases.filter((c) => c.apis.includes("v")).map((c) => c.id);
    expect(caseOptions().map((o) => o.value)).toEqual(expectedVCases);
    await run(() => clearFiltersBtn.click());

    await run(() => {
      location.hash = "#basic-machine";
    });
    await run(() => undefined);
    const guideTagChip = document.querySelector("[data-guide] [data-tag-chip='fsm-workflow']") as HTMLButtonElement;
    expect(guideTagChip).not.toBeNull();
    await run(() => guideTagChip.click());
    await run(() => undefined);
    expect(document.querySelector("[data-overview]")).not.toBeNull();
    expect(
      (document.querySelector("[data-filter-tag='fsm-workflow']") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
    await run(() => clearFiltersBtn.click());

    // Selecting the "" placeholder option in #case while viewing a case returns to Overview, as does #overview-btn.
    await run(() => {
      location.hash = "#counter";
    });
    await run(() => undefined);
    expect(document.querySelector("[data-case]")).not.toBeNull();
    await run(() => {
      picker.value = "";
      picker.dispatchEvent(new Event("change"));
    });
    await run(() => undefined);
    expect(document.querySelector("[data-overview]")).not.toBeNull();
    expect(document.querySelector("[data-case]")).toBeNull();

    await run(() => {
      location.hash = "#counter";
    });
    await run(() => undefined);
    expect(document.querySelector("[data-case]")).not.toBeNull();
    await run(() => overviewBtn.click());
    await run(() => undefined);
    expect(document.querySelector("[data-overview]")).not.toBeNull();
    expect(document.querySelector("[data-case]")).toBeNull();

    // The preserved gallery hash and new observatory hash own separate lifetimes.
    for (const id of ["selection-lab", "selection-observatory", "selection-lab"]) {
      await run(() => { location.hash = "#" + id; });
      await run(() => undefined);
      expect(document.querySelector("[data-original-gallery]") !== null).toBe(id === "selection-lab");
      expect(document.querySelector("[data-lab]") !== null).toBe(id === "selection-observatory");
    }
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(document.querySelector("[data-case]")).toBeNull();
  });
});
