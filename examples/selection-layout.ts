export interface TreeNode {
  name: string;
  uid: number;
  children?: TreeNode[];
  saved?: TreeNode[];
  depth: number;
}
export interface TreeLink { source: TreeNode; target: TreeNode }

export function prepareTree(root: TreeNode) {
  // Assign stable breadth-first keys before folding any branch.
  const queue = [root];
  root.depth = 0;
  for (const [uid, node] of queue.entries()) {
    node.uid = uid;
    if (!node.children) continue;
    for (const child of node.children) {
      child.depth = node.depth + 1;
      queue.push(child);
    }
    node.saved = node.children;
    if (uid && node.name.length !== 7) node.children = undefined;
  }
  const maxDepth = queue[queue.length - 1].depth;
  return () => {
    const nodes = [root];
    const links: TreeLink[] = [];
    for (const source of nodes) {
      for (const target of source.children ?? []) {
        nodes.push(target);
        links.push({ source, target });
      }
    }
    return { nodes: nodes.reverse(), links, maxDepth };
  };
}

export interface Person {
  id: string; group: number;
  x: number; y: number; vx: number; vy: number;
  fx?: number | null; fy?: number | null;
}
export interface Edge { source: Person; target: Person; value: number }

export function prepareNetwork(raw: string) {
  const { nodes, links }: { nodes: Person[]; links: (Edge | { source: string; target: string; value: number })[] } = JSON.parse(raw);
  const byId = new Map<string, Person>();
  for (const [i, node] of nodes.entries()) {
    const radius = 20 * Math.sqrt(i + 1);
    node.x = radius * Math.cos(i * 2.4);
    node.y = radius * Math.sin(i * 2.4);
    node.vx = node.vy = 0;
    byId.set(node.id, node);
  }
  for (const edge of links) {
    if (typeof edge.source === "string") edge.source = byId.get(edge.source)!;
    if (typeof edge.target === "string") edge.target = byId.get(edge.target)!;
  }
  return { nodes, links: links as Edge[] };
}

// Direct pair forces for the fixed 77-character example.
export function stepNetwork(nodes: Person[], links: Edge[], heat: number) {
  for (const [i, a] of nodes.entries()) {
    for (let j = 0; j < i; j++) {
      const b = nodes[j];
      const dx = a.x - b.x, dy = a.y - b.y;
      const push = 24 * heat / Math.max(16, dx * dx + dy * dy);
      a.vx += dx * push;
      a.vy += dy * push;
      b.vx -= dx * push;
      b.vy -= dy * push;
    }
  }
  for (const { source: a, target: b } of links) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const pull = 0.032 * heat * (1 - 32 / Math.max(1, Math.hypot(dx, dy)));
    a.vx += dx * pull;
    a.vy += dy * pull;
    b.vx -= dx * pull;
    b.vy -= dy * pull;
  }
  for (const node of nodes) {
    node.vx = node.fx == null ? (node.vx - node.x * 0.012 * heat) * 0.64 : 0;
    node.vy = node.fy == null ? (node.vy - node.y * 0.016 * heat) * 0.64 : 0;
    node.x = node.fx ?? Math.max(-450, Math.min(450, node.x + node.vx));
    node.y = node.fy ?? Math.max(-290, Math.min(290, node.y + node.vy));
  }
}
