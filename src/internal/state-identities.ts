interface StateIdentityMetadata {
  readonly path: string;
}

const markers = new WeakSet<object>();
const identities = new WeakMap<object, StateIdentityMetadata>();
let nextStateFamilyId = 1;

export function createStateTypeMarker(): object {
  const marker = Object.freeze({});
  markers.add(marker);
  return marker;
}

function isStateTypeMarker(value: unknown): value is object {
  return typeof value === "object" && value !== null && markers.has(value);
}

export function containsStateTypeMarker(value: unknown): boolean {
  const visit = (node: unknown, ancestors: Set<object>): boolean => {
    if (isStateTypeMarker(node)) return true;
    if (typeof node !== "object" || node === null || Array.isArray(node)) return false;
    if (ancestors.has(node)) return false;
    ancestors.add(node);
    const properties = Object.getOwnPropertyDescriptors(node);
    for (const key of Reflect.ownKeys(node)) {
      const property = properties[key as keyof typeof properties] as PropertyDescriptor | undefined;
      if (property !== undefined && "value" in property && visit(property.value, ancestors)) {
        return true;
      }
    }
    ancestors.delete(node);
    return false;
  };
  return visit(value, new Set());
}

export function isStateDescriptor(value: unknown): boolean {
  if (isStateTypeMarker(value)) return false;
  const visit = (node: unknown, ancestors: Set<object>): boolean => {
    if (isStateTypeMarker(node)) return true;
    if (typeof node !== "object" || node === null || Array.isArray(node)) return false;
    const prototype = Object.getPrototypeOf(node);
    if (prototype !== Object.prototype && prototype !== null) return false;
    if (ancestors.has(node)) return false;
    ancestors.add(node);
    const properties = Object.getOwnPropertyDescriptors(node);
    const keys = Reflect.ownKeys(node);
    if (keys.length === 0) return false;
    for (const key of keys) {
      if (typeof key !== "string" || key === "__proto__" || key === "$") return false;
      const property = properties[key] as PropertyDescriptor;
      if (!property.enumerable || !("value" in property) || !visit(property.value, ancestors)) {
        return false;
      }
    }
    ancestors.delete(node);
    return true;
  };
  return visit(value, new Set());
}

export function createStateIdentity(descriptor: unknown): object {
  const family = `StateId#${nextStateFamilyId++}`;
  if (isStateTypeMarker(descriptor)) {
    throw new Error(
      `Behavon.createId state descriptor node '${family}' must be a plain object wrapping StateType() fields (e.g. createId({ count: StateType() }))`,
    );
  }
  const ancestors = new Set<object>();
  const build = (node: unknown, path: string): object => {
    if (isStateTypeMarker(node)) {
      const token = Object.freeze({});
      identities.set(token, Object.freeze({ path }));
      return token;
    }
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      throw new Error(`Behavon.createId state descriptor node '${path}' must be StateType() or a plain object`);
    }
    const prototype = Object.getPrototypeOf(node);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(`Behavon.createId state descriptor node '${path}' must be a plain object`);
    }
    if (ancestors.has(node)) {
      throw new Error(`Behavon.createId state descriptor contains a cycle at '${path}'`);
    }
    ancestors.add(node);
    const result = Object.create(null) as Record<string, object>;
    const properties = Object.getOwnPropertyDescriptors(node);
    const keys = Reflect.ownKeys(node);
    if (keys.length === 0) {
      throw new Error(`Behavon.createId state descriptor node '${path}' must not be empty`);
    }
    for (const key of keys) {
      if (typeof key !== "string") {
        throw new Error(`Behavon.createId state descriptor node '${path}' only accepts JSON string keys`);
      }
      if (key === "__proto__" || key === "$") {
        throw new Error(`Behavon.createId state descriptor property '${path}.${key}' is reserved`);
      }
      const property = properties[key] as PropertyDescriptor;
      if (!property.enumerable || !("value" in property)) {
        throw new Error(`Behavon.createId state descriptor property '${path}.${key}' must be an enumerable data property`);
      }
      Object.defineProperty(result, key, {
        value: build(property.value, `${path}.${key}`),
        enumerable: true,
        configurable: false,
        writable: false,
      });
    }
    ancestors.delete(node);
    return Object.freeze(result);
  };
  return build(descriptor, family);
}

export function requireStateIdentity(value: unknown, api: string): object {
  if (typeof value !== "object" || value === null || !identities.has(value)) {
    throw new Error(`Behavon.${api} requires a StateId created by Behavon.createId`);
  }
  return value;
}

export function getStateIdentityPath(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return identities.get(value)?.path;
}

// Returns the object it is given, so a subclass can stamp a private field onto a plain object.
class PrivateFieldStamp {
  constructor(target: object) {
    return target;
  }
}

// A TransactionId is a frozen empty plain object carrying a private field. The field both brands the id
// (no WeakSet lookup) and holds the transaction runtime's per-id record, which the runtime keeps free of
// references to disposed Model instances.
class TransactionIdentityBrand extends PrivateFieldStamp {
  #record: unknown = undefined;

  static has(value: object): boolean {
    return #record in value;
  }

  static read(identity: object): unknown {
    return (identity as TransactionIdentityBrand).#record;
  }

  static write(identity: object, record: unknown): void {
    (identity as TransactionIdentityBrand).#record = record;
  }
}

export function readTransactionIdentityRecord(identity: object): unknown {
  return TransactionIdentityBrand.read(identity);
}

export function writeTransactionIdentityRecord(identity: object, record: unknown): void {
  TransactionIdentityBrand.write(identity, record);
}

export function createTransactionIdentity(): object {
  return Object.freeze(new TransactionIdentityBrand({}));
}

export function requireTransactionIdentity(value: unknown, api: string): object {
  if (typeof value !== "object" || value === null || !TransactionIdentityBrand.has(value)) {
    throw new Error(`Behavon.transaction.${api} requires a TransactionId created by Behavon.createId()`);
  }
  return value;
}
