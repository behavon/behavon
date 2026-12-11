import Behavon from "behavon";

declare const db: { useDatabase(name: string): number };
declare const hooks: { useThing(): number };
declare const nested: { inner: { useThing(): number } };
declare const Namespace: { inner: { useThing(): number } };

export function customHookDeclaredInsideTry(): unknown {
  try {
    function useCounter(): number {
      const [count] = Behavon.useState(0);
      return count;
    }
    return useCounter;
  } catch {
    return undefined;
  }
}

let modelDeclaredInsideModuleTry: unknown;
try {
  const Counter = (): number => {
    const [count] = Behavon.useState(0);
    return count;
  };
  modelDeclaredInsideModuleTry = Counter;
} catch {
  modelDeclaredInsideModuleTry = undefined;
}
export { modelDeclaredInsideModuleTry };

export function EffectTryWithLowercaseMemberModel(): undefined {
  Behavon.useEffect(() => {
    try {
      db.useDatabase("x");
    } catch {
      return;
    }
  }, []);
  return undefined;
}

export function ModelTryWithLowercaseMemberModel(this: { useThing(): number }): number {
  try {
    const fromDatabase = db.useDatabase("x");
    const fromHooks = hooks.useThing();
    const fromThis = this.useThing();
    const fromNested = nested.inner.useThing();
    const fromNamespace = Namespace.inner.useThing();
    return fromDatabase + fromHooks + fromThis + fromNested + fromNamespace;
  } catch {
    return 0;
  }
}

export function ModelTryWithWrappedLowercaseMemberModel(): number {
  try {
    return (db as typeof db).useDatabase("x");
  } catch {
    return 0;
  }
}
