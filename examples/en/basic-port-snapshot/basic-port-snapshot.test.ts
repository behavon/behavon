import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicPortSnapshot, sharedDocumentSnapshotId } from "./basic-port-snapshot";

const settle = () => Promise.resolve();

describe("basic-port-snapshot", () => {
  it("notifies only the matching child snapshot subscriber and reports endpoints via getInterface", async () => {
    const model = Behavon.createModel(BasicPortSnapshot, { header: "H1", body: "B1" });
    let headerNotifications = 0;
    let bodyNotifications = 0;
    const unsubHeader = Behavon.subscribe(model.view.header)(() => {
      headerNotifications += 1;
    });
    const unsubBody = Behavon.subscribe(model.view.body)(() => {
      bodyNotifications += 1;
    });

    expect(Behavon.getSnapshot(model.view)()).toEqual({ revision: 1 });
    expect(Behavon.getSnapshot(model.view.header)()).toBe("H1");
    expect(Behavon.getSnapshot(model.view.body)()).toBe("B1");
    expect(Behavon.getSnapshot(sharedDocumentSnapshotId.header)()).toBe("H1");

    expect(Behavon.getInterface(model).endpoints).toEqual([
      { name: "updateHeader", signalRegistrations: 1, slotRegistrations: 0 },
      { name: "updateBody", signalRegistrations: 1, slotRegistrations: 0 },
      { name: "reset", signalRegistrations: 1, slotRegistrations: 0 },
      { name: "applyPreset", signalRegistrations: 0, slotRegistrations: 1 },
    ]);

    model.updateHeader("H2");
    await settle();
    expect(headerNotifications).toBe(1);
    expect(bodyNotifications).toBe(0);
    expect(Behavon.getSnapshot(model.view.header)()).toBe("H2");
    expect(Behavon.getSnapshot(model.view.body)()).toBe("B1");

    model.updateBody("B2");
    await settle();
    expect(headerNotifications).toBe(1);
    expect(bodyNotifications).toBe(1);
    expect(Behavon.getSnapshot(model.view.body)()).toBe("B2");

    unsubHeader();
    unsubBody();
    model.dispose();
  });
});
