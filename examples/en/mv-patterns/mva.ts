import Behavon, { type Model, type Signal, type Slot, type SnapshotRootId, type TypedModelRef } from "behavon";
import { MAX_TARGET, MIN_TARGET, type ThermostatMode, type ThermostatPort, type ThermostatState } from "./thermostat";

export interface MvaDisplay {
  readonly heading: string;
  readonly detail: string;
  readonly canRaise: boolean;
  readonly canLower: boolean;
}

export interface MvaViewChannelPort {
  display: SnapshotRootId<MvaDisplay>;
  show: Slot<[next: MvaDisplay]>;
  adjust: Signal<[delta: number]>;
}

export type MvaViewScreenPort = Pick<MvaViewChannelPort, "display" | "adjust">;

const viewChannelPort = Behavon.createPort<MvaViewChannelPort>({
  display: Behavon.SnapshotType(),
  show: Behavon.SlotType(),
  adjust: Behavon.SignalType(),
});

/**
 * MVA View channel: knows nothing about Thermostat.
 * It only renders whatever display value arrives on `show` and emits `adjust` intents.
 */
export const MvaViewChannel: Model<MvaDisplay, undefined, MvaViewChannelPort> = (initial) => {
  const displayId = Behavon.useExport(viewChannelPort, "display");
  const [display, setDisplay] = Behavon.useState(initial);
  const [, publish] = Behavon.useSnapshot(displayId);
  Behavon.useEffect(() => publish(display), [display, publish]);

  const show = Behavon.useCallback((next: MvaDisplay) => setDisplay(next), [setDisplay]);
  Behavon.useSlot(viewChannelPort, "show", show);

  const adjustBody = Behavon.useCallback((_delta: number) => undefined, []);
  Behavon.useSignal(viewChannelPort, "adjust", adjustBody);
  Behavon.useExport(viewChannelPort, "adjust");

  return undefined;
};

interface ThermostatAdapterPort {
  fromThermostat: Slot<[state: ThermostatState]>;
  toView: Signal<[display: MvaDisplay]>;
  fromView: Slot<[delta: number]>;
}

const adapterPort = Behavon.createPort<ThermostatAdapterPort>({
  fromThermostat: Behavon.SlotType(),
  toView: Behavon.SignalType(),
  fromView: Behavon.SlotType(),
});

export interface ThermostatAdapterInput {
  readonly thermostat: TypedModelRef<Pick<ThermostatPort, "changed" | "step">>;
  readonly viewChannel: TypedModelRef<Pick<MvaViewChannelPort, "show" | "adjust">>;
}

function formatMode(mode: ThermostatMode): string {
  switch (mode) {
    case "heating":
      return "heat";
    case "cooling":
      return "cool";
    case "idle":
      return "hold";
  }
}

export function toMvaDisplay(state: ThermostatState): MvaDisplay {
  return {
    heading: `Target ${state.target}°C`,
    detail: `Room ${state.ambient}°C (${formatMode(state.mode)})`,
    canRaise: state.target < MAX_TARGET,
    canLower: state.target > MIN_TARGET,
  };
}

/**
 * MVA Adapter (mediating controller): connects Thermostat and MvaViewChannel in both directions
 * so neither side knows the other exists.
 */
export const ThermostatAdapter: Model<ThermostatAdapterInput, undefined, ThermostatAdapterPort> = (input) => {
  const thermostat = Behavon.usePort(input.thermostat);
  const viewChannel = Behavon.usePort(input.viewChannel);

  const toViewBody = Behavon.useCallback((_display: MvaDisplay) => undefined, []);
  const toView = Behavon.useSignal(adapterPort, "toView", toViewBody);
  Behavon.useExport(adapterPort, "toView");
  Behavon.useConnect(toView, viewChannel.show);

  const fromThermostat = Behavon.useCallback((state: ThermostatState) => {
    toView(toMvaDisplay(state));
  }, [toView]);
  const fromThermostatSlot = Behavon.useSlot(adapterPort, "fromThermostat", fromThermostat);
  Behavon.useConnect(thermostat.changed, fromThermostatSlot);

  const fromView = Behavon.useCallback((delta: number) => {
    thermostat.step(delta);
  }, [thermostat]);
  const fromViewSlot = Behavon.useSlot(adapterPort, "fromView", fromView);
  Behavon.useConnect(viewChannel.adjust, fromViewSlot);

  return undefined;
};
