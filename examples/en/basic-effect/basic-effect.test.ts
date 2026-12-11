import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { ChannelEffect } from "./basic-effect";

const settle = () => Promise.resolve();

describe("basic-effect", () => {
  it("runs setup on commit, cleanup before next setup on dependency change, skips unrelated commits, and runs final cleanup on dispose", async () => {
    const log: string[] = [];
    const channel = Behavon.createModel(ChannelEffect, { initialChannel: "general", log });
    const read = Behavon.getSnapshot(channel.view);

    expect(log).toEqual(["connect:general"]);
    expect(read()).toEqual({
      channelName: "general",
      localCount: 0,
      events: ["connect:general"],
    });

    // Unrelated state update commits, but `[channelName, log]` did not change!
    channel.incrementLocal();
    await settle();
    expect(log).toEqual(["connect:general"]);
    expect(read()).toEqual({
      channelName: "general",
      localCount: 1,
      events: ["connect:general"],
    });

    // Dependency `channelName` changes: previous cleanup runs before next setup.
    channel.switchChannel("alerts");
    await settle();
    expect(log).toEqual(["connect:general", "disconnect:general", "connect:alerts"]);
    expect(read()?.events).toEqual(["connect:general", "disconnect:general", "connect:alerts"]);

    // Final cleanup runs synchronously during `dispose()`.
    channel.dispose();
    expect(log).toEqual([
      "connect:general",
      "disconnect:general",
      "connect:alerts",
      "disconnect:alerts",
    ]);
  });
});
