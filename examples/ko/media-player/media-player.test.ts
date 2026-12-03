import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { MediaPlayer } from "./media-player";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("media player", () => {
  it("plays, pauses, resumes, and stops while the power is on", async () => {
    const player = Behavon.createModel(MediaPlayer, undefined);
    const view = Behavon.getSnapshot(player.view);
    const modes: (string | undefined)[] = [];
    const record = async () => {
      await settle();
      modes.push(view()?.mode);
    };
    await record();
    player.power();
    await record();
    player.playPause();
    await record();
    player.playPause();
    await record();
    player.playPause();
    await record();
    player.stop();
    await record();
    expect(modes).toEqual(["off", "stopped", "playing", "paused", "playing", "stopped"]);
    player.dispose();
  });

  it("does nothing while off and turns off from any mode", async () => {
    const player = Behavon.createModel(MediaPlayer, undefined);
    const view = Behavon.getSnapshot(player.view);
    player.playPause();
    player.stop();
    await settle();
    expect(view()).toEqual({ power: false, mode: "off" });

    player.power();
    player.playPause();
    player.playPause();
    await settle();
    expect(view()).toEqual({ power: true, mode: "paused" });
    player.power();
    await settle();
    expect(view()).toEqual({ power: false, mode: "off" });

    // Turning the power on again starts from stopped, not from the mode it was in.
    player.power();
    await settle();
    expect(view()).toEqual({ power: true, mode: "stopped" });
    player.dispose();
  });
});
