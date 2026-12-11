// Save files of the verification workload: a full save of every store, and a delta that holds
// only the indices changed since the previous save.
import { STORE_COUNT, isFloatStore, storeLengths, validateParams, type Column, type Params } from "./world";

interface Header {
  readonly format: 1;
  readonly params: Params;
  readonly stockRow: readonly (readonly [country: number, row: number])[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function pad8(n: number): number {
  return (n + 7) & ~7;
}

/** Writes System order, random state, generations and every store into one buffer. */
export function saveFull(p: Params, stores: readonly Column[], stockRow: ReadonlyMap<number, number>): Uint8Array {
  const header: Header = { format: 1, params: p, stockRow: [...stockRow].sort((a, b) => a[0] - b[0]) };
  const text = encoder.encode(JSON.stringify(header));
  let size = pad8(8 + text.length);
  for (const column of stores) size += pad8(column.byteLength);
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, text.length, true);
  bytes.set(text, 8);
  let offset = pad8(8 + text.length);
  for (const column of stores) {
    bytes.set(new Uint8Array(column.buffer, column.byteOffset, column.byteLength), offset);
    offset += pad8(column.byteLength);
  }
  return bytes;
}

export interface Restored {
  readonly params: Params;
  readonly stores: Column[];
  readonly stockRow: Map<number, number>;
}

export function restoreFull(bytes: Uint8Array): Restored {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const textLength = view.getUint32(0, true);
  const header = JSON.parse(decoder.decode(bytes.subarray(8, 8 + textLength))) as Header;
  if (header.format !== 1) throw new Error("Unknown save format");
  validateParams(header.params);
  const lengths = storeLengths(header.params);
  const stores: Column[] = [];
  let offset = pad8(8 + textLength);
  for (let store = 0; store < STORE_COUNT; store += 1) {
    const length = lengths[store];
    const width = isFloatStore(store) ? 8 : 4;
    // slice() copies, so the restored world does not alias the save buffer.
    const raw = bytes.slice(offset, offset + length * width);
    stores.push(isFloatStore(store) ? new Float64Array(raw.buffer, 0, length) : new Int32Array(raw.buffer, 0, length));
    offset += pad8(length * width);
  }
  if (offset !== bytes.length) throw new Error("The save file has an unexpected size");
  return { params: header.params, stores, stockRow: new Map(header.stockRow) };
}

/** Collects the indices changed since the last delta, per store, without duplicates. */
export class Journal {
  private readonly seen: Uint8Array[];
  private readonly lists: number[][];
  rowMap = false;

  constructor(lengths: readonly number[]) {
    this.seen = lengths.map((length) => new Uint8Array(length));
    this.lists = lengths.map(() => []);
  }

  record(store: number, indices: ArrayLike<number>, count = indices.length): void {
    const seen = this.seen[store];
    const list = this.lists[store];
    for (let i = 0; i < count; i += 1) {
      const index = indices[i];
      if (seen[index] === 0) {
        seen[index] = 1;
        list.push(index);
      }
    }
  }

  count(store: number): number {
    return this.lists[store].length;
  }

  /** Writes the current value of every recorded index, then empties the journal. */
  saveDelta(stores: readonly Column[], stockRow: ReadonlyMap<number, number>): Uint8Array {
    const rows = this.rowMap ? [...stockRow].sort((a, b) => a[0] - b[0]) : null;
    const text = encoder.encode(JSON.stringify({ format: 1, stockRow: rows }));
    let size = pad8(8 + text.length);
    for (let store = 0; store < STORE_COUNT; store += 1) {
      const n = this.lists[store].length;
      size += 8 + pad8(n * 4) + n * (isFloatStore(store) ? 8 : 4);
      size = pad8(size);
    }
    const bytes = new Uint8Array(size);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, text.length, true);
    bytes.set(text, 8);
    let offset = pad8(8 + text.length);
    for (let store = 0; store < STORE_COUNT; store += 1) {
      const list = this.lists[store];
      const column = stores[store];
      const float = isFloatStore(store);
      view.setUint32(offset, list.length, true);
      offset += 8;
      for (let i = 0; i < list.length; i += 1) view.setInt32(offset + i * 4, list[i], true);
      offset += pad8(list.length * 4);
      for (let i = 0; i < list.length; i += 1) {
        if (float) view.setFloat64(offset + i * 8, column[list[i]], true);
        else view.setInt32(offset + i * 4, column[list[i]], true);
      }
      offset = pad8(offset + list.length * (float ? 8 : 4));
      const seen = this.seen[store];
      for (let i = 0; i < list.length; i += 1) seen[list[i]] = 0;
      list.length = 0;
    }
    this.rowMap = false;
    return bytes;
  }
}

/** Applies a delta to stores restored from the save it follows. */
export function applyDelta(target: Restored, bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const textLength = view.getUint32(0, true);
  const header = JSON.parse(decoder.decode(bytes.subarray(8, 8 + textLength))) as
    { stockRow: readonly (readonly [number, number])[] | null };
  let offset = pad8(8 + textLength);
  for (let store = 0; store < STORE_COUNT; store += 1) {
    const n = view.getUint32(offset, true);
    const float = isFloatStore(store);
    const indices = offset + 8;
    const values = indices + pad8(n * 4);
    const column = target.stores[store];
    for (let i = 0; i < n; i += 1) {
      const index = view.getInt32(indices + i * 4, true);
      column[index] = float ? view.getFloat64(values + i * 8, true) : view.getInt32(values + i * 4, true);
    }
    offset = pad8(values + n * (float ? 8 : 4));
  }
  if (header.stockRow !== null) {
    target.stockRow.clear();
    for (const [country, row] of header.stockRow) target.stockRow.set(country, row);
  }
}
