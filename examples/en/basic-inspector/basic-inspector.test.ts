import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createOfflineInspectionCollector, diffInspectionValues, lookupInspectionPath } from "behavon/inspector";
import {
  BasicInspector,
  createInspectorDriver,
  createSampleOfflineSession,
  getEslintPluginMetadata,
} from "./basic-inspector";

const settle = () => Promise.resolve();

describe("BasicInspector", () => {
  it("captures live reasons, external events, diffs, path lookups, and ESLint metadata", async () => {
    const driver = createInspectorDriver();
    const model = Behavon.createModel(BasicInspector, driver);
    const read = Behavon.getSnapshot(model.view);

    expect(read()?.subject).toEqual({ count: 0, tag: "init" });
    expect(read()?.summary.publicHookCount).toBe(22);
    expect(read()?.summary.eslintRuleNames).toEqual([
      "atomic-body-return",
      "canonical-api",
      "evaluation-purity",
      "exhaustive-deps",
      "static-model-definition",
    ]);

    model.clickWithReason();
    await settle();
    model.refreshReport();
    await settle();

    expect(read()?.subject).toEqual({ count: 1, tag: "clicked" });
    expect(read()?.summary.inspectorEnabled).toBe(true);
    expect(read()?.summary.latestReasons).toContain("user-click");

    model.syncExternalCause();
    await settle();
    model.refreshReport();
    await settle();

    expect(read()?.subject).toEqual({ count: 6, tag: "sync-1" });
    expect(read()?.summary.externalEventCount).toBeGreaterThanOrEqual(1);
    expect(read()?.summary.latestReasons).toContain("external-sync");

    model.dispose();
    driver.dispose();
  });

  it("replays offline sessions and exposes the 22 Hooks and 5 ESLint rules regardless of build mode", () => {
    const offline = createOfflineInspectionCollector(createSampleOfflineSession());
    expect(offline.getModels()).toHaveLength(1);
    const diff = diffInspectionValues({ count: 0, tag: "init" }, { count: 1, tag: "clicked" });
    expect(diff.changed).toBe(true);
    expect(lookupInspectionPath({ output: { count: 1 } }, "output.count")).toMatchObject({
      pathFound: true,
      value: 1,
    });
    const meta = getEslintPluginMetadata();
    expect(meta.publicHookNames).toHaveLength(22);
    expect(meta.eslintRuleNames).toHaveLength(5);
  });
});
