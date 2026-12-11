import type { TreeNode } from "./selection-layout";

export interface Point { x: number; y: number }

// Buchheim's tidy tree layout. Contour threads bridge gaps between uneven
// subtrees; shifts are distributed over the siblings separating two contours.
class Branch {
  offset = 0;
  center = 0;
  change = 0;
  shift = 0;
  ancestor: Branch = this;
  thread?: Branch;
  children: Branch[];
  readonly data: TreeNode;
  readonly index: number;
  readonly parent?: Branch;
  constructor(data: TreeNode, index: number, parent?: Branch) {
    this.data = data;
    this.index = index;
    this.parent = parent;
    this.children = (data.children ?? []).map((n, i) => new Branch(n, i, this));
  }
  left(): Branch | undefined { return this.children[0] ?? this.thread; }
  right(): Branch | undefined { return this.children.at(-1) ?? this.thread; }
}

function separate(previous: Branch, current: Branch, anchor: Branch) {
  let left = previous, right = current;
  let outerLeft = current.parent!.children[0], outerRight = current;
  let l = left.offset, r = right.offset;
  let lo = outerLeft.offset, ro = outerRight.offset;
  while (left.right() && right.left()) {
    left = left.right()!;
    right = right.left()!;
    outerLeft = outerLeft.left()!;
    outerRight = outerRight.right()!;
    outerRight.ancestor = current;
    const gap = left.parent === right.parent ? 1 : 2;
    const move = left.center + l - right.center - r + gap;
    if (move > 0) {
      const from = left.ancestor.parent === current.parent ? left.ancestor : anchor;
      const share = move / (current.index - from.index);
      current.change -= share;
      current.shift += move;
      from.change += share;
      current.center += move;
      current.offset += move;
      r += move;
      ro += move;
    }
    l += left.offset;
    r += right.offset;
    lo += outerLeft.offset;
    ro += outerRight.offset;
  }
  if (left.right() && !outerRight.right()) {
    outerRight.thread = left.right();
    outerRight.offset += l - ro;
  }
  if (right.left() && !outerLeft.left()) {
    outerLeft.thread = right.left();
    outerLeft.offset += r - lo;
    return current;
  }
  return anchor;
}

function arrange(branch: Branch, previous?: Branch) {
  const siblings = branch.children;
  let anchor = siblings[0];
  siblings.forEach((child, i) => {
    arrange(child, siblings[i - 1]);
    if (i) anchor = separate(siblings[i - 1], child, anchor);
  });
  let shift = 0, change = 0;
  for (let i = siblings.length - 1; i >= 0; --i) {
    const child = siblings[i];
    child.center += shift;
    child.offset += shift;
    change += child.change;
    shift += child.shift + change;
  }
  const middle = siblings.length ? (siblings[0].center + siblings.at(-1)!.center) / 2 : 0;
  branch.center = previous ? previous.center + 1 : middle;
  if (siblings.length) branch.offset = branch.center - middle;
}

export function treePositions(root: TreeNode, maxDepth: number) {
  const tree = new Branch(root, 0);
  arrange(tree);
  const points = new Map<number, Point>();
  const step = 878 / (1 + maxDepth);
  let min = 0, max = 0;
  function place(b: Branch, offset: number) {
    const x = 10 * (b.center + offset);
    min = Math.min(min, x);
    max = Math.max(max, x);
    points.set(b.data.uid, { x, y: b.data.depth * step });
    for (const child of b.children) place(child, offset + b.offset);
  }
  place(tree, -tree.center);
  return { points, top: min - 10, height: max - min + 20, step };
}
