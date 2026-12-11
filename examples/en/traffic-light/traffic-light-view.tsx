import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { TrafficLightPort } from "./traffic-light";

const colors: Readonly<Record<string, { readonly label: string; readonly paint: string }>> = {
  red: { label: "Red", paint: "#d1242f" },
  green: { label: "Green", paint: "#1a7f37" },
  yellow: { label: "Yellow", paint: "#d4a72c" },
  blinking: { label: "Blinking", paint: "#8c959f" },
};

export function TrafficLightView({ light }: { readonly light: TypedModelRef<TrafficLightPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(light.view), Behavon.getSnapshot(light.view));
  if (view === undefined) return null;
  const color = colors[view.color] ?? { label: view.color, paint: "#8c959f" };
  return (
    <section>
      <output>
        <span aria-hidden="true" style={{ display: "inline-block", width: 16, height: 16, borderRadius: "50%", background: color.paint, marginRight: 6 }} />
        {color.label}
      </output>
      <p>{view.working ? "Working" : "Out of order"}</p>
      {/* While blinking, Next and Break it are disabled on screen, and Model.next skips step() so "repair" only runs via Repair. */}
      <button type="button" disabled={!view.working} onClick={() => light.next()}>Next</button>
      <button type="button" disabled={!view.working} onClick={() => light.fail()}>Break it</button>
      <button type="button" disabled={view.working} onClick={() => light.repair()}>Repair</button>
    </section>
  );
}
