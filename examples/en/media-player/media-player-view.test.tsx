// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { MediaPlayer } from "./media-player";
import { MediaPlayerView } from "./media-player-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("MediaPlayerView", () => {
  it("names the buttons after the mode and disables what cannot apply", async () => {
    const player = Behavon.createModel(MediaPlayer, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<MediaPlayerView player={player} />);
      await settle();
    });
    const mode = () => container.querySelector("output")?.textContent;
    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const click = async (label: string) => {
      await act(async () => {
        button(label).click();
        await settle();
      });
    };
    const stop = "Stop";

    expect(mode()).toBe("Off");
    expect(button("Play").disabled).toBe(true);
    expect(button(stop).disabled).toBe(true);

    await click("Power on");
    expect(mode()).toBe("Stopped");
    expect(button(stop).disabled).toBe(true);

    await click("Play");
    expect(mode()).toBe("Playing");
    expect(button(stop).disabled).toBe(false);
    await click("Pause");
    expect(mode()).toBe("Paused");
    await click("Resume");
    expect(mode()).toBe("Playing");

    // Turning the power off forgets the mode: it comes back on stopped.
    await click("Power off");
    expect(mode()).toBe("Off");
    await click("Power on");
    expect(mode()).toBe("Stopped");

    await click("Play");
    await click(stop);
    expect(mode()).toBe("Stopped");

    await act(async () => root.unmount());
    player.dispose();
  });
});
