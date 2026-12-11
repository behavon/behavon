/* eslint-disable behavon-hooks/evaluation-purity -- record identities across failed and retried evaluations */
import { describe, expect, it } from "vitest";
import Behavon, { type DependencyProxy, type Model, type ModelInstance, type Signal, type Slot } from "behavon";
import {
  getInterfaceTarget,
  inspectModelInstanceForTests as inspect,
  inspectRetainedOperationForTests,
  observeModelInstanceCreationForTests,
} from "../../src/internal/model-inspection";

interface Surface {
  send: Signal;
  receive: Slot;
}

const port = Behavon.createPort<Surface>({
  send: Behavon.SignalType(),
  receive: Behavon.SlotType(),
});

const Target: Model<undefined, undefined, Surface> = () => {
  const callback = Behavon.useCallback(() => undefined, []);
  Behavon.useSignal(port, "send", callback);
  Behavon.useExport(port, "send");
  Behavon.useSlot(port, "receive", callback);
  return undefined;
};

describe("Model construction and first use", () => {
  it("allocates only the collections needed before test inspection", () => {
    type Raw = Partial<ReturnType<typeof inspect>>;
    const empty = Behavon.createModel(() => 42, undefined);
    const raw = getInterfaceTarget<Raw>(empty)!;
    const unused = () => {
      expect(raw.endpointCache).toBeUndefined();
      expect(raw.observers).toBeUndefined();
      expect(raw.retainedOperationTargets).toBeUndefined();
    };
    unused();
    empty.dispose();
    unused();
    const target = Behavon.createModel(Target, undefined);
    const active = getInterfaceTarget<Raw>(target)!;
    expect(active.endpointCache?.get("signal:send")).toBe(target.send);
    expect(active.observers).toBeUndefined();
    expect(active.retainedOperationTargets).toBeUndefined();
    function Reader(): undefined {
      const [value] = Behavon.useModel(target);
      return value;
    }
    const reader = Behavon.createModel(Reader, undefined);
    const observers = active.observers;
    expect(observers?.size).toBe(1);
    reader.dispose();
    expect(active.observers).toBe(observers);
    expect(observers?.size).toBe(0);
    target.dispose();
    expect(active.endpoints).toBe(raw.endpoints);
    expect(active.exports).toBe(raw.exports);
    expect(active.endpointCache?.size).toBe(0);
    expect(active.retainedOperationTargets).toBeUndefined();
  });

  it("reuses the dependency view first created in a retried evaluation", () => {
    const target = Behavon.createModel(Target, undefined);
    const instance = getInterfaceTarget<{ dependencyProxy: object | undefined }>(target)!;
    expect(instance.dependencyProxy).toBeUndefined();
    const views: DependencyProxy<Surface>[] = [];
    function RetryingOwner(): undefined {
      const [step, setStep] = Behavon.useState(0);
      const view = Behavon.usePort(target);
      views.push(view);
      if (step === 0) setStep(1);
      return undefined;
    }
    const owner = Behavon.createModel(RetryingOwner, undefined);
    expect(views).toHaveLength(2);
    expect(views[1]).toBe(views[0]);
    expect(getInterfaceTarget(views[0]!)).toBe(instance);
    owner.dispose();
    target.dispose();
  });

  it("keeps the dependency view across a failed owner, retry, and another owner", () => {
    const target = Behavon.createModel(Target, undefined);
    const instance = getInterfaceTarget<{ dependencyProxy: object | undefined }>(target)!;
    expect(instance.dependencyProxy).toBeUndefined();
    const views: DependencyProxy<Surface>[] = [];
    function Broken(): undefined {
      const view = Behavon.usePort(target);
      views.push(view);
      throw new Error("failed owner");
    }
    expect(() => Behavon.createModel(Broken, undefined)).toThrow("failed owner");
    expect(instance.dependencyProxy).toBe(views[0]);
    expect(getInterfaceTarget(views[0]!)).toBe(instance);
    function Owner(): undefined {
      const [step, setStep] = Behavon.useState(0);
      const first = Behavon.usePort(target);
      const second = Behavon.usePort(target);
      views.push(first, second);
      if (step === 0) setStep(1);
      return undefined;
    }
    const a = Behavon.createModel(Owner, undefined);
    const b = Behavon.createModel(Owner, undefined);
    expect(views).toHaveLength(9);
    const view = views[0]!;
    for (const current of views) expect(current).toBe(view);
    expect(Behavon.getInterface(view)).toEqual(Behavon.getInterface(target));
    const cache = inspect(target).endpointCache;
    expect(cache.get("signal:send")).toBe(target.send);
    expect(view.send).toBe(target.send);
    expect(cache.has("endpoint:receive")).toBe(false);
    const endpoint = view.receive;
    expect(view.receive).toBe(endpoint);
    expect(cache.get("endpoint:receive")).toBe(endpoint);
    expect(cache.has("slot:receive")).toBe(true);
    expect(cache.get("slot:receive")).not.toBe(endpoint);
    a.dispose();
    b.dispose();
    target.dispose();
    expect(getInterfaceTarget(view)).toBe(instance);
    expect(() => view.receive).toThrow(/disposed during endpoint lookup 'receive'/);
    expect(() => Behavon.createModel(Broken, undefined)).toThrow(/disposed during dependency usePort/);
    expect(cache.size).toBe(0);
  });

  it("does not allocate a dependency view for a failed or already disposed target", () => {
    const target = Behavon.createModel(Target, undefined);
    target.dispose();
    function Owner(): DependencyProxy<Surface> {
      const view = Behavon.usePort(target);
      return view;
    }
    const failed: object[] = [];
    const stop = observeModelInstanceCreationForTests((ref) => { failed.push(ref); });
    try {
      expect(() => Behavon.createModel(Owner, undefined)).toThrow(/disposed during dependency usePort/);
    } finally {
      stop();
    }
    expect(failed).toHaveLength(1);
    for (const ref of [target, ...failed]) {
      expect(inspect(ref).status).toBe("disposed");
      expect(getInterfaceTarget<{ dependencyProxy: object | undefined }>(ref)!.dependencyProxy).toBeUndefined();
    }
  });

  it("isolates empty construction and disposal maps from committed registrations", () => {
    const empty = Behavon.createModel(() => undefined, undefined);
    empty.dispose();
    const terminal = inspect(empty);
    let live!: ReturnType<typeof inspect>;
    const stop = observeModelInstanceCreationForTests((ref) => {
      const candidate = inspect(ref);
      live = candidate;
      expect(candidate.status).toBe("constructing");
      expect(candidate.endpoints.size).toBe(0);
      expect(candidate.exports.size).toBe(0);
      expect(candidate.endpointCache.size).toBe(0);
      expect(() => Behavon.getInterface(ref as ModelInstance<undefined, undefined, Surface>))
        .toThrow(/disposed during interface inspection/);
    });
    try {
      const target = Behavon.createModel(Target, undefined);
      expect(live.status).toBe("active");
      expect(live.endpointCache.get("signal:send")).toBe(target.send);
      expect(live.endpoints).toBe(inspect(target).endpoints);
      expect(live.exports).toBe(inspect(target).exports);
      expect(live.endpointCache).toBe(inspect(target).endpointCache);
      expect(inspect(target).endpoints.size).toBe(2);
      expect(inspect(target).exports.size).toBe(1);
      expect(terminal.endpoints.size).toBe(0);
      expect(terminal.exports.size).toBe(0);
      target.dispose();
      expect(live.status).toBe("disposed");
      expect(live.endpointCache.size).toBe(0);
      expect(live.endpoints.size).toBe(0);
      expect(live.exports.size).toBe(0);
      expect(inspect(target).endpoints.size).toBe(0);
      expect(inspect(target).exports.size).toBe(0);
    } finally {
      stop();
    }
  });

  it("scrubs retained operations when a construction retry throws before commit", () => {
    const setters: Function[] = [];
    let live!: ReturnType<typeof inspect>;
    const stop = observeModelInstanceCreationForTests((ref) => {
      live = inspect(ref);
      expect(live.retainedOperationTargets.size).toBe(0);
    });
    function Broken(): number {
      const [step, setStep] = Behavon.useState(0);
      setters.push(setStep);
      if (step === 0) setStep(1);
      else throw new Error("retry failed");
      return step;
    }
    try {
      expect(() => Behavon.createModel(Broken, undefined)).toThrow("retry failed");
    } finally {
      stop();
    }
    expect(setters).toHaveLength(2);
    expect(live.status).toBe("disposed");
    expect(live.retainedOperationTargets.size).toBe(0);
    for (const setter of setters) {
      const target = inspectRetainedOperationForTests(setter);
      expect(target.cell).toBeUndefined();
      expect(target.owner).toMatchObject({ status: "disposed" });
    }
  });

  it("reuses the observer set after release and clears retained retry operations", () => {
    const setters: Function[] = [];
    function Source(): number {
      const [value, setValue] = Behavon.useState(0);
      setters.push(setValue);
      if (value === 0) setValue(1);
      return value;
    }
    let live!: ReturnType<typeof inspect>;
    let retained!: ReadonlySet<object>;
    const stop = observeModelInstanceCreationForTests((ref) => {
      live = inspect(ref);
      retained = live.retainedOperationTargets;
      expect(retained.size).toBe(0);
    });
    const source = (() => {
      try {
        return Behavon.createModel(Source, undefined);
      } finally {
        stop();
      }
    })();
    expect(inspect(source)).toBe(live);
    expect(live.retainedOperationTargets).toBe(retained);
    for (const setter of setters) {
      const operation = inspectRetainedOperationForTests(setter);
      expect(operation.owner).toBe(live);
      expect(retained.has(operation)).toBe(true);
    }
    expect(live.observers.size).toBe(0);
    expect(live.retainedOperationTargets.size).toBeGreaterThan(0);
    function Parent(): number {
      const [value] = Behavon.useModel(source);
      return value;
    }
    const first = Behavon.createModel(Parent, undefined);
    const observers = inspect(source).observers;
    expect(live.observers).toBe(observers);
    expect(observers.size).toBe(1);
    first.dispose();
    expect(observers.size).toBe(0);
    const second = Behavon.createModel(Parent, undefined);
    expect(inspect(source).observers).toBe(observers);
    expect(observers.size).toBe(1);
    second.dispose();
    source.dispose();
    expect(live.retainedOperationTargets.size).toBe(0);
    expect(setters).toHaveLength(2);
    for (const setter of setters) expect(inspectRetainedOperationForTests(setter).cell).toBeUndefined();
    expect(inspect(source).retainedOperationTargets.size).toBe(0);
  });
});
