import Behavon from "behavon";

export default function (input: number): number {
  const next = Behavon.useMemo(() => input, [input]) + 1;
  return Behavon.useMemo(() => next, [next]);
}
