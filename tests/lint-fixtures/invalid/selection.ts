import Behavon from "behavon";

export function SelectionModel(enabled: boolean) {
  const tool = Behavon.useSelection<number>();
  tool.select([1]);
  if (enabled) Behavon.useSelection();
  return undefined;
}
