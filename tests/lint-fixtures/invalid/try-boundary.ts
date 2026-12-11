import Behavon from "behavon";

declare const Db: { useDatabase(name: string): number };

export function CatchHookModel(): number {
  try {
    void 0;
  } catch {
    const [count] = Behavon.useState(0);
    return count;
  }
  return 0;
}

export function FinallyHookModel(): number {
  let out = 0;
  try {
    void 0;
  } finally {
    const [count] = Behavon.useState(0);
    out = count;
  }
  return out;
}

export function CallbackTryHookModel(): undefined {
  const run = Behavon.useCallback(() => {
    try {
      const state = Behavon.useState(0);
      void state;
    } catch {
      return;
    }
  }, []);
  void run;
  return undefined;
}

export function InnerFunctionOwnTryModel(): undefined {
  Behavon.useEffect(() => {
    const useInner = (): number => {
      try {
        const [count] = Behavon.useState(0);
        return count;
      } catch {
        return 0;
      }
    };
    void useInner;
  }, []);
  return undefined;
}

export function UppercaseMemberTryModel(): number {
  try {
    const value = Db.useDatabase("x");
    return value;
  } catch {
    return 0;
  }
}

declare function useThing(): number;
declare const Hooks: { useThing(): number };

export function WrappedCustomHookTryModel(): number {
  try {
    const a = (useThing as () => number)();
    const b = Hooks.useThing!();
    const c = (Hooks as typeof Hooks).useThing();
    return a + b + c;
  } catch {
    return 0;
  }
}
