import Behavon from "behavon";

declare const api: { useCache(): number };
declare const Api: { useCache(): number };

export function LowercaseMemberArgumentModel(): number {
  const value = Behavon.useMemo(() => 1, [api.useCache()]);
  return value;
}

export function UppercaseMemberArgumentModel(): number {
  const value = Behavon.useMemo(() => 1, [Api.useCache()]);
  return value;
}
