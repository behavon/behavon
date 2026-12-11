// Correctness conditions of the verification workload. They read the stores only, so the same
// functions judge the baseline and the state a consumer reads from the Behavon world.
import {
  ACT_DENSE, C_ALIVE, C_DIVCOUNT, C_PHEAD, C_PROVCOUNT, D_ALIVE, D_APOS, D_COUNTRY, D_ETA, D_GNEXT, D_GPREV,
  D_MPOS, D_NEXT, D_PROV, FREE, HELD, LOST, META, MOV_DENSE, M_ACT, M_FREE, M_LIVE, M_MOV, M_ROWS, PRODUCED,
  P_GHEAD, P_ONEXT, P_OPREV, P_OWNER, ROW_COUNTRY, STOCK, STORE_COUNT,
  type Column, type Params, type StaticMap,
} from "./world";

/** Returns every violated condition. An empty list means the state is correct. */
export function violations(
  p: Params,
  map: StaticMap,
  s: readonly Column[],
  stockRow: ReadonlyMap<number, number>,
): string[] {
  const found: string[] = [];
  const fail = (message: string): void => {
    if (found.length < 20) found.push(message);
  };
  const cap = p.divisions;
  const C = p.countries;
  const E = p.equipment;
  const slots = p.battalions + p.support;
  const meta = s[META];

  // Conservation: produced = stock + held by living divisions + lost, per country and equipment type.
  const heldSum = new Float64Array(C * E);
  const divCount = new Int32Array(C);
  let live = 0;
  let active = 0;
  let moving = 0;
  for (let d = 0; d < cap; d += 1) {
    if (s[D_ALIVE][d] !== 1) {
      if (s[D_ALIVE][d] !== 0) fail(`division ${d}: alive flag ${s[D_ALIVE][d]}`);
      if (s[D_APOS][d] !== -1 || s[D_MPOS][d] !== -1) fail(`dead division ${d} is still in a set`);
      for (let j = 0; j < slots; j += 1) if (s[HELD][d * slots + j] !== 0) fail(`dead division ${d} holds equipment`);
      continue;
    }
    live += 1;
    const c = s[D_COUNTRY][d];
    if (c < 0 || c >= C || s[C_ALIVE][c] !== 1) {
      fail(`division ${d} belongs to country ${c}, which does not exist`);
      continue;
    }
    divCount[c] += 1;
    for (let j = 0; j < slots; j += 1) heldSum[c * E + map.slotType[c * slots + j]] += s[HELD][d * slots + j];
    const isActive = d % 20 < p.activeTwentieths;
    if (isActive !== (s[D_APOS][d] >= 0)) fail(`division ${d}: active set membership is wrong`);
    if (isActive) active += 1;
    if (s[D_APOS][d] >= 0 && s[ACT_DENSE][s[D_APOS][d]] !== d) fail(`division ${d}: active dense entry differs`);
    if (s[D_MPOS][d] >= 0) {
      moving += 1;
      if (s[MOV_DENSE][s[D_MPOS][d]] !== d) fail(`division ${d}: moving dense entry differs`);
      if (!isActive || s[D_ETA][d] <= 0 || s[D_NEXT][d] < p.sea) fail(`division ${d}: move order is invalid`);
    } else if (s[D_ETA][d] !== 0 || s[D_NEXT][d] !== -1) {
      fail(`division ${d}: has order fields without being in the moving set`);
    }
    if (s[D_PROV][d] < p.sea || s[D_PROV][d] >= p.provinces) fail(`division ${d} stands on province ${s[D_PROV][d]}`);
  }
  if (live !== meta[M_LIVE]) fail(`live count ${meta[M_LIVE]}, counted ${live}`);
  if (active !== meta[M_ACT]) fail(`active count ${meta[M_ACT]}, counted ${active}`);
  if (moving !== meta[M_MOV]) fail(`moving count ${meta[M_MOV]}, counted ${moving}`);
  if (meta[M_FREE] + live !== cap) fail(`free ${meta[M_FREE]} + live ${live} differs from capacity ${cap}`);

  const seenFree = new Uint8Array(cap);
  for (let i = 0; i < meta[M_FREE]; i += 1) {
    const d = s[FREE][i];
    if (d < 0 || d >= cap || s[D_ALIVE][d] !== 0 || seenFree[d] === 1) fail(`free stack entry ${i} (${d}) is invalid`);
    else seenFree[d] = 1;
  }

  if (stockRow.size !== meta[M_ROWS]) fail(`stock row map has ${stockRow.size} rows, meta says ${meta[M_ROWS]}`);
  for (let c = 0; c < C; c += 1) {
    const row = stockRow.get(c);
    if ((s[C_ALIVE][c] === 1) !== (row !== undefined)) fail(`country ${c}: existence and stock row disagree`);
    if (row !== undefined && s[ROW_COUNTRY][row] !== c) fail(`stock row ${row} is not owned by country ${c}`);
    if (divCount[c] !== s[C_DIVCOUNT][c]) fail(`country ${c}: division count ${s[C_DIVCOUNT][c]}, counted ${divCount[c]}`);
    for (let e = 0; e < E; e += 1) {
      const stock = row === undefined ? 0 : s[STOCK][row * E + e];
      const total = stock + heldSum[c * E + e] + s[LOST][c * E + e];
      if (stock < 0 || total !== s[PRODUCED][c * E + e]) {
        fail(`conservation: country ${c} type ${e}: produced ${s[PRODUCED][c * E + e]}, accounted ${total}`);
      }
    }
  }
  for (let row = meta[M_ROWS]; row < C; row += 1) {
    if (s[ROW_COUNTRY][row] !== -1) fail(`unused stock row ${row} has an owner`);
    for (let e = 0; e < E; e += 1) if (s[STOCK][row * E + e] !== 0) fail(`unused stock row ${row} holds stock`);
  }

  // Relation: a division's province and that province's garrison list agree.
  let listed = 0;
  for (let q = 0; q < p.provinces; q += 1) {
    let previous = -1;
    for (let d = s[P_GHEAD][q]; d >= 0; d = s[D_GNEXT][d]) {
      listed += 1;
      if (listed > cap) {
        fail("garrison lists contain a cycle");
        return found;
      }
      if (s[D_ALIVE][d] !== 1 || s[D_PROV][d] !== q || s[D_GPREV][d] !== previous) {
        fail(`province ${q}: garrison entry ${d} is inconsistent`);
      }
      previous = d;
    }
  }
  if (listed !== live) fail(`garrison lists hold ${listed} divisions, ${live} are alive`);

  // Relation: a province's owner and that country's province set agree.
  let owned = 0;
  for (let c = 0; c < C; c += 1) {
    let previous = -1;
    let count = 0;
    for (let q = s[C_PHEAD][c]; q >= 0; q = s[P_ONEXT][q]) {
      count += 1;
      owned += 1;
      if (owned > p.provinces) {
        fail("province sets contain a cycle");
        return found;
      }
      if (s[P_OWNER][q] !== c || s[P_OPREV][q] !== previous) fail(`country ${c}: province ${q} is inconsistent`);
      previous = q;
    }
    if (count !== s[C_PROVCOUNT][c]) fail(`country ${c}: province count ${s[C_PROVCOUNT][c]}, counted ${count}`);
    if ((count > 0) !== (s[C_ALIVE][c] === 1)) fail(`country ${c}: existence and province set disagree`);
  }
  if (owned !== p.provinces - p.sea) fail(`province sets hold ${owned} provinces, land has ${p.provinces - p.sea}`);
  for (let q = 0; q < p.sea; q += 1) if (s[P_OWNER][q] !== -1) fail(`sea province ${q} has an owner`);
  return found;
}

/** A digest of every store and the stock row map. Equal states give equal digests. */
export function digest(s: readonly Column[], stockRow: ReadonlyMap<number, number>): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let store = 0; store < STORE_COUNT; store += 1) {
    const column = s[store];
    if (column instanceof Float64Array) {
      for (let i = 0; i < column.length; i += 1) {
        const value = column[i];
        const low = value >>> 0;
        const high = (value / 0x1_0000_0000) | 0;
        a = Math.imul(a ^ low, 0x01000193);
        a = Math.imul(a ^ high, 0x01000193);
        b = (Math.imul(b, 31) + low + high) | 0;
      }
    } else {
      for (let i = 0; i < column.length; i += 1) {
        a = Math.imul(a ^ column[i], 0x01000193);
        b = (Math.imul(b, 31) + column[i]) | 0;
      }
    }
    a = Math.imul(a ^ store, 0x01000193);
  }
  const rows = [...stockRow].sort((x, y) => x[0] - y[0]);
  for (const [country, row] of rows) {
    a = Math.imul(a ^ country, 0x01000193);
    a = Math.imul(a ^ row, 0x01000193);
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}
