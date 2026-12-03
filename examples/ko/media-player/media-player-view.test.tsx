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
    const stop = "정지하기";

    expect(mode()).toBe("꺼짐");
    expect(button("재생").disabled).toBe(true);
    expect(button(stop).disabled).toBe(true);

    await click("전원 켜기");
    expect(mode()).toBe("정지");
    expect(button(stop).disabled).toBe(true);

    await click("재생");
    expect(mode()).toBe("재생 중");
    expect(button(stop).disabled).toBe(false);
    await click("일시정지");
    expect(mode()).toBe("일시정지됨");
    await click("이어서 재생");
    expect(mode()).toBe("재생 중");

    // Turning the power off forgets the mode: it comes back on stopped.
    await click("전원 끄기");
    expect(mode()).toBe("꺼짐");
    await click("전원 켜기");
    expect(mode()).toBe("정지");

    await click("재생");
    await click(stop);
    expect(mode()).toBe("정지");

    await act(async () => root.unmount());
    player.dispose();
  });
});
