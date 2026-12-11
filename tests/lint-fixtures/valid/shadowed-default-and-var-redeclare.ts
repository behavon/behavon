import Behavon from "behavon";

function overloaded(x: number): number;
function overloaded(x: string): string;
function overloaded(x: number | string): number | string {
  return x;
}

export function ShadowedDefaultAndVarRedeclareValid(input: number): number {
  const f1 = Behavon.useCallback((value = input) => {
    const input = 2;
    return value + input;
  }, [input]);

  const f2 = Behavon.useCallback((a: number, b = a) => {
    const a2 = 2;
    return b + a2;
  }, []);

  var compute = () => 0;
  var compute = () => input;
  const v1 = Behavon.useMemo(compute, [compute]);

  const v2 = Behavon.useMemo(() => overloaded(1), []);

  return f1() + f2(1) + v1 + v2;
}
