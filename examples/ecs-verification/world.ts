// Verification workload: the model calculation of a grand-strategy game, reduced to its shape.
// Several kinds of entity, relation lookups, moves across stores, Systems with different periods,
// continuous creation and destruction. This file holds the data layout and the Systems. It does not
// import Behavon: the baseline (r0.ts) runs it as is, and the Behavon world (r1.ts) runs the same
// Systems on a working copy and then writes the changed indices into its array states.

export interface Params {
  /** All provinces, sea included. */
  readonly provinces: number;
  readonly sea: number;
  readonly states: number;
  readonly countries: number;
  readonly equipment: number;
  readonly battalions: number;
  readonly support: number;
  /** Division quota summed over all countries. Also the capacity of the division pool. */
  readonly divisions: number;
  /** Share of division slots that move and fight, in twentieths: 1 = 5%, 10 = 50%, 20 = 100%. */
  readonly activeTwentieths: number;
  readonly seed: number;
}

export const baseParams: Params = {
  provinces: 13_381,
  sea: 3_133,
  states: 1_081,
  countries: 364,
  equipment: 100,
  battalions: 25,
  support: 5,
  divisions: 10_000,
  activeTwentieths: 20,
  seed: 1936,
};

export type Column = Int32Array | Float64Array;

// Dynamic stores. Each is one typed column; the index is the store id used by save files,
// the change tracker and the Behavon world.
export const D_ALIVE = 0;
export const D_GEN = 1;
export const D_PROV = 2;
export const D_COUNTRY = 3;
export const D_ORG = 4;
export const D_STR = 5;
/** Ticks until the division arrives at D_NEXT. Zero when it has no move order. */
export const D_ETA = 6;
export const D_NEXT = 7;
/** Links of the garrison list of the province the division stands in (reverse index). */
export const D_GPREV = 8;
export const D_GNEXT = 9;
/** Position in MOV_DENSE, or -1 (sparse side of the "has a move order" set). */
export const D_MPOS = 10;
/** Position in ACT_DENSE, or -1 (sparse side of the "active" set). */
export const D_APOS = 11;
/** Equipment held by each division, one cell per template slot: [division * slots + slot]. */
export const HELD = 12;
export const MOV_DENSE = 13;
export const ACT_DENSE = 14;
/** Stack of free division slots (pool). */
export const FREE = 15;
export const P_OWNER = 16;
/** Head of the garrison list of each province. */
export const P_GHEAD = 17;
/** Links of the province set of the owning country. */
export const P_OPREV = 18;
export const P_ONEXT = 19;
export const C_ALIVE = 20;
export const C_DEADSINCE = 21;
export const C_PROVCOUNT = 22;
export const C_DIVCOUNT = 23;
export const C_PHEAD = 24;
/** Country that owns each dense stock row, or -1. */
export const ROW_COUNTRY = 25;
/** Equipment stock, dense rows: [row * equipment + type]. The row comes from World.stockRow. */
export const STOCK = 26;
/** Cumulative production by country slot: [country * equipment + type]. */
export const PRODUCED = 27;
/** Cumulative combat loss and write-off by country slot. */
export const LOST = 28;
export const META = 29;
/** System registry: [id, period] pairs in execution order. */
export const SYS = 30;
export const STORE_COUNT = 31;

export const storeNames: readonly string[] = [
  "d.alive", "d.gen", "d.prov", "d.country", "d.org", "d.str", "d.eta", "d.next", "d.gprev", "d.gnext",
  "d.mpos", "d.apos", "held", "mov.dense", "act.dense", "free", "p.owner", "p.ghead", "p.oprev", "p.onext",
  "c.alive", "c.deadSince", "c.provCount", "c.divCount", "c.phead", "row.country", "stock", "produced",
  "lost", "meta", "sys",
];

export const M_TICK = 0;
export const M_RNG = 1;
export const M_LIVE = 2;
export const M_FREE = 3;
export const M_MOV = 4;
export const M_ACT = 5;
export const M_ROWS = 6;
export const M_SPAWNED = 7;
export const M_DESTROYED = 8;
export const M_FLIPS = 9;
export const M_CDEATHS = 10;
export const M_CREVIVALS = 11;
export const META_SIZE = 12;

export const SYS_MOVE = 1;
export const SYS_COMBAT = 2;
export const SYS_OCCUPY = 3;
export const SYS_ORDERS = 4;
export const SYS_PRODUCE = 5;
export const SYS_REINFORCE = 6;
export const SYS_FORM = 7;
export const DAY = 24;

export const ORG_MAX = 100;
export const STR_MAX = 1000;
/** Full equipment of one template slot. */
export const SLOT_FULL = 100;
/** Combat width: at most this many hostile divisions count for damage. All of them are still scanned. */
export const WIDTH = 4;
export const REVIVE_DAYS = 30;

export interface StaticMap {
  readonly nbrOff: Int32Array;
  readonly nbrList: Int32Array;
  /** First land province of each state, or -1 for a state that is all sea. */
  readonly capital: Int32Array;
  readonly stateFactories: Int32Array;
  /** Home province range of each country: [homeLo[c], homeHi[c]). */
  readonly homeLo: Int32Array;
  readonly homeHi: Int32Array;
  /** Bit matrix of war relations: bit (a * countries + b). */
  readonly war: Uint32Array;
  /** Equipment type needed by each template slot: [country * slots + slot]. */
  readonly slotType: Int32Array;
}

/** Records which indices of which store were written since the last reset. */
export class Tracker {
  readonly stamps: Int32Array[];
  readonly lists: Int32Array[];
  readonly counts: Int32Array;
  epoch = 1;
  /** True when stockRow changed. */
  rowMap = false;

  constructor(lengths: readonly number[]) {
    this.stamps = lengths.map((length) => new Int32Array(length));
    this.lists = lengths.map((length) => new Int32Array(length));
    this.counts = new Int32Array(lengths.length);
  }

  mark(store: number, index: number): void {
    const stamp = this.stamps[store];
    if (stamp[index] !== this.epoch) {
      stamp[index] = this.epoch;
      this.lists[store][this.counts[store]++] = index;
    }
  }

  reset(): void {
    this.epoch += 1;
    this.counts.fill(0);
    this.rowMap = false;
  }
}

/** A Tracker that also counts every write, to find repeated writes to one index. Used for profiles only. */
export class CountingTracker extends Tracker {
  readonly writes: Float64Array;

  constructor(lengths: readonly number[]) {
    super(lengths);
    this.writes = new Float64Array(lengths.length);
  }

  override mark(store: number, index: number): void {
    this.writes[store] += 1;
    super.mark(store, index);
  }

  override reset(): void {
    super.reset();
    this.writes.fill(0);
  }
}

export interface World {
  readonly params: Params;
  readonly map: StaticMap;
  /** Template slots per division. */
  readonly slots: number;
  readonly s: Column[];
  /** Country slot -> dense stock row. Countries that do not exist have no row. */
  stockRow: Map<number, number>;
  tr: Tracker | null;
  readonly hBuf: Int32Array;
  readonly doomed: Int32Array;
  readonly factories: Int32Array;
  /** Equipment produced per factory, per type, per day. */
  readonly rate: number;
}

export interface TickHooks {
  /** Called before each System that is due this Tick. Tests throw from here to inject a failure. */
  beforeSystem?(system: number, tick: number): void;
}

export function validateParams(p: Params): void {
  const integers: readonly number[] = [
    p.provinces, p.sea, p.states, p.countries, p.equipment, p.battalions, p.support, p.divisions,
    p.activeTwentieths, p.seed,
  ];
  if (!integers.every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw new RangeError("Every parameter must be a nonnegative safe integer");
  }
  const land = p.provinces - p.sea;
  if (land < p.countries || p.countries < 2 || p.states < 1 || p.equipment < 1) {
    throw new RangeError("Each country needs at least one land province, and there must be two countries");
  }
  if (p.battalions + p.support < 1 || p.divisions < 1) throw new RangeError("Divisions and template slots must be positive");
  if (p.activeTwentieths < 0 || p.activeTwentieths > 20) throw new RangeError("activeTwentieths must be 0..20");
  if (p.countries * p.countries > 0x7fff_ffff) throw new RangeError("Too many countries for the war matrix");
}

export function buildMap(p: Params): StaticMap {
  const { provinces: P, sea, states: S, countries: C, equipment: E } = p;
  const slots = p.battalions + p.support;
  const width = Math.ceil(Math.sqrt(P));
  const nbrOff = new Int32Array(P + 1);
  const list: number[] = [];
  for (let q = 0; q < P; q += 1) {
    nbrOff[q] = list.length;
    if (q < sea) continue;
    const col = q % width;
    const candidates = [
      col > 0 ? q - 1 : -1,
      col < width - 1 ? q + 1 : -1,
      q - width,
      q + width,
      col < width - 1 ? q - width + 1 : -1,
      col > 0 ? q + width - 1 : -1,
    ];
    for (const n of candidates) if (n >= sea && n < P) list.push(n);
  }
  nbrOff[P] = list.length;

  const capital = new Int32Array(S).fill(-1);
  for (let q = P - 1; q >= sea; q -= 1) capital[Math.floor(q * S / P)] = q;
  const stateFactories = new Int32Array(S);
  for (let s = 0; s < S; s += 1) stateFactories[s] = 1 + (Math.imul(s + 1, 2654435761) >>> 28);

  const land = P - sea;
  const homeLo = new Int32Array(C);
  const homeHi = new Int32Array(C);
  for (let c = 0; c < C; c += 1) {
    homeLo[c] = sea + Math.floor(c * land / C);
    homeHi[c] = sea + Math.floor((c + 1) * land / C);
  }

  // Two blocs by parity: neighbouring countries are at war, so every border is a front.
  const war = new Uint32Array(Math.ceil(C * C / 32));
  for (let a = 0; a < C; a += 1) {
    for (let b = 0; b < C; b += 1) {
      if (((a ^ b) & 1) === 1) war[(a * C + b) >>> 5] |= 1 << ((a * C + b) & 31);
    }
  }

  const slotType = new Int32Array(C * slots);
  for (let c = 0; c < C; c += 1) {
    for (let j = 0; j < slots; j += 1) slotType[c * slots + j] = (c * 13 + j * 7) % E;
  }
  return { nbrOff, nbrList: Int32Array.from(list), capital, stateFactories, homeLo, homeHi, war, slotType };
}

export function storeLengths(p: Params): number[] {
  const slots = p.battalions + p.support;
  const cap = p.divisions;
  const lengths = new Array<number>(STORE_COUNT).fill(0);
  for (let s = D_ALIVE; s <= D_APOS; s += 1) lengths[s] = cap;
  lengths[HELD] = cap * slots;
  lengths[MOV_DENSE] = cap;
  lengths[ACT_DENSE] = cap;
  lengths[FREE] = cap;
  for (let s = P_OWNER; s <= P_ONEXT; s += 1) lengths[s] = p.provinces;
  for (let s = C_ALIVE; s <= ROW_COUNTRY; s += 1) lengths[s] = p.countries;
  lengths[STOCK] = p.countries * p.equipment;
  lengths[PRODUCED] = p.countries * p.equipment;
  lengths[LOST] = p.countries * p.equipment;
  lengths[META] = META_SIZE;
  lengths[SYS] = 14;
  return lengths;
}

export function isFloatStore(store: number): boolean {
  return store === STOCK || store === PRODUCED || store === LOST;
}

/** Builds a World around existing stores (a restored save, or the working copy of the Behavon world). */
export function adoptWorld(p: Params, stores: Column[], stockRow: Map<number, number>, map = buildMap(p)): World {
  const cap = p.divisions;
  return {
    params: p,
    map,
    slots: p.battalions + p.support,
    s: stores,
    stockRow,
    tr: null,
    hBuf: new Int32Array(cap),
    doomed: new Int32Array(cap),
    factories: new Int32Array(p.countries),
    rate: Math.max(1, Math.ceil(p.divisions / 100)),
  };
}

export function createWorld(p: Params): World {
  validateParams(p);
  const lengths = storeLengths(p);
  const stores: Column[] = lengths.map((length, store) =>
    isFloatStore(store) ? new Float64Array(length) : new Int32Array(length));
  const w = adoptWorld(p, stores, new Map());
  const s = w.s;
  const cap = p.divisions;
  const C = p.countries;
  const E = p.equipment;

  s[D_NEXT].fill(-1);
  s[D_GPREV].fill(-1);
  s[D_GNEXT].fill(-1);
  s[D_MPOS].fill(-1);
  s[D_APOS].fill(-1);
  s[P_OWNER].fill(-1);
  s[P_GHEAD].fill(-1);
  s[P_OPREV].fill(-1);
  s[P_ONEXT].fill(-1);
  s[C_PHEAD].fill(-1);
  s[ROW_COUNTRY].fill(-1);
  // Lowest slot on top of the stack, so the first spawns take slots 0, 1, 2, ...
  for (let i = 0; i < cap; i += 1) s[FREE][i] = cap - 1 - i;
  const meta = s[META];
  meta[M_FREE] = cap;
  meta[M_RNG] = (p.seed | 0) || 1;

  s[SYS].set([
    SYS_MOVE, 1, SYS_COMBAT, 1, SYS_OCCUPY, 1,
    SYS_ORDERS, DAY, SYS_PRODUCE, DAY, SYS_REINFORCE, DAY, SYS_FORM, DAY,
  ]);

  for (let c = 0; c < C; c += 1) {
    s[C_ALIVE][c] = 1;
    s[ROW_COUNTRY][c] = c;
    w.stockRow.set(c, c);
    for (let q = w.map.homeLo[c]; q < w.map.homeHi[c]; q += 1) linkOwned(w, c, q);
    // Opening stock counts as production, so the conservation ledger starts balanced.
    const opening = w.rate * 30;
    for (let e = 0; e < E; e += 1) {
      s[STOCK][c * E + e] = opening;
      s[PRODUCED][c * E + e] = opening;
    }
  }
  meta[M_ROWS] = C;
  form(w);
  orders(w);
  return w;
}

function rng(w: World): number {
  const meta = w.s[META];
  let x = meta[M_RNG];
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  meta[M_RNG] = x;
  const t = w.tr;
  if (t !== null) t.mark(META, M_RNG);
  return x >>> 0;
}

function put(w: World, store: number, index: number, value: number): void {
  const column = w.s[store];
  if (column[index] !== value) {
    column[index] = value;
    const t = w.tr;
    if (t !== null) t.mark(store, index);
  }
}

function add(w: World, store: number, index: number, delta: number): void {
  w.s[store][index] += delta;
  const t = w.tr;
  if (t !== null) t.mark(store, index);
}

export function atWar(w: World, a: number, b: number): boolean {
  const bit = a * w.params.countries + b;
  return ((w.map.war[bit >>> 5] >>> (bit & 31)) & 1) === 1;
}

function linkGarrison(w: World, province: number, d: number): void {
  const head = w.s[P_GHEAD][province];
  put(w, D_GPREV, d, -1);
  put(w, D_GNEXT, d, head);
  if (head >= 0) put(w, D_GPREV, head, d);
  put(w, P_GHEAD, province, d);
}

function unlinkGarrison(w: World, province: number, d: number): void {
  const prev = w.s[D_GPREV][d];
  const next = w.s[D_GNEXT][d];
  if (prev >= 0) put(w, D_GNEXT, prev, next);
  else put(w, P_GHEAD, province, next);
  if (next >= 0) put(w, D_GPREV, next, prev);
  put(w, D_GPREV, d, -1);
  put(w, D_GNEXT, d, -1);
}

function linkOwned(w: World, country: number, province: number): void {
  const head = w.s[C_PHEAD][country];
  put(w, P_OPREV, province, -1);
  put(w, P_ONEXT, province, head);
  if (head >= 0) put(w, P_OPREV, head, province);
  put(w, C_PHEAD, country, province);
  put(w, P_OWNER, province, country);
  add(w, C_PROVCOUNT, country, 1);
}

function unlinkOwned(w: World, country: number, province: number): void {
  const prev = w.s[P_OPREV][province];
  const next = w.s[P_ONEXT][province];
  if (prev >= 0) put(w, P_ONEXT, prev, next);
  else put(w, C_PHEAD, country, next);
  if (next >= 0) put(w, P_OPREV, next, prev);
  add(w, C_PROVCOUNT, country, -1);
}

function attach(w: World, dense: number, sparse: number, count: number, d: number): void {
  const n = w.s[META][count];
  put(w, dense, n, d);
  put(w, sparse, d, n);
  put(w, META, count, n + 1);
}

function detach(w: World, dense: number, sparse: number, count: number, d: number): void {
  const position = w.s[sparse][d];
  const last = w.s[META][count] - 1;
  const moved = w.s[dense][last];
  put(w, dense, position, moved);
  put(w, sparse, moved, position);
  put(w, sparse, d, -1);
  put(w, META, count, last);
}

function pickNeighbor(w: World, province: number, random: number): number {
  const from = w.map.nbrOff[province];
  const degree = w.map.nbrOff[province + 1] - from;
  return degree === 0 ? province : w.map.nbrList[from + random % degree];
}

function giveOrder(w: World, d: number): void {
  const r = rng(w);
  put(w, D_NEXT, d, pickNeighbor(w, w.s[D_PROV][d], r >>> 3));
  put(w, D_ETA, d, 4 + (r & 7));
}

/** Divisions with a move order count down, and on arrival move between two garrison lists. */
function move(w: World): void {
  const s = w.s;
  const dense = s[MOV_DENSE];
  const eta = s[D_ETA];
  const t = w.tr;
  // Backwards, so a division detached here is replaced by one that was already handled.
  for (let i = s[META][M_MOV] - 1; i >= 0; i -= 1) {
    const d = dense[i];
    const left = eta[d] - 1;
    eta[d] = left;
    if (t !== null) t.mark(D_ETA, d);
    if (left > 0) continue;
    const from = s[D_PROV][d];
    const to = s[D_NEXT][d];
    if (to !== from) {
      unlinkGarrison(w, from, d);
      linkGarrison(w, to, d);
      put(w, D_PROV, d, to);
    }
    // One arrival in eight ends the order. The daily orders System gives the next one.
    if ((rng(w) & 7) === 0) {
      detach(w, MOV_DENSE, D_MPOS, M_MOV, d);
      put(w, D_NEXT, d, -1);
    } else {
      giveOrder(w, d);
    }
  }
}

function destroyDivision(w: World, d: number): void {
  const s = w.s;
  const c = s[D_COUNTRY][d];
  const slots = w.slots;
  const E = w.params.equipment;
  for (let j = 0; j < slots; j += 1) {
    const held = s[HELD][d * slots + j];
    if (held > 0) {
      add(w, LOST, c * E + w.map.slotType[c * slots + j], held);
      put(w, HELD, d * slots + j, 0);
    }
  }
  unlinkGarrison(w, s[D_PROV][d], d);
  if (s[D_MPOS][d] >= 0) detach(w, MOV_DENSE, D_MPOS, M_MOV, d);
  if (s[D_APOS][d] >= 0) detach(w, ACT_DENSE, D_APOS, M_ACT, d);
  put(w, D_ALIVE, d, 0);
  add(w, D_GEN, d, 1);
  put(w, D_ETA, d, 0);
  put(w, D_NEXT, d, -1);
  add(w, C_DIVCOUNT, c, -1);
  const free = s[META][M_FREE];
  put(w, FREE, free, d);
  put(w, META, M_FREE, free + 1);
  add(w, META, M_LIVE, -1);
  add(w, META, M_DESTROYED, 1);
}

/** Counts the hostile active divisions in and around each active division's province, then applies damage. */
function combat(w: World): void {
  const s = w.s;
  const { nbrOff, nbrList, slotType, war } = w.map;
  const C = w.params.countries;
  const E = w.params.equipment;
  const slots = w.slots;
  const act = s[ACT_DENSE];
  const count = s[META][M_ACT];
  const prov = s[D_PROV];
  const country = s[D_COUNTRY];
  const org = s[D_ORG];
  const str = s[D_STR];
  const apos = s[D_APOS];
  const gnext = s[D_GNEXT];
  const ghead = s[P_GHEAD];
  const held = s[HELD];
  const lost = s[LOST];
  const hBuf = w.hBuf;
  const t = w.tr;

  // Pass 1 reads only: every count uses the values from before this System ran.
  for (let i = 0; i < count; i += 1) {
    const d = act[i];
    const base = country[d] * C;
    const p = prov[d];
    let h = 0;
    for (let e = ghead[p]; e >= 0; e = gnext[e]) {
      if (apos[e] >= 0) {
        const bit = base + country[e];
        h += (war[bit >>> 5] >>> (bit & 31)) & 1;
      }
    }
    for (let k = nbrOff[p], end = nbrOff[p + 1]; k < end; k += 1) {
      for (let e = ghead[nbrList[k]]; e >= 0; e = gnext[e]) {
        if (apos[e] >= 0) {
          const bit = base + country[e];
          h += (war[bit >>> 5] >>> (bit & 31)) & 1;
        }
      }
    }
    hBuf[i] = h;
  }

  let doomedCount = 0;
  for (let i = 0; i < count; i += 1) {
    const d = act[i];
    const h = hBuf[i];
    if (h === 0) {
      if (org[d] < ORG_MAX) {
        org[d] += 1;
        if (t !== null) t.mark(D_ORG, d);
      }
      continue;
    }
    const damage = h < WIDTH ? h : WIDTH;
    const nextOrg = org[d] - 2 * damage;
    if (org[d] !== 0) {
      org[d] = nextOrg > 0 ? nextOrg : 0;
      if (t !== null) t.mark(D_ORG, d);
    }
    str[d] -= damage;
    if (t !== null) t.mark(D_STR, d);
    const c = country[d];
    for (let j = 0, cell = d * slots; j < slots; j += 1, cell += 1) {
      const have = held[cell];
      if (have > 0) {
        const loss = have < damage ? have : damage;
        const ledger = c * E + slotType[c * slots + j];
        held[cell] = have - loss;
        lost[ledger] += loss;
        if (t !== null) {
          t.mark(HELD, cell);
          t.mark(LOST, ledger);
        }
      }
    }
    if (str[d] <= 0) w.doomed[doomedCount++] = d;
  }
  for (let i = 0; i < doomedCount; i += 1) destroyDivision(w, w.doomed[i]);
}

/** True when a country holds less than half as many provinces as its home has: it capitulates. */
function collapsed(w: World, c: number): boolean {
  return w.s[C_PROVCOUNT][c] * 2 < w.map.homeHi[c] - w.map.homeLo[c];
}

/** Moves a province to another country. Returns true when the old owner capitulates. */
function flip(w: World, province: number, to: number): boolean {
  const from = w.s[P_OWNER][province];
  unlinkOwned(w, from, province);
  linkOwned(w, to, province);
  add(w, META, M_FLIPS, 1);
  return collapsed(w, from);
}

/** Annexation: the country's divisions are destroyed, its stock is written off, its provinces go to the annexer (the country that owns the triggering province when the annexation is processed). */
function killCountry(w: World, c: number, annexer: number): void {
  const s = w.s;
  if (s[C_ALIVE][c] === 0 || !collapsed(w, c) || annexer === c) return;
  const E = w.params.equipment;
  for (let d = 0, cap = w.params.divisions; d < cap; d += 1) {
    if (s[D_ALIVE][d] === 1 && s[D_COUNTRY][d] === c) destroyDivision(w, d);
  }
  for (let q = s[C_PHEAD][c]; q >= 0; q = s[C_PHEAD][c]) {
    unlinkOwned(w, c, q);
    linkOwned(w, annexer, q);
    add(w, META, M_FLIPS, 1);
  }
  // The stock is written off, then the last dense row moves into the freed row.
  const row = w.stockRow.get(c);
  if (row === undefined) throw new Error(`Country ${c} has no stock row`);
  const last = s[META][M_ROWS] - 1;
  const moved = s[ROW_COUNTRY][last];
  for (let e = 0; e < E; e += 1) {
    const amount = s[STOCK][row * E + e];
    if (amount !== 0) add(w, LOST, c * E + e, amount);
    put(w, STOCK, row * E + e, s[STOCK][last * E + e]);
    put(w, STOCK, last * E + e, 0);
  }
  w.stockRow.delete(c);
  if (moved !== c) {
    w.stockRow.set(moved, row);
    put(w, ROW_COUNTRY, row, moved);
  }
  put(w, ROW_COUNTRY, last, -1);
  put(w, META, M_ROWS, last);
  if (w.tr !== null) w.tr.rowMap = true;
  put(w, C_ALIVE, c, 0);
  put(w, C_DEADSINCE, c, Math.floor(s[META][M_TICK] / DAY));
  add(w, META, M_CDEATHS, 1);
}

/** A province changes owner when a hostile active division stands in it and no division of the owner does. */
function occupy(w: World): void {
  const s = w.s;
  const act = s[ACT_DENSE];
  // Pairs of [capitulating country, province whose flip made it capitulate].
  const dead: number[] = [];
  for (let i = 0, count = s[META][M_ACT]; i < count; i += 1) {
    const d = act[i];
    const p = s[D_PROV][d];
    const owner = s[P_OWNER][p];
    const c = s[D_COUNTRY][d];
    if (owner === c || !atWar(w, owner, c)) continue;
    let defended = false;
    for (let e = s[P_GHEAD][p]; e >= 0; e = s[D_GNEXT][e]) {
      if (s[D_COUNTRY][e] === owner) {
        defended = true;
        break;
      }
    }
    if (!defended && flip(w, p, c)) dead.push(owner, p);
  }
  // Divisions are destroyed after the loop, so the active set does not change under it.
  // The annexer is the province's owner at processing time, alive even if the occupier fell earlier in this loop.
  for (let i = 0; i < dead.length; i += 2) killCountry(w, dead[i], s[P_OWNER][dead[i + 1]]);
}

/** Active divisions without a move order get one. */
function orders(w: World): void {
  const s = w.s;
  for (let i = 0, count = s[META][M_ACT]; i < count; i += 1) {
    const d = s[ACT_DENSE][i];
    if (s[D_MPOS][d] < 0) {
      attach(w, MOV_DENSE, D_MPOS, M_MOV, d);
      giveOrder(w, d);
    }
  }
}

function produce(w: World): void {
  const s = w.s;
  const { capital, stateFactories } = w.map;
  const E = w.params.equipment;
  const factories = w.factories.fill(0);
  for (let state = 0; state < capital.length; state += 1) {
    if (capital[state] >= 0) factories[s[P_OWNER][capital[state]]] += stateFactories[state];
  }
  const stock = s[STOCK];
  const produced = s[PRODUCED];
  const t = w.tr;
  for (let c = 0, C = w.params.countries; c < C; c += 1) {
    if (s[C_ALIVE][c] === 0) continue;
    const row = w.stockRow.get(c);
    if (row === undefined) throw new Error(`Country ${c} has no stock row`);
    const amount = (factories[c] + 1) * w.rate;
    for (let e = 0; e < E; e += 1) {
      stock[row * E + e] += amount;
      produced[c * E + e] += amount;
      if (t !== null) {
        t.mark(STOCK, row * E + e);
        t.mark(PRODUCED, c * E + e);
      }
    }
  }
}

/** Every division refills its template slots from the stock of its country. */
function reinforce(w: World): void {
  const s = w.s;
  const E = w.params.equipment;
  const slots = w.slots;
  const { slotType } = w.map;
  const held = s[HELD];
  const stock = s[STOCK];
  const t = w.tr;
  for (let d = 0, cap = w.params.divisions; d < cap; d += 1) {
    if (s[D_ALIVE][d] === 0) continue;
    const c = s[D_COUNTRY][d];
    const row = w.stockRow.get(c);
    if (row === undefined) throw new Error(`Division ${d} belongs to country ${c}, which has no stock row`);
    for (let j = 0, cell = d * slots; j < slots; j += 1, cell += 1) {
      const need = SLOT_FULL - held[cell];
      if (need <= 0) continue;
      const source = row * E + slotType[c * slots + j];
      const available = stock[source];
      const take = need < available ? need : available;
      if (take > 0) {
        stock[source] = available - take;
        held[cell] += take;
        if (t !== null) {
          t.mark(STOCK, source);
          t.mark(HELD, cell);
        }
      }
    }
  }
}

export function quota(p: Params, c: number): number {
  return Math.floor(p.divisions / p.countries) + (c < p.divisions % p.countries ? 1 : 0);
}

function spawn(w: World, c: number): void {
  const s = w.s;
  const free = s[META][M_FREE] - 1;
  const d = s[FREE][free];
  put(w, META, M_FREE, free);
  const limit = s[C_PROVCOUNT][c] < 16 ? s[C_PROVCOUNT][c] : 16;
  let province = s[C_PHEAD][c];
  for (let steps = rng(w) % limit; steps > 0; steps -= 1) province = s[P_ONEXT][province];
  put(w, D_ALIVE, d, 1);
  put(w, D_PROV, d, province);
  put(w, D_COUNTRY, d, c);
  put(w, D_ORG, d, ORG_MAX);
  put(w, D_STR, d, STR_MAX);
  linkGarrison(w, province, d);
  if (d % 20 < w.params.activeTwentieths) attach(w, ACT_DENSE, D_APOS, M_ACT, d);
  add(w, C_DIVCOUNT, c, 1);
  add(w, META, M_LIVE, 1);
  add(w, META, M_SPAWNED, 1);
}

function revive(w: World, c: number): void {
  const s = w.s;
  const row = s[META][M_ROWS];
  w.stockRow.set(c, row);
  if (w.tr !== null) w.tr.rowMap = true;
  put(w, ROW_COUNTRY, row, c);
  put(w, META, M_ROWS, row + 1);
  put(w, C_ALIVE, c, 1);
  add(w, META, M_CREVIVALS, 1);
  const dead: number[] = [];
  for (let q = w.map.homeLo[c]; q < w.map.homeHi[c]; q += 1) {
    if (s[P_OWNER][q] !== c) {
      const owner = s[P_OWNER][q];
      if (flip(w, q, c)) dead.push(owner);
    }
  }
  for (const country of dead) killCountry(w, country, c);
}

/** Countries that were gone for REVIVE_DAYS return to their home provinces. Then every country fills its quota. */
function form(w: World): void {
  const s = w.s;
  const p = w.params;
  const day = Math.floor(s[META][M_TICK] / DAY);
  for (let c = 0; c < p.countries; c += 1) {
    if (s[C_ALIVE][c] === 0 && s[META][M_TICK] > 0 && day - s[C_DEADSINCE][c] >= REVIVE_DAYS) revive(w, c);
  }
  for (let c = 0; c < p.countries; c += 1) {
    if (s[C_ALIVE][c] === 0) continue;
    const target = quota(p, c);
    while (s[C_DIVCOUNT][c] < target && s[META][M_FREE] > 0) spawn(w, c);
  }
}

const systems: Record<number, (w: World) => void> = {
  [SYS_MOVE]: move,
  [SYS_COMBAT]: combat,
  [SYS_OCCUPY]: occupy,
  [SYS_ORDERS]: orders,
  [SYS_PRODUCE]: produce,
  [SYS_REINFORCE]: reinforce,
  [SYS_FORM]: form,
};

/** Advances one Tick: runs each registered System whose period divides the new Tick, in registry order. */
export function tick(w: World, hooks?: TickHooks): void {
  const s = w.s;
  const now = s[META][M_TICK] + 1;
  put(w, META, M_TICK, now);
  const registry = s[SYS];
  for (let i = 0; i < registry.length; i += 2) {
    const id = registry[i];
    if (id === 0 || now % registry[i + 1] !== 0) continue;
    if (hooks?.beforeSystem) hooks.beforeSystem(id, now);
    const system = systems[id];
    if (system === undefined) throw new Error(`Unknown System id ${id}`);
    system(w);
  }
}

export interface DivisionRef {
  readonly slot: number;
  readonly generation: number;
}

export function refOf(stores: readonly Column[], slot: number): DivisionRef | undefined {
  if (!Number.isSafeInteger(slot) || slot < 0 || slot >= stores[D_ALIVE].length) return undefined;
  return stores[D_ALIVE][slot] === 1 ? { slot, generation: stores[D_GEN][slot] } : undefined;
}

/** Returns the slot when the reference still names a living division, otherwise undefined. */
export function resolve(stores: readonly Column[], ref: DivisionRef): number | undefined {
  const { slot, generation } = ref;
  if (!Number.isSafeInteger(slot) || slot < 0 || slot >= stores[D_ALIVE].length) return undefined;
  return stores[D_ALIVE][slot] === 1 && stores[D_GEN][slot] === generation ? slot : undefined;
}
