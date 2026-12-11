import Behavon from "behavon";
import type { Model } from "behavon";

export const SatisfiesWrappedModel = ((input: number) => Behavon.useMemo(() => input, [input])) satisfies Model<number, number>;

export const AsWrappedModel = ((input: number) => Behavon.useMemo(() => input, [input])) as Model<number, number>;
