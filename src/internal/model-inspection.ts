export interface ModelInstanceInspection {
  readonly id: number;
  readonly status: string;
  readonly model: Function;
  readonly input: unknown;
  readonly output: unknown;
  readonly inputQueue: readonly unknown[];
  readonly observers: ReadonlySet<object>;
  readonly hooks: readonly object[];
  readonly endpoints: ReadonlyMap<string, unknown>;
  readonly exports: ReadonlyMap<string, unknown>;
  readonly endpointCache: ReadonlyMap<string, unknown>;
  readonly outboundConnections: ReadonlyMap<string, readonly unknown[]> | undefined;
  readonly ownerCell: object | undefined;
  readonly scheduled: boolean;
  readonly independentActivationRequired: boolean;
  readonly evaluating: boolean;
  readonly retainedOperationTargets: ReadonlySet<object>;
}

export interface RetainedOperationInspection {
  readonly kind: string;
  readonly owner?: object;
  readonly cell?: object;
  readonly instance?: object;
}

const interfaceTargets = new WeakMap<object, object>();
const retainedOperationTargets = new WeakMap<Function, object>();
let creationObserver: ((target: object) => void) | undefined;

export function registerInterfaceTarget(
  target: object,
  instance: object,
): void {
  interfaceTargets.set(target, instance);
}

export function getInterfaceTarget<T extends object>(target: object): T | undefined {
  return interfaceTargets.get(target) as T | undefined;
}

export function registerRetainedOperationForTests(
  operation: Function,
  target: object,
): void {
  if (!__BEHAVON_INSPECTOR__) return;
  retainedOperationTargets.set(operation, target);
}

export function inspectRetainedOperationForTests(
  operation: Function,
): RetainedOperationInspection {
  const target = retainedOperationTargets.get(operation);
  if (target === undefined) throw new Error("Unknown Behavon retained operation inspection target");
  return target as RetainedOperationInspection;
}

export function notifyModelInstanceCreationForTests(target: object): void {
  creationObserver?.(target);
}

export function inspectModelInstanceForTests(target: object): ModelInstanceInspection {
  const instance = interfaceTargets.get(target);
  if (instance === undefined) throw new Error("Unknown Behavon Model instance inspection target");
  // Tests compare this object to the real StateCell owner. Materialize only on
  // explicit inspection so the view stays live and preserves owner identity.
  const lazy = instance as {
    observers?: Set<object>;
    retainedOperationTargets?: Set<object>;
    endpointCache?: Map<string, unknown>;
  };
  lazy.observers ??= new Set();
  lazy.retainedOperationTargets ??= new Set();
  lazy.endpointCache ??= new Map();
  return instance as unknown as ModelInstanceInspection;
}

export function observeModelInstanceCreationForTests(
  observer: (target: object) => void,
): () => void {
  const previous = creationObserver;
  creationObserver = observer;
  return () => {
    creationObserver = previous;
  };
}
