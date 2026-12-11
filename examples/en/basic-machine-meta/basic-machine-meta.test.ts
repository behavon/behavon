import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { GreetingTarget, MetaSupervisor, inspectReflectionRoundtrip } from "./basic-machine-meta";

const settle = () => Promise.resolve();

describe("BasicMachineMeta", () => {
  it("drives target rules and terms via meta operations and controller methods", async () => {
    const target = Behavon.createModel(GreetingTarget, undefined);
    const supervisor = Behavon.createModel(MetaSupervisor, target);
    const read = Behavon.getSnapshot(supervisor.view);

    expect(read()?.targetTerm).toBe('"draft"');
    expect(read()?.targetRules).toEqual(["approve"]);

    supervisor.metaApplyApprove();
    await settle();
    expect(read()?.targetTerm).toBe('"ready"');
    expect(read()?.supervisorResult).toBe('applied("approve")');

    supervisor.metaUpgradeVip();
    await settle();
    expect(read()?.supervisorResult).toBe("true");

    supervisor.metaResetAndStep();
    await settle();
    expect(read()?.targetTerm).toBe('"vip-ready"');

    supervisor.metaAddArchive();
    await settle();
    expect(read()?.targetRules).toEqual(["approve", "archive"]);

    supervisor.metaDelArchive();
    await settle();
    expect(read()?.targetRules).toEqual(["approve"]);

    supervisor.controllerResetStandard();
    await settle();
    expect(read()?.targetTerm).toBe('"draft"');

    supervisor.dispose();
    target.dispose();
  });

  it("verifies q/unquote and up/down reflection roundtrips", () => {
    const roundtrip = inspectReflectionRoundtrip();
    expect(roundtrip.quotedOp).toBe("__quote__");
    expect(roundtrip.unquotedFormatted).toBe('greeting("vip-ready")');
    expect(roundtrip.loweredFormatted).toBe('greeting("vip-ready")');
  });
});
