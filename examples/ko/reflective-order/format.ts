import type { Term } from "behavon";

/** Text for showing a term. Terms can hold symbols and condition functions, so JSON is not used. */
export function formatTerm(value: Term): string {
  if (typeof value !== "object" || value === null) return String(value);
  if ("var" in value) return `?${value.var}`;
  if ("native" in value) return "<condition>";
  if ("items" in value) return `{${value.items.map(formatTerm).join(", ")}}`;
  return `${value.op}(${value.args.map(formatTerm).join(", ")})`;
}
