import Behavon from "behavon";

export function DimensionEvaluationModel() {
  const tool = Behavon.useSelection<number>();
  const group = tool.dimension(() => "all");
  const value = tool.measure(n => n);
  const selected = tool.document.selectAll();
  tool.aggregate(selected, group, value);
  tool.window(selected, group, value);
  const alias = tool;
  alias.aggregate(selected, group, value);
  const { window: runWindow, aggregate } = alias;
  runWindow(selected, group, value);
  aggregate(selected, group, value);
}
