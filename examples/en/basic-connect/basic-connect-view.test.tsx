// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createConnectedPair } from "./basic-connect";
import { BasicConnectView } from "./basic-connect-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicConnectView", () => {
  it("keeps the private listener after disconnecting the Slot", async () => {
    const pair = createConnectedPair();
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <BasicConnectView
          sender={pair.sender}
          receiver={pair.receiver}
          wiring={pair.wiring}
        />,
      ),
    );

    const field = (name: string) => container.querySelector(`[data-field="${name}"]`)?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(field("connection")).toBe("connected");
    expect(field("received")).toBe("none");

    await click("Send ping");
    expect(field("sent-count")).toBe("1");
    expect(field("listener-count")).toBe("1");
    expect(field("received")).toBe("ping-1");

    await click("Sever connection");
    expect(field("connection")).toBe("severed");

    await click("Send ping");
    expect(field("sent-count")).toBe("2");
    expect(field("listener-count")).toBe("2");
    expect(field("received")).toBe("ping-1");

    await act(async () => root.unmount());
    pair.dispose();
  });
});
