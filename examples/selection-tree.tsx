import { useLayoutEffect, useRef, useState } from "react";
import type { SelectionView } from "behavon";
import type { TreeNode, TreeLink } from "./selection-layout";
import { treePositions, type Point } from "./tree-positions";

interface Frame {
  nodes: SelectionView<TreeNode>["selection"];
  links: SelectionView<TreeLink>["selection"];
  source: TreeNode;
  root: TreeNode;
  maxDepth: number;
}

interface Mark extends Point { node: TreeNode; opacity: number; parent?: TreeNode }
interface Scene { marks: Map<number, Mark>; top: number; height: number }

function interpolate(a: number, b: number, t: number) {
  return t === 1 ? b : a + (b - a) * t;
}

function path(a: Point, b: Point) {
  const m = (a.y + b.y) / 2;
  return `M${a.y},${a.x}C${m},${a.x},${m},${b.x},${b.y},${b.x}`;
}

export function TreeView({frame, toggle}: {frame: Frame; toggle: (n: TreeNode) => void}) {
  const scene = useRef<Scene>({ marks: new Map(), top: -10, height: 10 });
  const slow = useRef(false);
  const [, redraw] = useState(0);
  useLayoutEffect(() => {
    const state = scene.current;
    const { marks, top, height } = state;
    const layout = treePositions(frame.root, frame.maxDepth);
    const destination = layout.points.get(frame.source.uid) ?? layout.points.get(frame.root.uid)!;
    const start = marks.get(frame.source.uid) ?? { x: layout.step / 2, y: 0 };
    for (const {__data__: node} of frame.nodes) {
      if (!marks.has(node.uid)) marks.set(node.uid, {node, x: start.x, y: start.y, opacity: 0});
    }
    for (const {__data__: link} of frame.links) marks.get(link.target.uid)!.parent = link.source;
    const duration = slow.current ? 2500 : 250;
    slow.current = false;
    const began = performance.now();
    let handle = 0, previous = 0;
    function animate(now: number) {
      const elapsed = Math.min(1, Math.max(0, (now - began) / duration));
      const eased = elapsed < 0.5 ? 4 * elapsed ** 3 : 1 - 4 * (1 - elapsed) ** 3;
      // Advance from the currently displayed position so rapid toggles stay continuous.
      const t = eased === 1 ? 1 : (eased - previous) / (1 - previous);
      previous = eased;
      for (const [id, mark] of marks) {
        const point = layout.points.get(id);
        if (!point && elapsed === 1) { marks.delete(id); continue; }
        mark.x = interpolate(mark.x, (point ?? destination).x, t);
        mark.y = interpolate(mark.y, (point ?? destination).y, t);
        mark.opacity = interpolate(mark.opacity, point ? 1 : 0, t);
      }
      state.top = interpolate(top, layout.top, eased);
      state.height = interpolate(height, layout.height, eased);
      redraw(i => i + 1);
      if (elapsed < 1) handle = requestAnimationFrame(animate);
    }
    animate(began);
    return () => cancelAnimationFrame(handle);
  }, [frame]);

  const { marks, top, height } = scene.current;
  const links = [], nodes = [];
  for (const mark of marks.values()) {
    const { node, x, y, opacity, parent } = mark;
    if (parent) links.push(<path key={node.uid} d={path(marks.get(parent.uid)!, mark)} />);
    nodes.push(<g key={node.uid} data-uid={node.uid} transform={`translate(${y},${x})`}
        fillOpacity={opacity} strokeOpacity={opacity}
        onClick={event => {
          if (!node.saved) return;
          slow.current = event.altKey;
          toggle(node);
        }}>
      <circle r={2.5} fill={node.saved ? "#555" : "#999"} strokeWidth={10} />
      <text x={node.saved ? -6 : 6} textAnchor={node.saved ? "end" : "start"} dy="0.31em"
        strokeLinejoin="round" strokeWidth={3} stroke="white" paintOrder="stroke">{node.name}</text>
    </g>);
  }
  return <div data-original="tree" style={{ maxHeight: 600, overflow: "auto" }}>
    <svg width={928} height={height} viewBox={`-40 ${top} 928 ${height}`}
      style={{maxWidth:"100%",height:"auto",font:"10px sans-serif",userSelect:"none"}}>
      <g fill="none" stroke="#555" strokeOpacity={0.4} strokeWidth={1.5}>{links}</g>
      <g cursor="pointer" pointerEvents="all">{nodes}</g>
    </svg>
  </div>;
}
