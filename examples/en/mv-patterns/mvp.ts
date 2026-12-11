import Behavon, { type Model, type Signal, type Slot, type TypedModelRef } from "behavon";
import { MAX_TARGET, MIN_TARGET, type ThermostatMode, type ThermostatPort, type ThermostatState } from "./thermostat";

export interface MvpDisplay {
  readonly targetText: string;
  readonly statusText: string;
  readonly canRaise: boolean;
  readonly canLower: boolean;
}

/** Passive View contract driven imperatively by the Presenter. */
export interface ThermostatPassiveView {
  render(display: MvpDisplay): void;
}

/** Small bridge so an imperative Passive View can attach to a React component after creation. */
export interface PassiveViewHost extends ThermostatPassiveView {
  current(): MvpDisplay | undefined;
  attach(listener: (display: MvpDisplay) => void): () => void;
}

export function createPassiveViewHost(forward?: ThermostatPassiveView): PassiveViewHost {
  let latest: MvpDisplay | undefined;
  let subscriber: ((display: MvpDisplay) => void) | undefined;
  return {
    render(display) {
      latest = display;
      forward?.render(display);
      subscriber?.(display);
    },
    current() {
      return latest;
    },
    attach(listener) {
      subscriber = listener;
      if (latest !== undefined) listener(latest);
      return () => {
        if (subscriber === listener) subscriber = undefined;
      };
    },
  };
}

export interface ThermostatPresenterPort {
  onThermostatChanged: Slot<[state: ThermostatState]>;
  onRaise: Signal;
  onLower: Signal;
  onEcoPreset: Signal;
}

export type ThermostatPresenterScreenPort = Pick<ThermostatPresenterPort, "onRaise" | "onLower" | "onEcoPreset">;

const presenterPort = Behavon.createPort<ThermostatPresenterPort>({
  onThermostatChanged: Behavon.SlotType(),
  onRaise: Behavon.SignalType(),
  onLower: Behavon.SignalType(),
  onEcoPreset: Behavon.SignalType(),
});

export interface ThermostatPresenterInput {
  readonly initial: ThermostatState;
  readonly thermostat: TypedModelRef<Pick<ThermostatPort, "changed" | "step" | "setTarget">>;
  readonly view: ThermostatPassiveView;
}

function formatMode(mode: ThermostatMode): string {
  switch (mode) {
    case "heating":
      return "Heating";
    case "cooling":
      return "Cooling";
    case "idle":
      return "Holding";
  }
}

function toDisplay(state: ThermostatState): MvpDisplay {
  return {
    targetText: `${state.target}°C`,
    statusText: `Room ${state.ambient}°C · ${formatMode(state.mode)}`,
    canRaise: state.target < MAX_TARGET,
    canLower: state.target > MIN_TARGET,
  };
}

/**
 * MVP Presenter: receives domain updates through a Slot, formats display values,
 * and pushes them imperatively to the Passive View contract.
 */
export const ThermostatPresenter: Model<ThermostatPresenterInput, undefined, ThermostatPresenterPort> = (input) => {
  const { view } = input;
  const thermostat = Behavon.usePort(input.thermostat);
  const [state, setState] = Behavon.useState(input.initial);

  const onThermostatChanged = Behavon.useCallback((next: ThermostatState) => setState(next), [setState]);
  const slot = Behavon.useSlot(presenterPort, "onThermostatChanged", onThermostatChanged);
  Behavon.useConnect(thermostat.changed, slot);

  const display = Behavon.useMemo(() => toDisplay(state), [state]);
  Behavon.useEffect(() => {
    view.render(display);
  }, [display, view]);

  const onRaise = Behavon.useCallback(() => thermostat.step(1), [thermostat]);
  Behavon.useSignal(presenterPort, "onRaise", onRaise);
  Behavon.useExport(presenterPort, "onRaise");

  const onLower = Behavon.useCallback(() => thermostat.step(-1), [thermostat]);
  Behavon.useSignal(presenterPort, "onLower", onLower);
  Behavon.useExport(presenterPort, "onLower");

  const onEcoPreset = Behavon.useCallback(() => thermostat.setTarget(19), [thermostat]);
  Behavon.useSignal(presenterPort, "onEcoPreset", onEcoPreset);
  Behavon.useExport(presenterPort, "onEcoPreset");

  return undefined;
};
