// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createMvPatterns } from "./mv-patterns";
import { MvPatternsView } from "./mv-patterns-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("MvPatternsView", () => {
  it("synchronizes MVP, MVVM, and MVA panels through one shared Thermostat", async () => {
    const mv = createMvPatterns({ initialTarget: 22, initialAmbient: 20 });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <MvPatternsView
          presenter={mv.presenter}
          passiveViewHost={mv.passiveViewHost}
          viewModel={mv.viewModel}
          mvaView={mv.mvaView}
        />,
      ),
    );

    const run = async (action: () => void) => {
      await act(async () => {
        action();
        await settle();
      });
    };
    const panel = (label: string) => container.querySelector(`section[aria-label='${label}']`) as HTMLElement;
    const buttonIn = (label: string, text: string) =>
      [...panel(label).querySelectorAll("button")].find((item) => item.textContent === text) as HTMLButtonElement;

    expect(panel("MVP (Passive View)").querySelector("p")?.textContent).toBe("22°C — Room 20°C · Heating");
    expect(panel("MVVM (ViewModel)").querySelector("p")?.textContent).toBe("22°C (Heat) — Raising +2°C");
    expect(panel("MVA (Adapter)").querySelector("p")?.textContent).toBe("Target 22°C — Room 20°C (heat)");

    await run(() => buttonIn("MVP (Passive View)", "Eco (19°C)").click());
    expect(panel("MVP (Passive View)").querySelector("p")?.textContent).toBe("19°C — Room 20°C · Cooling");
    expect(panel("MVVM (ViewModel)").querySelector("p")?.textContent).toBe("19°C (Cool) — Lowering -1°C");
    expect(panel("MVA (Adapter)").querySelector("p")?.textContent).toBe("Target 19°C — Room 20°C (cool)");
    expect(panel("Selected pattern structure and code").querySelector("h4")?.textContent).toBe("MVP (Passive View)");

    await run(() => buttonIn("MVVM (ViewModel)", "+1°C").click());
    expect(panel("MVP (Passive View)").querySelector("p")?.textContent).toBe("20°C — Room 20°C · Holding");
    expect(panel("MVVM (ViewModel)").querySelector("p")?.textContent).toBe("20°C (Idle) — On target");
    expect(panel("MVA (Adapter)").querySelector("p")?.textContent).toBe("Target 20°C — Room 20°C (hold)");
    expect(panel("Selected pattern structure and code").querySelector("h4")?.textContent).toBe("MVVM (ViewModel)");

    await run(() => buttonIn("MVA (Adapter)", "+1°C").click());
    expect(panel("MVP (Passive View)").querySelector("p")?.textContent).toBe("21°C — Room 20°C · Heating");
    expect(panel("MVVM (ViewModel)").querySelector("p")?.textContent).toBe("21°C (Heat) — Raising +1°C");
    expect(panel("MVA (Adapter)").querySelector("p")?.textContent).toBe("Target 21°C — Room 20°C (heat)");
    expect(panel("Selected pattern structure and code").querySelector("h4")?.textContent).toBe("MVA (Model-View-Adapter)");

    await act(async () => root.unmount());
    container.remove();
    mv.dispose();
  });

  it("shows in each code panel only lines that are in the file its first comment names", async () => {
    const mv = createMvPatterns({ initialTarget: 22, initialAmbient: 20 });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <MvPatternsView
          presenter={mv.presenter}
          passiveViewHost={mv.passiveViewHost}
          viewModel={mv.viewModel}
          mvaView={mv.mvaView}
        />,
      ),
    );
    const guide = container.querySelector("section[aria-label='Selected pattern structure and code']") as HTMLElement;
    const here = dirname(fileURLToPath(import.meta.url));

    for (const title of ["MVP (Passive View)", "MVVM (ViewModel)", "MVA (Model-View-Adapter)"]) {
      const tab = [...guide.querySelectorAll("button")].find((item) => item.textContent === title) as HTMLButtonElement;
      await act(async () => tab.click());
      const lines = [...guide.querySelectorAll("pre code > div")].map((item) => item.textContent ?? "");
      const file = /^\/\/ (\S+\.ts) /.exec(lines[0])?.[1];
      expect(file, title).toMatch(/^(mvp|mvvm|mva)\.ts$/);
      const source = readFileSync(join(here, file as string), "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim());
      const shown = lines.map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("//"));
      expect(shown.length, title).toBeGreaterThan(0);
      for (const line of shown) expect(source, `${file}: ${line}`).toContain(line);
    }

    await act(async () => root.unmount());
    container.remove();
    mv.dispose();
  });
});
