import { useLayoutEffect, useRef, useState } from "react";
import type { StateRanking } from "./d3-originals";

const percent = (value: number) => (100 * value).toFixed(1) + "%";
const width = (value: number, max: number) => value / max * 960;

interface Bar {
  state: string;
  valueAt(age: string): number;
  value: number;
  rankY: number;
  y: number;
  w: number;
  opacity: number;
}
interface Tick { value: number; x: number; opacity: number }
interface Plot { bars: Bar[]; ticks: Tick[]; age: string; max: number }

function layout(frame: StateRanking): Plot {
  const max = frame.rows[Symbol.iterator]().next().value!.__data__.value;
  const bars = Array.from(frame.rows, ({ __data__: row }, i) => {
    // Ten rounded bands in 220 units with 10% padding.
    const y = 6 + 21 * i;
    return { ...row, rankY: y, y, w: width(row.value, max), opacity: 1 };
  });
  const unit = 10 ** Math.floor(Math.log10(max / 10));
  const ratio = unit * 10 / max;
  const step = unit * (ratio <= .15 ? 10 : ratio <= .35 ? 5 : ratio <= .75 ? 2 : 1);
  const ticks = Array.from({ length: 1 + Math.floor(max / step) }, (_, i) => {
    const value = Number((i * step).toPrecision(12));
    return { value, x: width(value, max), opacity: 1 };
  });
  return { bars, ticks, age: frame.age, max };
}

function transition(previous: Plot, next: Plot) {
  const bars = new Map(previous.bars.map(bar => [bar.state, bar]));
  const moves = next.bars.map(to => {
    const old = bars.get(to.state);
    bars.delete(to.state);
    const from = old ?? { ...to, y: to.y + 220, opacity: 0, w: width(to.valueAt(previous.age), previous.max) };
    return { from, to };
  });
  for (const from of bars.values()) {
    const value = from.valueAt(next.age);
    moves.push({ from, to: { ...from, value, y: from.rankY + 220, opacity: 0, w: width(value, next.max) } });
  }
  const ticks = new Map(previous.ticks.map(tick => [tick.value, tick]));
  const shifts = next.ticks.map(to => {
    const from = ticks.get(to.value) ?? { ...to, x: width(to.value, previous.max), opacity: 0 };
    ticks.delete(to.value);
    return { from, to };
  });
  for (const from of ticks.values()) {
    shifts.push({ from, to: { ...from, x: width(from.value, next.max), opacity: 0 } });
  }
  return (progress: number): Plot => {
    if (progress >= 1) return next;
    const t = progress < .5 ? 4 * progress ** 3 : 1 - 4 * (1 - progress) ** 3;
    const mix = (a: number, b: number) => a + (b - a) * t;
    return {
      ...next,
      bars: moves.map(({ from, to }) => ({
        ...to, y: mix(from.y, to.y), w: mix(from.w, to.w), opacity: mix(from.opacity, to.opacity),
      })),
      ticks: shifts.map(({ from, to }) => ({
        ...to, x: mix(from.x, to.x), opacity: mix(from.opacity, to.opacity),
      })),
    };
  };
}

export function StateChart({ frame, act }: { frame: StateRanking; act: (age: string) => void }) {
  const [plot, setPlot] = useState(() => layout(frame));
  const current = useRef(plot);
  const last = useRef(frame);
  const menu = useRef<HTMLSelectElement>(null);
  const alt = useRef(false);
  useLayoutEffect(() => {
    const press = (event: KeyboardEvent) => { alt.current = event.altKey; };
    const release = () => { alt.current = false; };
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", release);
    };
  }, []);
  useLayoutEffect(() => {
    if (last.current === frame) return;
    last.current = frame;
    if (frame.automatic) menu.current?.focus();
    const paint = transition(current.current, layout(frame));
    const start = performance.now();
    const duration = alt.current ? 7500 : 750;
    let handle: number;
    function step(now: number) {
      const progress = Math.max(0, (now - start) / duration);
      current.current = paint(progress);
      setPlot(current.current);
      if (progress < 1) handle = requestAnimationFrame(step);
    }
    step(start);
    return () => cancelAnimationFrame(handle);
  }, [frame]);

  return <div data-original="states">
    <style>{'[data-original="states"] .bar:hover rect { fill: brown }'}</style>
    <svg viewBox="0 0 1040 250" width="100%" style={{ font: "10px sans-serif" }}>
      <g transform="translate(40,20)">
        {plot.bars.map(bar =>
          <g className="bar" key={bar.state} data-state={bar.state} transform={`translate(0,${bar.y})`}
            style={{ fillOpacity: bar.opacity }}>
            <rect width={bar.w} height={19} fill="steelblue" />
            <text className="label" x={-3} y={9.5} dy=".35em" textAnchor="end">{bar.state}</text>
            <text className="value" x={bar.w - 3} y={9.5} dy=".35em" textAnchor="end" fill="white">{percent(bar.value)}</text>
          </g>)}
        <g className="x axis" shapeRendering="crispEdges">
          {plot.ticks.map(tick => <g key={tick.value} transform={`translate(${tick.x},0)`} style={{ opacity: tick.opacity }}>
            <line className="tick" y2={230} stroke="white" strokeOpacity={.8} />
            <text y={-3} textAnchor="middle">{percent(tick.value)}</text>
          </g>)}
        </g>
        <g className="y axis"><line className="domain" y2={220} /></g>
      </g>
    </svg>
    <b>Top States by Age Bracket, 2008</b><br />
    <label>Age: <select ref={menu} value={frame.age} onChange={e => act(e.target.value)}>
      {frame.ages.map(age => <option key={age}>{age}</option>)}</select></label>
  </div>;
}
