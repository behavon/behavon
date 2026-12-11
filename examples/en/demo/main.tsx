import { connectInspectionBridge } from "behavon/inspector";
import {
  EXAMPLE_TAGS,
  type ExampleTagGroup,
  type ExampleTagId,
  type ExampleTier,
} from "../../catalog";
import { countCasesWithTag, filterDemoCases, type DemoFilterState } from "../../demo-overview";
import { demoCases, type DemoCase } from "./cases";
import { createDemoHost } from "./demo-host";

const bridge = connectInspectionBridge({
  sessionLabel: "behavon-en-demo",
  reconnect: true,
});

const overviewBtn = document.querySelector<HTMLButtonElement>("#overview-btn");
const tierFilter = document.querySelector<HTMLSelectElement>("#tier");
const searchInput = document.querySelector<HTMLInputElement>("#search");
const tagBar = document.querySelector<HTMLElement>("#tag-bar");
const picker = document.querySelector<HTMLSelectElement>("#case")!;
const restart = document.querySelector<HTMLButtonElement>("#restart")!;

const GROUP_LABELS: Record<ExampleTagGroup, string> = {
  core: "Core mechanisms",
  domain: "Application domains",
  specialty: "Machines & PL",
};

let selectedTags: ExampleTagId[] = [];

function currentFilter(): DemoFilterState {
  const rawTier = tierFilter?.value ?? "all";
  const tier: "all" | ExampleTier =
    rawTier === "basic" || rawTier === "integrated" || rawTier === "showcase" ? rawTier : "all";
  return {
    tier,
    query: searchInput?.value ?? "",
    selectedTags,
  };
}

function resetFilterControls(): void {
  selectedTags = [];
  if (tierFilter !== null) tierFilter.value = "all";
  if (searchInput !== null) searchInput.value = "";
}

const tagButtons = new Map<ExampleTagId, HTMLButtonElement>();
let clearFiltersBtn: HTMLButtonElement | undefined;

function ensureTagBar(): void {
  if (tagBar === null || tagButtons.size > 0) return;
  tagBar.innerHTML = "";
  for (const group of ["core", "domain", "specialty"] as const) {
    const row = document.createElement("div");
    row.setAttribute("data-tag-group", group);
    const title = document.createElement("span");
    title.className = "group-label";
    title.textContent = GROUP_LABELS[group];
    row.append(title);

    for (const tag of EXAMPLE_TAGS.filter((t) => t.group === group)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-filter-tag", tag.id);
      btn.title = tag.description.en;
      btn.addEventListener("click", () => toggleTag(tag.id));
      tagButtons.set(tag.id, btn);
      row.append(btn);
    }
    if (group === "specialty") {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.id = "clear-filters";
      clearBtn.textContent = "Reset filters";
      clearBtn.style.marginLeft = "auto";
      clearBtn.addEventListener("click", () => resetAllFilters());
      clearFiltersBtn = clearBtn;
      row.append(clearBtn);
    }
    tagBar.append(row);
  }
}

function renderTagBar(filter: DemoFilterState): void {
  ensureTagBar();
  for (const tag of EXAMPLE_TAGS) {
    const btn = tagButtons.get(tag.id);
    if (btn === undefined) continue;
    const active = filter.selectedTags.includes(tag.id);
    const count = countCasesWithTag(demoCases, filter, tag.id);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.textContent = `${tag.label.en} (${count})`;
    btn.disabled = !active && count === 0;
  }
  if (clearFiltersBtn !== undefined) {
    const hasFilter =
      filter.tier !== "all" || filter.query.trim() !== "" || filter.selectedTags.length > 0;
    clearFiltersBtn.disabled = !hasFilter;
  }
}

function populateOptions(activeCaseId?: string): readonly DemoCase[] {
  const filter = currentFilter();
  const filtered = filterDemoCases(demoCases, filter);
  renderTagBar(filter);
  picker.innerHTML = "";
  picker.append(new Option(`Overview / Choose an example (${filtered.length})`, ""));
  for (const item of filtered) {
    picker.append(new Option(item.optionLabel, item.id));
  }
  if (activeCaseId !== undefined && filtered.some((item) => item.id === activeCaseId)) {
    picker.value = activeCaseId;
  } else {
    picker.value = "";
  }
  return filtered;
}

function isOverviewMode(): boolean {
  const requested = location.hash.slice(1);
  return requested === "" || !demoCases.some((item) => item.id === requested);
}

function openOverview(): void {
  if (location.hash !== "") {
    location.hash = "";
  } else {
    syncScreen();
  }
}

function toggleTag(tag: ExampleTagId): void {
  selectedTags = selectedTags.includes(tag)
    ? selectedTags.filter((id) => id !== tag)
    : [...selectedTags, tag];
  if (isOverviewMode()) {
    syncScreen();
  } else {
    openOverview();
  }
}

function selectSingleTag(tag: ExampleTagId): void {
  if (tierFilter !== null) tierFilter.value = "all";
  if (searchInput !== null) searchInput.value = "";
  selectedTags = [tag];
  openOverview();
}

function resetAllFilters(): void {
  resetFilterControls();
  syncScreen();
}

const navigateToCase = (id: string) => {
  const target = demoCases.find((item) => item.id === id);
  if (target !== undefined) {
    const filtered = filterDemoCases(demoCases, currentFilter());
    if (!filtered.some((item) => item.id === id)) {
      resetFilterControls();
    }
  }
  location.hash = id;
};

const filterByApi = (api: string) => {
  selectedTags = [];
  if (tierFilter !== null) tierFilter.value = "all";
  if (searchInput !== null) searchInput.value = `api:${api}`;
  openOverview();
};

const host = createDemoHost(document.querySelector("#app")!, demoCases, {
  onSelectCase: navigateToCase,
  onFilterApi: filterByApi,
  onSelectTag: selectSingleTag,
  onToggleTag: toggleTag,
  onResetFilters: resetAllFilters,
});

function syncScreen(): void {
  const requested = location.hash.slice(1);
  if (requested === "") {
    const filtered = populateOptions();
    restart.disabled = true;
    if (overviewBtn !== null) overviewBtn.setAttribute("aria-pressed", "true");
    host.showOverview({
      lang: "en",
      filteredCases: filtered,
      filter: currentFilter(),
    });
    return;
  }

  const matched = demoCases.find((item) => item.id === requested);
  if (matched === undefined) {
    const filtered = populateOptions();
    restart.disabled = true;
    if (overviewBtn !== null) overviewBtn.setAttribute("aria-pressed", "true");
    host.showOverview({
      lang: "en",
      filteredCases: filtered,
      filter: currentFilter(),
      unknownHash: requested,
    });
    return;
  }

  let filtered = filterDemoCases(demoCases, currentFilter());
  if (!filtered.some((item) => item.id === matched.id)) {
    resetFilterControls();
  }
  const shown = host.show(matched.id);
  filtered = populateOptions(shown.id);
  void filtered;
  picker.value = shown.id;
  restart.disabled = false;
  if (overviewBtn !== null) overviewBtn.setAttribute("aria-pressed", "false");
}

function handleFilterControlChange(): void {
  if (isOverviewMode()) {
    syncScreen();
    return;
  }
  const currentId = picker.value;
  const filtered = populateOptions(currentId);
  if (filtered.length === 0) {
    openOverview();
  } else if (!filtered.some((item) => item.id === currentId)) {
    location.hash = filtered[0]!.id;
  }
}

overviewBtn?.addEventListener("click", () => {
  openOverview();
});

tierFilter?.addEventListener("change", handleFilterControlChange);
searchInput?.addEventListener("input", handleFilterControlChange);

picker.addEventListener("change", () => {
  location.hash = picker.value;
});

restart.addEventListener("click", () => {
  if (picker.value !== "") {
    host.show(picker.value);
  }
});

window.addEventListener("hashchange", syncScreen);
window.addEventListener(
  "pagehide",
  () => {
    bridge.close();
    host.dispose();
  },
  { once: true },
);

syncScreen();
