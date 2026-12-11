import { useMemo, useState } from "behavon";

declare function run(hook: unknown): void;
const extracted = useState;
run(useMemo);

export function InvalidDirectNamedHook() {
  const state = useState?.(0);
  return [state, extracted];
}
