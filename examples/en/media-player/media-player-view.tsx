import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { MediaPlayerPort } from "./media-player";

const modes: Readonly<Record<string, string>> = {
  off: "Off",
  stopped: "Stopped",
  playing: "Playing",
  paused: "Paused",
};

/** The play button is one command; its name says what it will do in the current mode. */
function playLabel(mode: string): string {
  if (mode === "playing") return "Pause";
  if (mode === "paused") return "Resume";
  return "Play";
}

export function MediaPlayerView({ player }: { readonly player: TypedModelRef<MediaPlayerPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(player.view), Behavon.getSnapshot(player.view));
  if (view === undefined) return null;
  return (
    <section>
      <output>{modes[view.mode] ?? view.mode}</output>
      <button type="button" onClick={() => player.power()}>{view.power ? "Power off" : "Power on"}</button>
      <button type="button" disabled={!view.power} onClick={() => player.playPause()}>{playLabel(view.mode)}</button>
      {/* Stopping a stopped player matches no rule. */}
      <button type="button" disabled={!view.power || view.mode === "stopped"} onClick={() => player.stop()}>Stop</button>
    </section>
  );
}
