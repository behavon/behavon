import Behavon, { type Model, type Signal } from "behavon";

export const MIN_TARGET = 16;
export const MAX_TARGET = 30;

export type ThermostatMode = "heating" | "cooling" | "idle";

export interface ThermostatState {
  readonly target: number;
  readonly ambient: number;
  readonly mode: ThermostatMode;
}

export interface ThermostatInput {
  readonly initialTarget?: number;
  readonly initialAmbient?: number;
}

export interface ThermostatPort {
  setTarget: Signal<[celsius: number]>;
  step: Signal<[delta: number]>;
  setAmbient: Signal<[celsius: number]>;
  /** Emitted whenever the thermostat state changes. */
  changed: Signal<[state: ThermostatState]>;
}

const thermostatPort = Behavon.createPort<ThermostatPort>({
  setTarget: Behavon.SignalType(),
  step: Behavon.SignalType(),
  setAmbient: Behavon.SignalType(),
  changed: Behavon.SignalType(),
});

function clampTarget(celsius: number): number {
  return Math.min(MAX_TARGET, Math.max(MIN_TARGET, Math.round(celsius)));
}

function modeFor(ambient: number, target: number): ThermostatMode {
  if (ambient < target) return "heating";
  if (ambient > target) return "cooling";
  return "idle";
}

export function initialThermostatState(input: ThermostatInput = {}): ThermostatState {
  const target = clampTarget(input.initialTarget ?? 22);
  const ambient = Math.round(input.initialAmbient ?? 20);
  return { target, ambient, mode: modeFor(ambient, target) };
}

/**
 * Pure domain Model shared untouched by MVP, MVVM, and MVA.
 * Holds no presentation text and knows nothing about any View.
 */
export const Thermostat: Model<ThermostatInput, ThermostatState, ThermostatPort> = (input) => {
  const initial = Behavon.useMemo(() => initialThermostatState(input), [input]);
  const [target, setTargetState] = Behavon.useState(initial.target);
  const [ambient, setAmbientState] = Behavon.useState(initial.ambient);

  const state = Behavon.useMemo<ThermostatState>(
    () => ({ target, ambient, mode: modeFor(ambient, target) }),
    [ambient, target],
  );

  const changedBody = Behavon.useCallback((_next: ThermostatState) => undefined, []);
  const changed = Behavon.useSignal(thermostatPort, "changed", changedBody);
  Behavon.useExport(thermostatPort, "changed");
  Behavon.useEffect(() => {
    changed(state);
  }, [changed, state]);

  const setTarget = Behavon.useCallback((celsius: number) => {
    setTargetState(clampTarget(celsius));
  }, [setTargetState]);
  Behavon.useSignal(thermostatPort, "setTarget", setTarget);
  Behavon.useExport(thermostatPort, "setTarget");

  const step = Behavon.useCallback((delta: number) => {
    setTargetState((current) => clampTarget(current + delta));
  }, [setTargetState]);
  Behavon.useSignal(thermostatPort, "step", step);
  Behavon.useExport(thermostatPort, "step");

  const setAmbient = Behavon.useCallback((celsius: number) => {
    setAmbientState(Math.round(celsius));
  }, [setAmbientState]);
  Behavon.useSignal(thermostatPort, "setAmbient", setAmbient);
  Behavon.useExport(thermostatPort, "setAmbient");

  return state;
};
