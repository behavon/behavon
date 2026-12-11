import Behavon from "behavon";

export function ShadowedDefaultAndVarRedeclareInvalid(input: number): number {
  const f1 = Behavon.useCallback((value = input) => {
    const input = 2;
    return value + input;
  }, []);

  const f2 = Behavon.useCallback((fn = () => input) => {
    const input = 2;
    return fn() + input;
  }, []);

  const f3 = Behavon.useCallback(({ a = input } = {}) => {
    const input = 2;
    return a + input;
  }, []);

  var compute = () => 0;
  var compute = () => input;
  const v1 = Behavon.useMemo(compute, []);

  return f1() + f2() + f3() + v1;
}
