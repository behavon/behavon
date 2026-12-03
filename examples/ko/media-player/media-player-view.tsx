import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { MediaPlayerPort } from "./media-player";

const modes: Readonly<Record<string, string>> = {
  off: "꺼짐",
  stopped: "정지",
  playing: "재생 중",
  paused: "일시정지됨",
};

/** The play button is one command; its name says what it will do in the current mode. */
function playLabel(mode: string): string {
  if (mode === "playing") return "일시정지";
  if (mode === "paused") return "이어서 재생";
  return "재생";
}

export function MediaPlayerView({ player }: { readonly player: TypedModelRef<MediaPlayerPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(player.view), Behavon.getSnapshot(player.view));
  if (view === undefined) return null;
  return (
    <section>
      <output>{modes[view.mode] ?? view.mode}</output>
      <button type="button" onClick={() => player.power()}>{view.power ? "전원 끄기" : "전원 켜기"}</button>
      <button type="button" disabled={!view.power} onClick={() => player.playPause()}>{playLabel(view.mode)}</button>
      {/* Stopping a stopped player matches no rule. */}
      <button type="button" disabled={!view.power || view.mode === "stopped"} onClick={() => player.stop()}>정지하기</button>
    </section>
  );
}
