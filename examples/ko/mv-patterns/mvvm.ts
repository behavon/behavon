import Behavon, { type Model, type ModelInstance, type Signal, type SnapshotRootId } from "behavon";
import {
  MAX_TARGET,
  MIN_TARGET,
  type ThermostatInput,
  type ThermostatMode,
  type ThermostatPort,
  type ThermostatState,
} from "./thermostat";

export interface MvvmViewState {
  readonly target: number;
  readonly ambient: number;
  readonly modeLabel: string;
  readonly deltaText: string;
  readonly canRaise: boolean;
  readonly canLower: boolean;
}

export interface ThermostatViewModelPort {
  view: SnapshotRootId<MvvmViewState>;
  raise: Signal;
  lower: Signal;
}

const viewModelPort = Behavon.createPort<ThermostatViewModelPort>({
  view: Behavon.SnapshotType(),
  raise: Behavon.SignalType(),
  lower: Behavon.SignalType(),
});

function modeLabelOf(mode: ThermostatMode): string {
  switch (mode) {
    case "heating":
      return "난방";
    case "cooling":
      return "냉방";
    case "idle":
      return "대기";
  }
}

function deltaTextOf(ambient: number, target: number): string {
  const diff = target - ambient;
  if (diff === 0) return "목표 도달";
  return diff > 0 ? `+${diff}°C 높이는 중` : `${diff}°C 낮추는 중`;
}

/**
 * MVVM ViewModel: observes the domain Model reactively with `useModel`,
 * derives bindable properties, and publishes them as a Snapshot.
 */
export const ThermostatViewModel: Model<
  ModelInstance<ThermostatInput, ThermostatState, ThermostatPort>,
  undefined,
  ThermostatViewModelPort
> = (thermostat) => {
  const viewId = Behavon.useExport(viewModelPort, "view");
  const [state] = Behavon.useModel(thermostat);
  const commands = Behavon.usePort(thermostat);

  const viewState = Behavon.useMemo<MvvmViewState>(
    () => ({
      target: state.target,
      ambient: state.ambient,
      modeLabel: modeLabelOf(state.mode),
      deltaText: deltaTextOf(state.ambient, state.target),
      canRaise: state.target < MAX_TARGET,
      canLower: state.target > MIN_TARGET,
    }),
    [state],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish(viewState), [publish, viewState]);

  const raise = Behavon.useCallback(() => commands.step(1), [commands]);
  Behavon.useSignal(viewModelPort, "raise", raise);
  Behavon.useExport(viewModelPort, "raise");

  const lower = Behavon.useCallback(() => commands.step(-1), [commands]);
  Behavon.useSignal(viewModelPort, "lower", lower);
  Behavon.useExport(viewModelPort, "lower");

  return undefined;
};
