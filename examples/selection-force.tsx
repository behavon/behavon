import { useLayoutEffect, useRef, type PointerEvent } from "react";
import type { Action, ForceFrame } from "./d3-originals";

const groups = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc949", "#af7aa1", "#ff9da7", "#9c755f", "#bab0ab"];

function coordinates(event: PointerEvent<SVGCircleElement>) {
  const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM();
  return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}

export function ForceView({ frame, act }: { frame: ForceFrame; act: (action: Action) => void }) {
  const offsets = useRef(new Map<number, { x: number; y: number }>());
  useLayoutEffect(() => {
    if (!frame.running) return;
    const next = requestAnimationFrame(() => act("force-step"));
    return () => cancelAnimationFrame(next);
  }, [act, frame.running, frame.tick]);

  return <svg data-original="force" data-tick={frame.tick} data-running={frame.running}
    viewBox="-464 -300 928 600" width="100%" style={{ touchAction: "none" }}>
    {Array.from(frame.links, ({ __data__: edge }, i) => {
      const { source: a, target: b } = edge;
      return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#999"
        strokeLinecap="round" opacity={0.6} strokeWidth={Math.sqrt(edge.value)} />;
    })}
    {Array.from(frame.nodes, ({ __data__: person }) =>
      <circle key={person.id} data-person={person.id} r={5} cx={person.x} cy={person.y}
        fill={groups[person.group % 10]} stroke="white" strokeWidth={1.5}
        onPointerDown={e => {
          const p = coordinates(e);
          if (!p || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          offsets.current.set(e.pointerId, { x: person.x - p.x, y: person.y - p.y });
          act({ person, x: person.x, y: person.y });
        }}
        onPointerMove={e => {
          const shift = offsets.current.get(e.pointerId);
          if (!shift || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const p = coordinates(e);
          if (p) act({ person, x: p.x + shift.x, y: p.y + shift.y });
        }}
        onLostPointerCapture={e => {
          if (offsets.current.delete(e.pointerId)) act({ person, x: null, y: null });
        }}>
        <title>{person.id}{"\n"}{person.group}</title>
      </circle>)}
  </svg>;
}
