import type { ModelId } from "behavon/inspector";

export type HookNamesByModel = Readonly<Record<number, readonly (string | null)[]>>;

export function lookupHookName(
  hookNamesByModel: HookNamesByModel | undefined,
  modelId: ModelId | undefined,
  hookIndex: number | undefined,
): string | undefined {
  if (hookNamesByModel === undefined || modelId === undefined || hookIndex === undefined || hookIndex < 0) {
    return undefined;
  }
  const names = hookNamesByModel[modelId];
  const candidate = names?.[hookIndex];
  return typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
}

/**
 * Formats a Hook slot label while always keeping the Hook index intact.
 * When `hookName` is absent, returns the exact index-only label (`${prefix}[${hookIndex}]`).
 * When `hookName` is present, appends ` (${hookName})` so existing index-based labels remain readable and stable.
 */
export function formatHookSlot(
  prefix: string,
  hookIndex: number | string,
  hookName?: string,
): string {
  const base = `${prefix}[${hookIndex}]`;
  return hookName !== undefined && hookName.length > 0 ? `${base} (${hookName})` : base;
}
