import { dimensionTool, type DimensionTool } from "./dimension.js";

/** A node is the object supplied by the application, with its bound datum. */
export type SelectionNode<T, C = T, N extends object = object> = N & { __data__: T };

export interface SelectionView<T, C = T, N extends object = object> {
  readonly selection: Iterable<SelectionNode<T, C, N>> & { readonly length: number };
}

type List<T> = Iterable<T> | ArrayLike<T>;
type Group<T, C, N extends object> = readonly (SelectionNode<T, C, N> | undefined)[];
type Visit<T, C, N extends object, R> = (this: SelectionNode<T, C, N>,
  datum: T, index: number, group: Group<T, C, N>) => R;
type Parent<P> = SelectionNode<P> | object;
type Rows<T, P> = List<T> | ((this: Parent<P>, parent: P, index: number, parents: readonly Parent<P>[]) => List<T>);
type Key<T, C, P, N extends object> = (this: SelectionNode<T, C, N> | Parent<P>, datum: T,
  index: number, group: Group<T, C, N> | ArrayLike<T>) => unknown;
type Child<C> = (node: SelectionNode<C>, index: number, children: readonly SelectionNode<C>[]) => boolean;
type Tree<T, C, N extends object> = SelectionView<T, C, N> & {
  readonly size: number;
  values(): IterableIterator<SelectionNode<T, C, N> | SelectionNode<C>>;
  parent(node: object): SelectionNode<T, C, N> | SelectionNode<C> | undefined;
  children(): readonly SelectionNode<T, C, N>[];
  children(node: object): readonly SelectionNode<C>[];
  selectAll(test?: Visit<T, C, N, boolean>): Selection<T, C, undefined, N>;
};

export interface SelectionTool<T, C = T, N extends object = object> extends DimensionTool<T> {
  readonly document: Tree<T, C, N>;
  createDocument<U, V = U, O extends object = object>(): Tree<U, V, O>;
  select<U>(values: List<U>): Selection<U>;
}

type Bound<T, C, P, N extends object> = Selection<T, C, P, N>;
type Step<T, C, P, N extends object, R> = (rows: Bound<T, C, P, N>) => R;
type Create<T, O extends object> = Visit<T, T, object, O>;

export interface Selection<T, C = T, P = undefined, N extends object = object>
  extends Iterable<SelectionNode<T, C, N>> {
  select<O extends object>(select: Visit<T, C, N, O | null | undefined>): Selection<T, C, P, O>;
  selectAll(): Selection<C, C, T>;
  selectAll<D = C, O extends object = object>(select: Visit<T, C, N, List<O> | null | undefined>): Selection<D, D, T, O>;
  selectChild(test?: Child<C>): Selection<T, C, P>;
  selectChildren(test?: Child<C>): Selection<C, C, T>;
  filter(test: Visit<T, C, N, boolean>): Selection<T, C, P, N>;
  data(): T[];
  data(rows: Rows<T, P>, key?: Key<T, C, P, N>): Selection<T, C, P, N>;
  datum(): T | undefined;
  datum<D>(value: Visit<T, C, N, D> | D): Selection<D, C, P, N>;
  property<K extends keyof N>(name: K): N[K] | undefined;
  property(name: string): unknown;
  property<V>(name: string, value: Visit<T, C, N, V> | V): this;
  enter(): Selection<T, C, P, N>;
  exit(): Selection<T, C, P, N>;
  append<O extends object>(create: Create<T, O>): Selection<T, C, P, O>;
  insert<O extends object>(create: Create<T, O>, before?: Visit<T, C, N, object | null | undefined>): Selection<T, C, P, O>;
  join<O extends object>(enter: Step<T, C, P, N, Selection<T, C, P, O>>,
    update?: Step<T, C, P, N, Selection<T, C, P, N>>, exit?: Step<T, C, P, N, void>): Selection<T, C, P, N | O>;
  join(enter: Step<T, C, P, N, void>, update?: Step<T, C, P, N, Selection<T, C, P, N>>,
    exit?: Step<T, C, P, N, void>): Selection<T, C, P, N>;
  join(enter: Step<T, C, P, N, void>, update: Step<T, C, P, N, void>,
    exit?: Step<T, C, P, N, void>): Selection<T, C, P, N> | void;
  merge(other: Selection<T, C, P, N>): Selection<T, C, P, N>;
  selection(): this;
  sort(compare?: (a: T, b: T) => number): Selection<T, C, P, N>;
  order(): this;
  raise(): this;
  lower(): this;
  remove(): this;
  clone(deep?: boolean): Selection<T, C, P, N>;
  node(): SelectionNode<T, C, N> | null;
  nodes(): SelectionNode<T, C, N>[];
  size(): number;
  empty(): boolean;
  call<A extends unknown[]>(fn: (selection: this, ...args: A) => void, ...args: A): this;
  each(visit: Visit<T, C, N, void>): this;
}

// Structural links are local to the document. No wrapper is exposed to callbacks.
type Target = object & { __data__?: unknown };
type Slots = (Target | undefined)[];
type Action<R> = (this: Target, datum: unknown, index: number, group: Slots) => R;
interface Link {
  node: Target;
  parent?: Link;
  prev?: Link;
  next?: Link;
  first?: Link;
  last?: Link;
  length: number;
  view?: readonly Target[];
  cursor?: { index: number; link: Link };
  // Sibling numbering written by one order() pass: `ranked` names the pass, `placed` marks a node it moved.
  ranked?: object;
  rank?: number;
  placed?: boolean;
}

class Candidate {
  constructor(readonly parent: Link, public __data__: unknown, public next?: Target) {}
}

function unlink(link: Link) {
  const { parent, prev, next } = link;
  if (!parent) return;
  if (prev) prev.next = next;
  else parent.first = next;
  if (next) next.prev = prev;
  else parent.last = prev;
  parent.length--;
  parent.cursor = undefined;
  link.parent = link.next = link.prev = undefined;
}

function place(parent: Link, node: Link, before?: Link) {
  if (before && before.parent !== parent) throw new Error("Reference is not a child");
  if (before === node) return;
  if (node.first || node === parent) {
    for (let p: Link | undefined = parent; p; p = p.parent) {
      if (p === node) throw new Error("Cannot insert an ancestor");
    }
  }
  unlink(node);
  const prev = before ? before.prev : parent.last;
  if (prev) prev.next = node;
  else parent.first = node;
  if (before) before.prev = node;
  else parent.last = node;
  node.prev = prev;
  node.next = before;
  node.parent = parent;
  parent.length++;
  parent.cursor = undefined;
}

function* children(parent: Link) {
  for (let n = parent.first; n; n = n.next) yield n.node;
}

// A live read-only array view, backed only by the sibling links. Array methods
// access consecutive indices, so keep one cursor and drop it on any relink.
function childView(parent: Link) {
  if (parent.view) return parent.view;
  function indexOf(key: PropertyKey) {
    if (typeof key !== "string") return -1;
    const i = Number(key);
    return Number.isInteger(i) && i >= 0 && i < parent.length && String(i) === key ? i : -1;
  }
  function at(i: number) {
    let cursor = parent.cursor;
    // Walk from whichever is nearest: the cursor, the first child, or the last child.
    const back = parent.length - 1 - i;
    const near = cursor ? Math.abs(i - cursor.index) : Infinity;
    if (i < near || back < near) {
      cursor = parent.cursor = i <= back
        ? { index: 0, link: parent.first! }
        : { index: parent.length - 1, link: parent.last! };
    }
    while (cursor!.index < i) {
      cursor!.link = cursor!.link.next!;
      cursor!.index++;
    }
    while (cursor!.index > i) {
      cursor!.link = cursor!.link.prev!;
      cursor!.index--;
    }
    return cursor!.link.node;
  }
  parent.view = new Proxy<Target[]>([], {
    get(target, key, receiver) {
      if (key === "length") return parent.length;
      if (key === Symbol.iterator) return () => children(parent);
      const i = indexOf(key);
      return i < 0 ? Reflect.get(target, key, receiver) : at(i);
    },
    has: (target, key) => indexOf(key) >= 0 || Reflect.has(target, key),
    ownKeys: () => [...Array.from({ length: parent.length }, (_, i) => String(i)), "length"],
    getOwnPropertyDescriptor(target, key) {
      if (key === "length") return { ...Reflect.getOwnPropertyDescriptor(target, key), value: parent.length };
      const i = indexOf(key);
      return i < 0 ? undefined : { value: at(i), configurable: true, enumerable: true };
    },
    set: () => false, defineProperty: () => false, deleteProperty: () => false,
    preventExtensions: () => false, setPrototypeOf: () => false,
  });
  return parent.view;
}

function* descendants(root: Link) {
  let n = root.first;
  while (n) {
    yield n.node;
    if (n.first) n = n.first;
    else {
      while (n && n !== root && !n.next) n = n.parent;
      n = n?.next;
    }
  }
}

function list<T>(input: List<T>): ArrayLike<T> {
  if (typeof input === "object" && input && "length" in input) return input;
  return Array.from(input);
}

interface Scope {
  link(node: Target): Link;
  run<R>(fn: () => R): R;
}

function bind(parent: Link, group: Slots, input: ArrayLike<unknown>,
  key?: (this: Target, d: unknown, i: number, values: ArrayLike<unknown>) => unknown) {
  const update: Slots = new Array(input.length);
  const enter: Candidate[] = new Array(input.length);
  const exit: Slots = new Array(group.length);
  const byKey = new Map<string, number>();
  if (key) group.forEach((n, i) => {
    if (!n) return;
    const id = key.call(n, n.__data__, i, group) + "";
    if (byKey.has(id)) exit[i] = n;
    else byKey.set(id, i);
  });
  let pending = 0;
  for (let i = 0; i < update.length; i++) {
    const datum = input[i];
    const id = key && key.call(parent.node, datum, i, input) + "";
    const index = id === undefined ? i : byKey.get(id);
    const n = index === undefined ? undefined : group[index];
    if (!n) {
      enter[i] = new Candidate(parent, datum);
      continue;
    }
    if (id !== undefined) byKey.delete(id);
    update[i] = n;
    n.__data__ = datum;
    while (pending < i) enter[pending++].next = n;
    pending = i + 1;
  }
  if (key) {
    for (const index of byKey.values()) exit[index] = group[index];
  } else {
    for (let i = update.length; i < group.length; i++) if (group[i]) exit[i] = group[i];
  }
  return { update, enter, exit };
}

class Nodes {
  constructor(private readonly scope: Scope, private readonly groups: Slots[],
    private readonly parents: Target[], private readonly incoming?: Slots[], private readonly outgoing?: Slots[]) {}

  *[Symbol.iterator]() {
    for (const group of this.groups) for (const n of group) if (n) yield n;
  }
  node() { for (const n of this) return n; return null; }
  nodes() { return Array.from(this); }
  size() {
    let count = 0;
    for (const group of this.groups) for (const n of group) if (n) count++;
    return count;
  }
  empty() { return !this.node(); }
  selection() { return this; }
  call(fn: (s: Nodes, ...args: unknown[]) => void, ...args: unknown[]) {
    this.scope.run(() => fn(this, ...args));
    return this;
  }
  each(fn: Action<void>) {
    this.scope.run(() => {
      for (const group of this.groups) group.forEach((n, i) => {
        if (n) fn.call(n, n.__data__, i, group);
      });
    });
    return this;
  }
  property(name: string, value?: unknown) {
    if (arguments.length === 1) return this.node()![name as keyof Target];
    return this.each(function (d, i, g) {
      const v = typeof value === "function" ? value.call(this, d, i, g) : value;
      const target = this as Record<string, unknown>;
      if (v == null) delete target[name];
      else target[name] = v;
    });
  }
  datum(value?: unknown) {
    return arguments.length ? this.property("__data__", value) : this.property("__data__");
  }
  filter(test: Action<boolean>) {
    return this.scope.run(() => new Nodes(this.scope, this.groups.map(group =>
      group.filter((n, i) => n && test.call(n, n.__data__, i, group))), this.parents));
  }
  select(fn: Action<Target | null | undefined>) {
    return this.scope.run(() => new Nodes(this.scope, this.groups.map(group => {
      const selected: Slots = new Array(group.length);
      group.forEach((n, i) => {
        if (!n) return;
        const child = fn.call(n, n.__data__, i, group);
        if (!child) return;
        if ("__data__" in n) child.__data__ = n.__data__;
        selected[i] = child;
      });
      return selected;
    }), this.parents));
  }
  selectAll(fn?: Action<List<Target> | null | undefined>) {
    const { scope } = this;
    const groups: Slots[] = [], parents: Target[] = [];
    this.each(function (d, i, group) {
      const selected = fn ? fn.call(this, d, i, group) : children(scope.link(this));
      groups.push(selected == null ? [] : Array.isArray(selected) && selected !== scope.link(this).view
        ? selected : Array.from(selected));
      parents.push(this);
    });
    return new Nodes(scope, groups, parents);
  }
  selectChild(test?: (n: Target, i: number, group: Target[]) => boolean) {
    const { scope } = this;
    return this.select(function () {
      const parent = scope.link(this);
      return test ? Array.from(children(parent)).find(test) : parent.first?.node;
    });
  }
  selectChildren(test?: (n: Target, i: number, group: Target[]) => boolean) {
    const { scope } = this;
    return test ? this.selectAll(function () {
      return Array.from(children(scope.link(this))).filter(test);
    }) : this.selectAll();
  }
  data(rows?: List<unknown> | Action<List<unknown>>, key?: Parameters<typeof bind>[3]) {
    if (!arguments.length) return Array.from(this, n => n.__data__);
    return this.scope.run(() => {
      const enter: Slots[] = [], exit: Slots[] = [];
      const update = this.groups.map((group, i) => {
        const p = this.parents[i];
        const values = typeof rows === "function" ? rows.call(p, p.__data__, i, this.parents) : rows!;
        const bound = bind(this.scope.link(p), group, list(values), key);
        enter.push(bound.enter);
        exit.push(bound.exit);
        return bound.update;
      });
      return new Nodes(this.scope, update, this.parents, enter, exit);
    });
  }
  private phase(groups?: Slots[]) {
    return new Nodes(this.scope, groups ?? this.groups.map(g => new Array(g.length)), this.parents);
  }
  enter() { return this.phase(this.incoming); }
  exit() { return this.phase(this.outgoing); }
  merge(other: Nodes) {
    if (this.scope !== other.scope) throw new Error("Cannot merge selections from different documents");
    return new Nodes(this.scope, this.groups.map((g, j) => {
      const right = other.groups[j];
      if (!right) return g;
      const merged: Slots = new Array(g.length);
      for (let i = 0; i < g.length; i++) {
        const n = g[i] ?? right[i];
        if (n) merged[i] = n;
      }
      return merged;
    }), this.parents);
  }
  join(enter: (e: Nodes) => Nodes | void, update?: (u: Nodes) => Nodes | void, exit?: (x: Nodes) => void) {
    return this.scope.run(() => {
      const added = enter(this.enter());
      const kept = update ? update(this) : this;
      if (exit) exit(this.exit());
      else this.exit().remove();
      return added && kept ? added.merge(kept).order() : kept;
    });
  }
  private create(make: Action<Target>, insert: boolean, before?: Action<Target | null | undefined>) {
    const { scope } = this;
    return this.select(function (d, i, group) {
      const parent = this instanceof Candidate ? this.parent : scope.link(this);
      const node = make.call(this, d, i, group);
      const ref = insert ? before?.call(this, d, i, group) : this instanceof Candidate ? this.next : undefined;
      place(parent, scope.link(node), ref ? scope.link(ref) : undefined);
      return node;
    });
  }
  append(make: Action<Target>) { return this.create(make, false); }
  insert(make: Action<Target>, before?: Action<Target | null | undefined>) {
    return this.create(make, true, before);
  }
  remove() {
    const { scope } = this;
    return this.each(function () { unlink(scope.link(this)); });
  }
  raise() {
    const { scope } = this;
    return this.each(function () {
      const n = scope.link(this);
      if (n.parent && n.next) place(n.parent, n);
    });
  }
  lower() {
    const { scope } = this;
    return this.each(function () {
      const n = scope.link(this);
      if (n.parent && n.prev) place(n.parent, n, n.parent.first);
    });
  }
  clone(deep = false) {
    const { scope } = this;
    return this.select(function () {
      const n = scope.link(this);
      const copy = (this as { cloneNode(deep: boolean): Target }).cloneNode(deep);
      if (n.parent) place(n.parent, scope.link(copy), n.next);
      return copy;
    });
  }
  order() {
    this.scope.run(() => {
      for (const group of this.groups) {
        let next: Link | undefined;
        // The walk steps are counted. A random target order walks about ten steps a node. Once the
        // steps exceed 32 times the length of the parent being ordered, that parent's children are
        // numbered once (`pass` names the numbering, `numbered` the parent) and later nodes are
        // compared by number, so the walks stay linear in total. A node this loop has placed takes the
        // number of the sibling it was placed before: it sits just before that position among the
        // nodes that have not been placed.
        let walked = 0, pass: object | undefined, numbered: Link | undefined;
        for (let i = group.length - 1; i >= 0; i--) {
          const node = group[i];
          if (!node) continue;
          const current = this.scope.link(node);
          if (next?.parent && current !== next && current.next !== next) {
            if (pass !== undefined && next.parent !== numbered) pass = undefined;
            if (pass !== undefined && current.parent === numbered && current.ranked === pass &&
              !current.placed && next.ranked === pass) {
              if (current.rank! >= next.rank!) {
                place(next.parent, current, next);
                current.rank = next.rank;
                current.placed = true;
              }
            } else {
              // Stop on either neighbour. In particular a reversed list always
              // moves before the first sibling without walking the remaining tail.
              let left = next.prev, right = next.next;
              while (left && right && left !== current && right !== current && current.parent === next.parent) {
                left = left.prev;
                right = right.next;
                walked++;
              }
              if (current.parent !== next.parent || right === current || !left) {
                place(next.parent, current, next);
                if (pass !== undefined) {
                  current.ranked = next.ranked === pass ? pass : undefined;
                  current.rank = next.rank;
                  current.placed = true;
                }
              }
              if (walked > next.parent.length * 32 + 64) {
                walked = 0;
                pass = {};
                numbered = next.parent;
                let index = 0;
                for (let child = numbered.first; child; child = child.next) {
                  child.ranked = pass;
                  child.rank = index++;
                  child.placed = false;
                }
              }
            }
          }
          next = current;
        }
      }
    });
    return this;
  }
  sort(compare?: (a: unknown, b: unknown) => number) {
    return this.scope.run(() => {
      const groups = this.groups.map(group => group.slice().sort((a, b) => {
        const x = a!.__data__, y = b!.__data__;
        if (compare) return compare(x, y);
        if (x == null || y == null) return NaN;
        return x < y ? -1 : x > y ? 1 : x >= y ? 0 : NaN;
      }));
      return new Nodes(this.scope, groups, this.parents).order();
    });
  }
}

const publications = new WeakMap<object, (publisher: number) => unknown>();

export function selectionPublication(value: unknown, publisher: number): unknown {
  return value !== null && typeof value === "object" ? publications.get(value)?.(publisher) ?? value : value;
}

export function selectionTool<T, C, N extends object>(owner: number, live: () => void,
  invoke: <R>(fn: () => R) => R): SelectionTool<T, C, N> {
  function createDocument<U, V = U, O extends object = object>(): Tree<U, V, O> {
    live();
    const links = new WeakMap<Target, Link>();
    const scope: Scope = {
      run(fn) { live(); return invoke(fn); },
      link(node) {
        let link = links.get(node);
        if (!link) {
          link = { node, length: 0 };
          links.set(node, link);
        }
        return link;
      },
    };
    const selection = Object.freeze({
      get length() { return root.length; },
      [Symbol.iterator]() { return children(root); },
    });
    // Public type parameters describe application nodes. The runtime traverses
    // heterogeneous groups in one document, without converting those objects.
    const doc = Object.freeze({
      selection,
      get size() {
        let count = 0;
        for (const node of descendants(root)) if (node) count++;
        return count;
      },
      values() { return descendants(root); },
      children(node?: Target) {
        const parent = node ? links.get(node) : root;
        return parent ? childView(parent) : [];
      },
      parent(node: Target) {
        const p = links.get(node)?.parent;
        return p === root ? undefined : p?.node;
      },
      selectAll(test?: Action<boolean>) {
        live();
        const rows = new Nodes(scope, [Array.from(children(root))], [root.node]);
        return test ? rows.filter(test) : rows;
      },
    });
    const root: Link = scope.link(doc as Target);
    function publishDocument(publisher: number) {
      if (owner !== publisher) throw new Error("Selection document belongs to another Model");
      live();
      const published = Object.freeze(Object.create(Object.getPrototypeOf(doc), Object.getOwnPropertyDescriptors(doc)));
      links.set(published, root);
      publications.set(published, publishDocument);
      return published;
    }
    publications.set(doc, publishDocument);
    return doc as unknown as Tree<U, V, O>;
  }
  return Object.freeze({
    ...dimensionTool<T>(live, invoke),
    document: createDocument<T, C, N>(),
    createDocument,
    select<U>(values: List<U>) {
      const detached = createDocument<U>();
      return detached.selectAll().data(values).join(e => e.append(() => ({})));
    },
  });
}
