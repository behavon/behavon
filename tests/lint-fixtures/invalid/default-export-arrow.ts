import Behavon from "behavon";

export default (input: number): number => Behavon.useMemo(() => input, [input]);
