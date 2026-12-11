// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { ChannelEffect } from "./basic-effect";
import { BasicEffectView } from "./basic-effect-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicEffectView", () => {
  it("displays live connect/disconnect events as channels switch while ignoring local count updates", async () => {
    const log: string[] = [];
    const channel = Behavon.createModel(ChannelEffect, { initialChannel: "general", log });
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicEffectView channel={channel} />));

    const field = (name: string) => container.querySelector(`[data-field="${name}"]`)?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === label,
      );
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(field("events")).toBe(JSON.stringify(["connect:general"]));

    await click("Local count +1");
    expect(field("local-count")).toBe("1");
    expect(field("events")).toBe(JSON.stringify(["connect:general"]));

    await click("Channel: alerts");
    expect(field("channel")).toBe("alerts");
    expect(field("events")).toBe(
      JSON.stringify(["connect:general", "disconnect:general", "connect:alerts"]),
    );

    await act(async () => root.unmount());
    channel.dispose();
    expect(log.at(-1)).toBe("disconnect:alerts");
  });
});
