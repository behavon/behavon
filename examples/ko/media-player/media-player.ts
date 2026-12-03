import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, crl, rl, term, v } from "behavon";

export interface MediaPlayerView {
  readonly power: boolean;
  /** "stopped", "playing", or "paused" while the power is on. "off" otherwise. */
  readonly mode: string;
}

export interface MediaPlayerPort {
  view: SnapshotRootId<MediaPlayerView>;
  power: Signal;
  playPause: Signal;
  stop: Signal;
}

const mediaPlayerPort = Behavon.createPort<MediaPlayerPort>({
  view: Behavon.SnapshotType(),
  power: Behavon.SignalType(),
  playPause: Behavon.SignalType(),
  stop: Behavon.SignalType(),
});

// The state is "off" or on(mode): the mode exists only inside "on".
const PlayerMachine = Behavon.createMachine({
  name: "MEDIA-PLAYER",
  initial: "off",
  rules: [
    rl("power-on", "off", term("on", "stopped")),
    // One rule turns the power off from every mode.
    rl("power-off", term("on", v("Mode")), "off"),
    // These rules name only the mode. They are applied to the mode inside on(...), so they never match "off".
    rl("play", "stopped", "playing"),
    rl("pause", "playing", "paused"),
    rl("resume", "paused", "playing"),
    crl("stop", term("on", v("Mode")), term("on", "stopped"), (bindings) => bindings.get("Mode") !== "stopped"),
  ],
});

function modeOf(state: Term): string {
  if (typeof state === "object" && state !== null && "args" in state) return String(state.args[0]);
  return "off";
}

/** A player whose modes live inside the "on" state. */
export const MediaPlayer: Model<undefined, undefined, MediaPlayerPort> = () => {
  const viewId = Behavon.useExport(mediaPlayerPort, "view");
  const [state, machine] = Behavon.useMachine(PlayerMachine, undefined);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ power: state.term !== "off", mode: modeOf(state.term) });
  }, [state, publish]);

  const power = Behavon.useCallback(() => {
    if (machine.apply("power-on").status === "stuck") machine.apply("power-off");
  }, [machine]);
  Behavon.useSignal(mediaPlayerPort, "power", power);
  Behavon.useExport(mediaPlayerPort, "power");

  // One button: whichever of the three rules matches the current mode is applied.
  const playPause = Behavon.useCallback(() => {
    for (const label of ["play", "pause", "resume"]) {
      if (machine.apply(label).status === "applied") break;
    }
  }, [machine]);
  Behavon.useSignal(mediaPlayerPort, "playPause", playPause);
  Behavon.useExport(mediaPlayerPort, "playPause");

  const stop = Behavon.useCallback(() => {
    machine.apply("stop");
  }, [machine]);
  Behavon.useSignal(mediaPlayerPort, "stop", stop);
  Behavon.useExport(mediaPlayerPort, "stop");

  return undefined;
};
