import { expect, it } from "vitest";
import { createInspectionCollector, recordExternalEvent, withInspectionReason } from "behavon/inspector";

it("restores the outer reason after a nested callback throws and returns the callback value", () => {
  const collector = createInspectionCollector({ autoConnect: true });
  const failure = new Error("nested failure");
  const record = (label: string) => recordExternalEvent({
    source: "reason-test", externalId: label, eventKind: "step", label, upstreamOperationIds: [1],
  });
  try {
    const value = withInspectionReason("outer", () => {
      record("before");
      let caught: unknown;
      try {
        withInspectionReason("inner", () => {
          record("inside");
          throw failure;
        });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(failure);
      record("after");
      return 42;
    });
    record("outside");
    expect(value).toBe(42);
    const events = collector.getEvents().filter(event => event.type === "external-operation");
    expect(events.map(event => event.causes?.find(cause => cause.reason !== undefined)?.reason))
      .toEqual(["outer", "inner", "outer", undefined]);
  } finally {
    collector.disconnect();
  }
});
