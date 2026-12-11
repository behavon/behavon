/// <reference types="vite/client" />
import Behavon, { type Model, type SelectionView, type Signal, type SnapshotRootId } from "behavon";
import { prepareNetwork, prepareTree, stepNetwork, type Edge, type Person, type TreeLink, type TreeNode } from "./selection-layout";
export type { Person, TreeNode } from "./selection-layout";
import { useLetters, randomLetters, type LetterFrame } from "./selection-letters-model";
import statesCsv from "./d3-data/states-age.csv?raw";
import flare from "./d3-data/flare-2.json?raw";
import network from "./d3-data/miserables.json?raw";

export type Case = "letters" | "states" | "tree" | "force" | "horizon";
type Members<T> = SelectionView<T>["selection"];
interface Bar { state: string; value: number; valueAt(age: string): number }
export interface StateRanking {
  kind: "states";
  rows: Members<Bar>;
  age: string;
  ages: string[];
  automatic: boolean;
}
type Frame =
  | LetterFrame
  | StateRanking
  | { kind: "tree"; nodes: Members<TreeNode>; links: Members<TreeLink>; source: TreeNode; root: TreeNode; maxDepth: number }
  | { kind: "force"; nodes: Members<Person>; links: Members<Edge>; tick: number; running: boolean }
  | { kind: "horizon"; rows: Members<Float64Array>; history: readonly Float64Array[]; time: number; tick: number; period: number };
export type ForceFrame = Extract<Frame, { kind: "force" }>;
export type HorizonFrame = Extract<Frame, { kind: "horizon" }>;
export type Action = string | TreeNode | { person: Person; x: number | null; y: number | null };
export interface OriginalPort {
  view: SnapshotRootId<Frame>;
  act: Signal<[action: Action]>;
}
const port = Behavon.createPort<OriginalPort>({ view: Behavon.SnapshotType(), act: Behavon.SignalType() });

export const Original: Model<Case, undefined, OriginalPort> = kind => {
  const view = Behavon.useExport(port, "view");
  const [, publish] = Behavon.useSnapshot(view);
  const letters = useLetters();
  const states = Behavon.useSelection<Bar>();
  const branches = Behavon.useSelection<TreeNode>();
  const paths = Behavon.useSelection<TreeLink>();
  const people = Behavon.useSelection<Person>();
  const edges = Behavon.useSelection<Edge>();
  const series = Behavon.useSelection<Float64Array>();
  const command = Behavon.useMutable<(action: Action) => void>(() => {});
  const act = Behavon.useCallback((action: Action) => command.get()(action), [command]);
  Behavon.useSignal(port, "act", act);
  Behavon.useExport(port, "act");

  Behavon.useEffect(() => {
    if (kind === "letters") {
      const draw = () => publish(letters(randomLetters()));
      draw();
      let timer = setInterval(draw, 2500);
      command.set(() => (action: Action) => {
        if (action !== "ABC" && action !== "BCD" && action !== "auto") return;
        clearInterval(timer);
        if (action === "auto") {
          draw();
          timer = setInterval(draw, 2500);
        } else publish(letters([...action]));
      });
      return () => clearInterval(timer);
    }
    if (kind === "states") {
      // The Census fixture contains unquoted state codes and integer fields.
      const [header, ...data] = statesCsv.trim().split(/\r?\n/).map(line => line.split(","));
      const ages = header.slice(2);
      const draw = (age: string, automatic = false) => {
        const column = header.indexOf(age);
        const share = (row: string[]) => Number(row[column]) / Number(row[1]);
        data.sort((a, b) => share(b) - share(a));
        // A departing bar may still need another bracket if a transition is interrupted.
        const top = data.slice(0, 10).map(row => ({
          state: row[0], value: share(row),
          valueAt: (bracket: string) => Number(row[header.indexOf(bracket)]) / Number(row[1]),
        }));
        states.document.selectAll().data(top, row => row.state).join(enter => enter.append(() => ({})));
        publish({ kind, rows: states.document.selection, ages, age, automatic });
      };
      draw("18 to 24 Years");
      const timer = setTimeout(() => draw("65 Years and Over", true), 5000);
      command.set(() => (action: Action) => {
        if (typeof action === "string" && ages.includes(action)) {
          clearTimeout(timer);
          draw(action);
        }
      });
      return () => clearTimeout(timer);
    }
    if (kind === "tree") {
      const root: TreeNode = JSON.parse(flare);
      const visible = prepareTree(root);
      const draw = (source: TreeNode) => {
        const { nodes, links, maxDepth } = visible();
        branches.document.selectAll().data(nodes, n => n.uid).join(enter => enter.append(() => ({})));
        paths.document.selectAll().data(links, link => link.target.uid).join(enter => enter.append(() => ({})));
        publish({ kind, nodes: branches.document.selection, links: paths.document.selection, source, root, maxDepth });
      };
      command.set(() => (node: Action) => {
        if (typeof node !== "string" && "uid" in node) {
          // Exiting SVG marks can outlive their membership during a transition.
          if (!node.saved || !branches.document.selectAll(n => n === node).node()) return;
          node.children = node.children ? undefined : node.saved;
          draw(node);
        }
      });
      draw(root);
      return;
    }
    if (kind === "force") {
      const { nodes, links } = prepareNetwork(network);
      people.document.selectAll().data(nodes, n => n.id).join(enter => enter.append(() => ({})));
      edges.document.selectAll().data(links).join(enter => enter.append(() => ({})));
      let heat = 1;
      let tick = 0;
      let pins = 0;
      const draw = () => publish({
        kind, nodes: people.document.selection, links: edges.document.selection, tick, running: heat > 0.001,
      });
      command.set(() => (input: Action) => {
        if (input === "force-step" && heat > 0.001) {
          stepNetwork(nodes, links, heat);
          tick++;
          heat += ((pins ? 0.3 : 0) - heat) * 0.025;
          draw();
        } else if (typeof input !== "string" && "person" in input) {
          if (input.person.fx == null && input.x != null) pins++;
          if (input.person.fx != null && input.x == null) pins--;
          input.person.fx = input.x;
          input.person.fy = input.y;
          if (heat <= 0.001 && pins) {
            heat = 0.3;
            draw();
          }
        }
      });
      draw();
      return;
    }
    const walk = (v: number) => Math.max(0, Math.min(1, v + (Math.random() - 0.5) * 0.05));
    const rows = Array.from({ length: 20 }, () => {
      let v = 0;
      return Float64Array.from({ length: 964 }, () => (v = walk(v)));
    });
    const tail = rows.map(row => row.subarray(963));
    const period = 250;
    let tick = 0;
    const draw = (time: number) => {
      series.document.selectAll().data(tick ? tail : rows).join(enter => enter.append(() => ({})));
      publish({ kind, rows: series.document.selection, history: rows, time, tick: tick++, period });
    };
    draw(Date.now());
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const time = Math.ceil((Date.now() + 1) / period) * period;
      timer = setTimeout(() => {
        for (const row of rows) {
          row.copyWithin(0, 1);
          row[963] = walk(row[963]!);
        }
        draw(time);
        schedule();
      }, time - Date.now());
    };
    schedule();
    return () => clearTimeout(timer);
  }, [kind, letters, states, branches, paths, people, edges, series, command, publish]);
  return undefined;
};
