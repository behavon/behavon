import Behavon, { type TypedModelRef } from "behavon";
import {
  MvaViewChannel,
  ThermostatAdapter,
  toMvaDisplay,
  type MvaViewScreenPort,
} from "./mva";
import {
  createPassiveViewHost,
  ThermostatPresenter,
  type PassiveViewHost,
  type ThermostatPassiveView,
  type ThermostatPresenterScreenPort,
} from "./mvp";
import { ThermostatViewModel, type ThermostatViewModelPort } from "./mvvm";
import { initialThermostatState, Thermostat, type ThermostatInput } from "./thermostat";

export interface MvPatternsOptions extends ThermostatInput {
  readonly passiveView?: ThermostatPassiveView;
}

/**
 * Creates one shared Thermostat domain Model and attaches MVP, MVVM, and MVA to it simultaneously.
 * `dispose` releases them in reverse creation order.
 */
export function createMvPatterns(options: MvPatternsOptions = {}) {
  const initial = initialThermostatState(options);
  const passiveViewHost = createPassiveViewHost(options.passiveView);

  const thermostat = Behavon.createModel(Thermostat, options);
  const presenter = Behavon.createModel(ThermostatPresenter, {
    initial,
    thermostat,
    view: passiveViewHost,
  });
  const viewModel = Behavon.createModel(ThermostatViewModel, thermostat);
  const mvaView = Behavon.createModel(MvaViewChannel, toMvaDisplay(initial));
  const adapter = Behavon.createModel(ThermostatAdapter, { thermostat, viewChannel: mvaView });

  const screen: {
    readonly presenter: TypedModelRef<ThermostatPresenterScreenPort>;
    readonly viewModel: TypedModelRef<ThermostatViewModelPort>;
    readonly mvaView: TypedModelRef<MvaViewScreenPort>;
  } = { presenter, viewModel, mvaView };

  return {
    ...screen,
    passiveViewHost,
    dispose() {
      adapter.dispose();
      mvaView.dispose();
      viewModel.dispose();
      presenter.dispose();
      thermostat.dispose();
    },
  };
}
