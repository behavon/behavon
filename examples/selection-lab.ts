import Behavon, { type Model, type Selection, type SelectionTool, type SelectionView, type Signal, type SnapshotRootId } from "behavon";

import { READINGS, ADJACENCY, type SiteId } from "./selection-observatory-data";

type Zone = "North" | "South";
type Site = {
  id: string; zone: Zone; score: number; visits: number; rank: number;
  x: number; y: number; vx: number; vy: number;
};
interface Link { id: string; source: Site; target: Site }
interface Branch { id: Zone; total: number; sites: Site[] }
type Members<T, C = T> = SelectionView<T, C>["selection"];
interface Frame {
  cursor: number;
  time: number;
  selectedId: SiteId | null;
  missing: SiteId[];
  step: number;
  entered: string[];
  updated: string[];
  exited: string[];
  sites: Members<Site>;
  links: Members<Link>;
  tree: SelectionTool<Branch, Site>["document"];
}
export interface LabPort {
  frame: SnapshotRootId<Frame>;
  next: Signal;
  select: Signal<[id: SiteId | null]>;
}
const port = Behavon.createPort<LabPort>({
  frame: Behavon.SnapshotType(),
  next: Behavon.SignalType(),
  select: Behavon.SignalType(),
});

function site(id: string, zone: Zone): Site {
  return { id, zone, score: 0, visits: 0, rank: 0, x: 0, y: 0, vx: 0, vy: 0 };
}

// One fixed-alpha tick with equal link strengths.
function pull({ source, target }: Link, spokes: number) {
  const dx = target.x + target.vx - source.x - source.vx;
  const dy = target.y + target.vy - source.y - source.vy;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const impulse = 0.35 * (length - 94) / (length * (spokes + 1));
  source.vx += dx * impulse;
  source.vy += dy * impulse;
  target.vx -= dx * impulse * spokes;
  target.vy -= dy * impulse * spokes;
}

export const SelectionLab: Model<undefined, undefined, LabPort> = () => {
  const frame = Behavon.useExport(port, "frame");
  const [, publish] = Behavon.useSnapshot(frame);
  const step = Behavon.useMutable(0);
  const selected = Behavon.useMutable<SiteId | null>(null);
  const current = Behavon.useMutable<Frame | undefined>(undefined);
  const sensors = Behavon.useMutable<Selection<Site> | undefined>(undefined);
  const points = Behavon.useSelection<Site>();
  const edges = Behavon.useSelection<Link>();
  const regions = Behavon.useSelection<Branch, Site>();

  const next = Behavon.useCallback(() => {
    const tick = step.get();
    const values = READINGS[tick % READINGS.length]!;
    const instruments = sensors.get() ?? points.select([
      site("A", "North"), site("B", "North"), site("C", "South"), site("D", "South"),
    ]);
    if (!sensors.get()) sensors.set(instruments);
    const missing: SiteId[] = [];
    instruments.each((datum, i) => {
      datum.score = values[i] ?? 0;
      if (values[i] === null) missing.push(datum.id as SiteId);
    });
    const active = instruments.filter(d => d.score >= 40).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    function* ranked() {
      for (const { __data__: datum } of active) yield datum;
    }
    const binding = points.document.selectAll().data(ranked(), d => d.id);
    const entered: string[] = [], updated: string[] = [], exited: string[] = [];
    // Consume exits before the default join removes them from the document.
    for (const { __data__: datum } of binding.exit()) {
      exited.push(datum.id);
      datum.visits = 0;
    }
    const joined = binding.join(
      enter => enter.append(() => ({})).each((datum) => {
        entered.push(datum.id);
        const i = datum.id.charCodeAt(0) - 65;
        datum.x = 60 + 95 * i;
        datum.y = 40 + (i % 2) * 130 + i * 4;
        datum.vx = datum.vy = 0;
        datum.visits = 1;
      }),
      update => update.each((datum) => {
        updated.push(datum.id);
        datum.visits++;
      }),
    );

    const north: Branch = { id: "North", total: 0, sites: [] };
    const south: Branch = { id: "South", total: 0, sites: [] };
    const links: Link[] = [];
    let siteA: Site | undefined, siteB: Site | undefined, siteC: Site | undefined, siteD: Site | undefined;
    joined.each((datum, i) => {
      datum.rank = i + 1;
      const region = datum.zone === "North" ? north : south;
      region.total += datum.score;
      region.sites.push(datum);
      if (datum.id === "A") siteA = datum;
      else if (datum.id === "B") siteB = datum;
      else if (datum.id === "C") siteC = datum;
      else siteD = datum;
    });
    for (const [a, b] of ADJACENCY) {
      const source = a === "A" ? siteA : a === "B" ? siteB : siteC;
      const target = b === "B" ? siteB : b === "C" ? siteC : siteD;
      if (source && target) links.push({ id: a + "-" + b, source, target });
    }
    const branches = regions.document.selectAll().data([north, south], d => d.id).join(enter => enter.append(() => ({})));
    branches.selectAll().data(region => region.sites, d => d.id).join(enter => enter.append(() => ({})));
    const connected = edges.document.selectAll().data(links, d => d.id).join(enter => enter.append(() => ({})));
    connected.each((datum) => pull(datum, links.length));

    // A calculation-only attractor follows the heavier branch. It never enters the view.
    points.select([{ x: north.total >= south.total ? 160 : 240, y: 110 }]).each((center) => {
      joined.each((d) => {
        d.vx = (d.vx + (center.x - d.x) * 0.08) * 0.6;
        d.vy = (d.vy + (center.y - d.y) * 0.08) * 0.6;
        d.x += d.vx;
        d.y += d.vy;
      });
    });
    step.set(tick + 1);
    const value: Frame = {
      cursor: tick % READINGS.length, time: (tick % READINGS.length) * 1200,
      selectedId: selected.get(),
      missing,
      step: tick + 1, entered, updated, exited,
      sites: points.document.selection, links: edges.document.selection, tree: regions.document,
    };
    current.set(value);
    publish(value);
  }, [step, sensors, points, edges, regions, publish, selected, current]);
  const select = Behavon.useCallback((id: SiteId | null) => {
    selected.set(id);
    const value = current.get();
    if (value) {
      const updated = { ...value, selectedId: id };
      current.set(updated);
      publish(updated);
    }
  }, [selected, current, publish]);
  Behavon.useSignal(port, "select", select);
  Behavon.useExport(port, "select");
  Behavon.useSignal(port, "next", next);
  Behavon.useExport(port, "next");
  Behavon.useEffect(() => { next(); }, [next]);
  return undefined;
};
