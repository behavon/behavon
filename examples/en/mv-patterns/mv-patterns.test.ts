import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createMvPatterns } from "./mv-patterns";
import type { MvpDisplay } from "./mvp";

const settle = () => Promise.resolve();

describe("mv-patterns", () => {
  it("drives a Passive View imperatively from MVP and keeps MVVM and MVA in sync", async () => {
    const rendered: MvpDisplay[] = [];
    const mv = createMvPatterns({
      initialTarget: 22,
      initialAmbient: 20,
      passiveView: { render: (display) => rendered.push(display) },
    });
    const mvvm = Behavon.getSnapshot(mv.viewModel.view);
    const mva = Behavon.getSnapshot(mv.mvaView.display);

    expect(rendered.at(-1)).toEqual({
      targetText: "22°C",
      statusText: "Room 20°C · Heating",
      canRaise: true,
      canLower: true,
    });
    expect(mvvm()).toMatchObject({ target: 22, modeLabel: "Heat", deltaText: "Raising +2°C" });
    expect(mva()).toMatchObject({ heading: "Target 22°C", detail: "Room 20°C (heat)" });

    // MVP command updates the shared Thermostat -> MVVM and MVA update automatically.
    mv.presenter.onEcoPreset();
    await settle();
    expect(rendered.at(-1)).toMatchObject({ targetText: "19°C", statusText: "Room 20°C · Cooling" });
    expect(mvvm()).toMatchObject({ target: 19, modeLabel: "Cool", deltaText: "Lowering -1°C" });
    expect(mva()).toMatchObject({ heading: "Target 19°C", detail: "Room 20°C (cool)" });

    // MVVM command updates the shared Thermostat -> MVP and MVA update automatically.
    mv.viewModel.raise();
    await settle();
    expect(rendered.at(-1)).toMatchObject({ targetText: "20°C", statusText: "Room 20°C · Holding" });
    expect(mvvm()).toMatchObject({ target: 20, modeLabel: "Idle", deltaText: "On target" });
    expect(mva()).toMatchObject({ heading: "Target 20°C", detail: "Room 20°C (hold)" });

    // MVA view channel emits an adjust intent -> Adapter mediates to Thermostat -> all three update.
    mv.mvaView.adjust(2);
    await settle();
    expect(rendered.at(-1)).toMatchObject({ targetText: "22°C", statusText: "Room 20°C · Heating" });
    expect(mvvm()).toMatchObject({ target: 22, modeLabel: "Heat" });
    expect(mva()).toMatchObject({ heading: "Target 22°C", detail: "Room 20°C (heat)" });

    mv.dispose();
  });

  it("clamps target temperature at the domain bounds and reflects disabled flags in every pattern", async () => {
    const mv = createMvPatterns({ initialTarget: 30, initialAmbient: 25 });
    const mvvm = Behavon.getSnapshot(mv.viewModel.view);
    const mva = Behavon.getSnapshot(mv.mvaView.display);

    expect(mv.passiveViewHost.current()?.canRaise).toBe(false);
    expect(mvvm()?.canRaise).toBe(false);
    expect(mva()?.canRaise).toBe(false);

    mv.viewModel.raise();
    await settle();
    expect(mvvm()?.target).toBe(30);

    mv.dispose();
  });

  it("releases every snapshot on dispose", () => {
    const mv = createMvPatterns();
    const ids = [mv.viewModel.view, mv.mvaView.display];
    mv.dispose();
    for (const id of ids) expect(() => Behavon.getSnapshot(id)).toThrow(/no live owner/);
  });
});
