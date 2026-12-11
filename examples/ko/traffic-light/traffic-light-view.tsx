import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { TrafficLightPort } from "./traffic-light";

const colors: Readonly<Record<string, { readonly label: string; readonly paint: string }>> = {
  red: { label: "빨강", paint: "#d1242f" },
  green: { label: "초록", paint: "#1a7f37" },
  yellow: { label: "노랑", paint: "#d4a72c" },
  blinking: { label: "점멸", paint: "#8c959f" },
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
      <p>{view.working ? "정상" : "고장"}</p>
      {/* While blinking, Next and Break it are disabled on screen, and Model.next skips step() so "repair" only runs via Repair. */}
      <button type="button" disabled={!view.working} onClick={() => light.next()}>다음</button>
      <button type="button" disabled={!view.working} onClick={() => light.fail()}>고장 내기</button>
      <button type="button" disabled={view.working} onClick={() => light.repair()}>수리</button>
    </section>
  );
}
