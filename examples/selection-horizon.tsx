import { useLayoutEffect, useRef, useState } from "react";
import schemes from "./d3-data/colorbrewer.json";
import type { HorizonFrame } from "./d3-originals";

function Strip({ row, history, tick, bands, scheme }: { row: Float64Array; history: Float64Array; tick: number; bands: number; scheme: keyof typeof schemes }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef<{ tick: number; bands: number; scheme: string } | null>(null);
  useLayoutEffect(() => {
    const node = canvas.current!;
    const ctx = node.getContext("2d")!;
    const last = previous.current;
    const incremental = last && last.tick + 1 === tick && last.bands === bands && last.scheme === scheme;
    const values = incremental ? row : history;
    const start = node.width - values.length;
    if (start) ctx.drawImage(node, values.length, 0, start, 29, 0, 0, start, 29);
    ctx.fillStyle = "#fff";
    ctx.fillRect(start, 0, values.length, 29);
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = schemes[scheme][Math.max(0, bands - 3)]![i + Math.max(0, 3 - bands)]!;
      for (let j = 0; j < values.length; j++) {
        const h = Math.round(-values[j]! * bands * 29);
        ctx.fillRect(start + j, (i + 1) * 29 + h, 1, -h);
      }
    }
    previous.current = { tick, bands, scheme };
  }, [row, history, tick, bands, scheme]);
  return <canvas ref={canvas} width={history.length} height={29} style={{ display: "block", imageRendering: "pixelated", width: "100%", marginBottom: 1 }} />;
}

function TimeAxis({ frame }: { frame: HorizonFrame }) {
  const width = frame.history[0]!.length;
  const start = frame.time - frame.period * width;
  // The 241-second window uses quarter-minute boundaries.
  const ticks = [];
  for (let time = Math.ceil(start / 15000) * 15000; time <= frame.time; time += 15000) {
    const x = (time - start) / frame.period;
    if (x < 10 || x >= width - 10) continue;
    const date = new Date(time);
    const seconds = date.getSeconds();
    const hours = String(date.getHours() % 12 || 12).padStart(2, "0");
    const label = seconds ? ":" + seconds : hours + ":" + String(date.getMinutes()).padStart(2, "0");
    ticks.push(<g key={time} transform={`translate(${x + 0.5},30)`}>
      <line y2={-6} stroke="currentColor" />
      <text y={-9} textAnchor="middle" fill="currentColor">{label}</text>
    </g>);
  }
  return <svg viewBox={`0 0 ${width} 30`} width="100%" fontSize={10} style={{ display: "block" }}>{ticks}</svg>;
}

export function HorizonView({ frame }: { frame: HorizonFrame }) {
  const [bands, setBands] = useState(7);
  const [scheme, setScheme] = useState<keyof typeof schemes>("Greens");
  const [marker, setMarker] = useState(0);
  return <div data-original="horizon" data-tick={frame.tick}>
    <select value={scheme} onChange={e => setScheme(e.target.value as keyof typeof schemes)}>
      {Object.keys(schemes).map(name => <option key={name}>{name}</option>)}</select>
    <label> Bands {bands} <input type="range" min={1} max={9} value={bands} onChange={e => setBands(+e.target.value)} /></label>
    <div style={{ position: "relative" }} onPointerMove={e => setMarker(e.clientX - e.currentTarget.getBoundingClientRect().left)}>
      <TimeAxis frame={frame} />
      {Array.from(frame.rows, ({ __data__: datum }, i) => <div key={i} style={{ position: "relative" }}>
        <Strip row={datum} history={frame.history[i]!} tick={frame.tick} bands={bands} scheme={scheme} />
        <small style={{ position: "absolute", top: 3, left: 4 }}>{i}</small>
      </div>)}
      <div style={{ position: "absolute", left: marker, top: 24, bottom: 0, borderLeft: "1px solid black", pointerEvents: "none" }} />
    </div>
  </div>;
}
