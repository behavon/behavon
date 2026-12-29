// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { MobilityCharts } from "./mobility-charts";
import { ALL, WORDS, type Query } from "./mobility-types";
import { createJs } from "./mobility-data";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("renders aggregate bins, retains keyed targets across updates and clears empty OD", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const stats = Array(WORDS).fill(0);
  stats[6] = 30; stats[7] = 30; stats[22] = 60; stats[191] = 60;
  stats[446] = 60; stats[456] = 30; stats[457] = 30;
  const render = async (values: number[], lang: "ko" | "en" = "en") => {
    await act(async () => root.render(<MobilityCharts stats={values} query={ALL} onChange={() => {}} lang={lang} />));
  };
  try {
    await render(stats);
    expect(host.querySelectorAll('[data-zone]')).toHaveLength(16);
    expect(host.querySelectorAll('[data-heat]')).toHaveLength(168);
    expect(host.textContent).toContain("15 · Airport");
    expect(host.querySelector('[data-od="0:1"]')?.textContent).toContain("60");
    expect(host.querySelector('[data-heat="0"]')?.getAttribute("title")).toBe("Mon 0:00 · 60");
    expect(host.querySelector('[data-hour="0"]')?.getAttribute("aria-label")).toBe("0:00 · 60");
    expect(host.querySelector('svg title')?.textContent).toBe("0–999 cents: 60");
    const zone = host.querySelector('[data-zone="0"]')!;
    const zoom = host.querySelector<HTMLButtonElement>("[data-map-zoom]")!;
    await act(async () => zoom.click());
    expect(host.querySelector<HTMLElement>(".map")!.style.width).toBe("150%");
    expect(host.querySelector('[data-zone="0"]')).toBe(zone);
    await act(async () => zoom.click());
    expect(host.querySelector<HTMLElement>(".map")!.style.width).toBe("100%");
    const identity = zone.getAttribute("data-selection-id");
    const odNode = host.querySelector('[data-od="0:1"]');
    const next = [...stats]; next[6] = 17;
    await render(next, "ko");
    expect(host.querySelector('[data-zone="0"]')).toBe(zone);
    expect(zone.getAttribute("data-selection-id")).toBe(identity);
    expect(zone.textContent).toContain("17");
    expect(host.querySelector('[data-od="0:1"]')).toBe(odNode);
    expect(host.querySelector('[data-zone="1"]')?.textContent).toContain("30");
    await render(Array(WORDS).fill(0));
    expect(host.querySelectorAll('[data-od]')).toHaveLength(0);
    expect(host.textContent).not.toMatch(/NaN|Infinity/);
    expect(host.querySelectorAll("*").length).toBeLessThan(900);
  } finally { await act(async () => root.unmount()); }
});

it("emits single-zone brushes and half-open time ranges without dropping other filters", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const changes: Query[] = [];
  const query = { ...ALL, minMeters: 500, period: 1 };
  const pointer = async (selector: string, type: string) => {
    await act(async () => host.querySelector(selector)!.dispatchEvent(new MouseEvent(type, { bubbles: true, buttons: 1 })));
  };
  try {
    await act(async () => root.render(<MobilityCharts stats={Array(WORDS).fill(0)} query={query} onChange={q => changes.push(q)} lang="en" />));
    await act(async () => (host.querySelector('[data-zone="15"]') as HTMLElement).click());
    expect(changes.at(-1)).toEqual({ ...query, zone: 15 });
    await pointer('[data-zone="1"]', "pointerdown");
    await pointer('[data-zone="5"]', "pointerover");
    await pointer('[data-zone="5"]', "pointerup");
    expect(changes.at(-1)).toEqual({ ...query, zone: 5 });
    await pointer('[data-hour="8"]', "pointerdown");
    await pointer('[data-hour="5"]', "pointerup");
    expect(changes.at(-1)).toEqual({ ...query, from: 5, to: 9 });
    await act(async () => host.querySelector('[data-hour="23"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(changes.at(-1)).toEqual({ ...query, from: 23, to: 24 });
    await act(async () => host.querySelector('[data-hour="8"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true })));
    expect(changes.at(-1)).toEqual({ ...query, from: 0, to: 24 });
    await pointer('[data-hour="8"]', "pointerdown");
    await pointer('[data-hour="8"]', "pointercancel");
    const count = changes.length;
    await pointer('[data-hour="10"]', "pointerup");
    expect(changes).toHaveLength(count);
  } finally { await act(async () => root.unmount()); }
});

it("recreates its Selection lifetime under StrictMode and removes vanished OD targets", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const stats = Array(WORDS).fill(0); stats[190] = 1;
  const render = async () => {
    await act(async () => root.render(<StrictMode><MobilityCharts stats={[...stats]} query={ALL} onChange={() => {}} lang="en" /></StrictMode>));
  };
  try {
    await render();
    const first = host.querySelector('[data-od="0:0"]');
    expect(first?.textContent).toContain("1");
    stats[190] = 0;
    await render();
    expect(host.querySelector('[data-od="0:0"]')).toBeNull();
    stats[190] = 2;
    await render();
    expect(host.querySelector('[data-od="0:0"]')).not.toBe(first);
    expect(host.querySelector('[data-od="0:0"]')?.textContent).toContain("2");
  } finally { await act(async () => root.unmount()); }
});

it("extends either end of the selected time range instead of dropping selected hours", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const changes: Query[] = [];
  const query = { ...ALL, from: 8, to: 12, zone: 15, period: 1 };
  try {
    await act(async () => root.render(<MobilityCharts stats={Array(WORDS).fill(0)} query={query} onChange={q => changes.push(q)} lang="en" />));
    for (const [hour, key, from, to] of [[8, "ArrowLeft", 7, 12], [11, "ArrowRight", 8, 13]] as const) {
      await act(async () => host.querySelector(`[data-hour="${hour}"]`)!.dispatchEvent(
        new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true })));
      expect(changes.at(-1)).toEqual({ ...query, from, to });
    }
  } finally { await act(async () => root.unmount()); }
});

it("distinguishes an excluded comparison period from a measured zero", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const stats = Array(WORDS).fill(0); stats[457] = 3;
  try {
    await act(async () => root.render(<MobilityCharts stats={stats} query={{ ...ALL, period: 1 }} onChange={() => {}} lang="en" />));
    const period = Array.from(host.querySelectorAll("article")).find(node => node.querySelector("h3")?.textContent === "Previous / current period")!;
    expect(Array.from(period.querySelectorAll(".row b"), node => node.textContent)).toEqual(["—", "3"]);
    expect(period.querySelectorAll(".track")).toHaveLength(1);
    expect(period.textContent).toContain("Excluded by period filter");
    await act(async () => root.render(<MobilityCharts stats={stats} query={ALL} onChange={() => {}} lang="ko" />));
    expect(Array.from(period.querySelectorAll(".row b"), node => node.textContent)).toEqual(["0", "3"]);
    expect(period.querySelectorAll(".track")).toHaveLength(2);
  } finally { await act(async () => root.unmount()); }
});

it("keeps map, rhythm, heat, routes, fares and periods consistent through cross-filter and release", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const kernel = createJs();
  // Acceptance's four hand rows: A->B 1000/500, A->C 2000, B->C 900.
  const data = {
    hour: Uint32Array.from([8, 8, 8, 9]), origin: Uint32Array.from([1, 1, 2, 1]),
    destination: Uint32Array.from([2, 3, 3, 2]), fare: Uint32Array.from([1000, 2000, 900, 500]),
    minutes: Uint32Array.from([10, 30, 15, 5]), meters: Uint32Array.from([2000, 4000, 1000, 500]),
  };
  const render = async (query: Query) => {
    const stats = Array.from(await kernel.run(data, 0, 4, query));
    await act(async () => root.render(<MobilityCharts stats={stats} query={query} onChange={() => {}} lang="en" />));
    return stats;
  };
  const counts = (heading: string) => Array.from(host.querySelectorAll("article"))
    .find(node => node.querySelector("h3")?.textContent === heading)!.querySelectorAll(".row b");
  try {
    expect((await render(ALL)).slice(0, 6)).toEqual([4, 4400, 60, 7500, 500, 2000]);
    const zone = host.querySelector('[data-zone="1"]');
    const route = host.querySelector('[data-od="1:2"]');
    expect((await render({ ...ALL, zone: 1, from: 8, to: 9 })).slice(0, 6)).toEqual([2, 3000, 40, 6000, 1000, 2000]);
    expect(host.querySelector('[data-zone="1"]')).toBe(zone);
    expect(zone?.getAttribute("aria-pressed")).toBe("true");
    expect(zone?.querySelector("strong")?.textContent).toBe("2");
    expect(host.querySelector('[data-zone="2"] strong')?.textContent).toBe("0");
    expect(host.querySelector('[data-hour="8"]')?.getAttribute("aria-label")).toBe("8:00 · 2");
    expect(host.querySelector('[data-hour="9"]')?.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector('[data-heat="8"]')?.getAttribute("title")).toBe("Mon 8:00 · 2");
    expect(host.querySelector('[data-od="1:2"]')).toBe(route);
    expect(Array.from(host.querySelectorAll('[data-od] b'), node => node.textContent)).toEqual(["1", "1"]);
    expect(Array.from(host.querySelectorAll('svg title'), node => node.textContent).slice(0, 3))
      .toEqual(["0–999 cents: 0", "1000–1999 cents: 1", "2000–2999 cents: 1"]);
    expect(Array.from(counts("Previous / current period"), node => node.textContent)).toEqual(["2", "0"]);
    await render({ ...ALL, zone: 15 });
    expect(host.querySelectorAll('[data-od]')).toHaveLength(0);
    expect(host.querySelector('[data-hour="8"]')?.getAttribute("aria-label")).toBe("8:00 · 0");
    await render(ALL);
    expect(zone?.getAttribute("aria-pressed")).toBe("false");
    expect(zone?.querySelector("strong")?.textContent).toBe("3");
    expect(host.querySelector('[data-zone="1"]')).toBe(zone);
    expect(Array.from(counts("Previous / current period"), node => node.textContent)).toEqual(["4", "0"]);
  } finally { kernel.dispose(); await act(async () => root.unmount()); }
});
