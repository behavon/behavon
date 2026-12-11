import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { LetterFrame } from "./selection-letters-model";

function Letter({ value, x, entered, finish }: { value: string; x?: number; entered: boolean; finish: (key: string) => void }) {
  const ref = useRef<SVGTextElement>(null);
  useLayoutEffect(() => {
    const text = ref.current!;
    const startX = Number(text.getAttribute("x") ?? x ?? 0);
    const startY = Number(text.getAttribute("y") ?? -30);
    const start = performance.now();
    let handle: number;
    function move(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / 750));
      const progress = t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
      text.setAttribute("x", String(startX + ((x ?? startX) - startX) * progress));
      text.setAttribute("y", String(startY + ((x === undefined ? 30 : 0) - startY) * progress));
      if (t < 1) handle = requestAnimationFrame(move);
      else if (x === undefined) finish(value);
    }
    move(start);
    return () => cancelAnimationFrame(handle);
  }, [finish, value, x]);

  return <text ref={ref} fill={x === undefined ? "brown" : entered ? "green" : "black"}>{value}</text>;
}

export function LetterView({ frame, act, ko }: { frame: LetterFrame; act: (key: string) => void; ko: boolean }) {
  const active = frame.entered + frame.updated;
  const [visible, setVisible] = useState(active);
  const leaving = [...visible].filter(value => !active.includes(value)).join("");
  if (visible !== active + leaving) setVisible(active + leaving);
  const finish = useCallback((key: string) => setVisible(keys => keys.replace(key, "")), []);
  const glyphs = Array.from(frame.rows, ({ __data__: datum }, i) =>
    <Letter finish={finish} key={datum} value={datum} entered={frame.entered.includes(datum)} x={i * 16} />);
  for (const value of leaving) glyphs.push(<Letter finish={finish} key={value} value={value} entered={false} />);
  return <div data-original="letters">
    <code>useSelection → selectAll().data(input, letter =&gt; letter) → join(enter =&gt; enter.append(create))</code>
    <div>
      <button onClick={() => act("ABC")}>ABC</button>
      <button onClick={() => act("BCD")}>BCD</button>
      <button onClick={() => act("auto")}>{ko ? "자동 재생" : "Auto play"}</button>
    </div>
    <svg viewBox="0 -50 450 92" style={{ maxWidth: 640, width: "100%" }}>
      {glyphs}
    </svg>
    <p>Enter {frame.entered || "—"} · Update {frame.updated || "—"} · Exit {frame.exited || "—"}</p>
    <small>{ko ? "ABC 다음 BCD를 누르면 B와 C는 같은 노드로 유지되고 A가 빠지고 D가 들어옵니다." :
      "Choose ABC then BCD. B and C keep their nodes, A exits and D enters."}</small>
  </div>;
}
