# MVP vs MVVM vs MVA architecture comparison

Attaches MVP, MVVM, and MVA simultaneously to the exact same untouched domain Model (`Thermostat`) and compares them side by side.

## Problem and design choice

Changing domain behavior while comparing UI wiring obscures the cause of differences. Attach MVP, MVVM, and MVA to one Thermostat instance to compare their wiring. Reusing one Thermostat keeps temperature and mode shared across all panels. MVP drives an imperative Passive View, MVVM exposes a ViewModel Snapshot, and MVA mediates a two-way Adapter. The 19?20?21?C sequence exposes shared state through different wiring.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `mv-patterns` · **Tier**: Showcase · Domain theme · **Topic**: Architecture and performance comparison
- **When to read**: When holding temperature and mode behavior fixed on one Thermostat to compare MVP, MVVM, and MVA UI wiring
- **Keywords**: `#Architecture & benchmarks` `#React & UI binding` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Attaches MVP (Passive View), MVVM (ViewModel), and MVA (Adapter) simultaneously to one shared Thermostat domain Model.
2. **APIs used** — `useModel`, `usePort`, `useConnect`, `subscribe`, `getSnapshot`
3. **Prerequisites** — [Basic: Ports & selective Snapshots (createPort · useSnapshot)](../basic-port-snapshot/), [Basic: Child Model observation (useModel)](../basic-model-hierarchy/)
4. **Run and observe** — Click 'Eco (19°C)' in the MVP panel. All three panels switch together to 19°C cooling. Click '+1°C' in the MVVM panel. All three panels switch together to 20°C holding (idle). Click '+1°C' in the MVA panel. The Adapter mediates the intent and all three panels switch to 21°C heating.
5. **Try changing** — Challenge: Attach a Fahrenheit (°F) MVVM ViewModel to the same `Thermostat` instance and watch all four views stay synchronized.
6. **Related examples** — [Counter](../counter/), [Todo list](../todo-list/), [Subject-Oriented (SOP) document editor](../subject-oriented-editor/)

## What it shows

- One pure domain Model (`Thermostat`) with no presentation text or View knowledge, shared by all three architectures
- **MVP (Passive View)**: `ThermostatPresenter` receives domain updates with [`useConnect`](../../../docs/en/api/useConnect.md) and drives a passive View contract (`view.render`) imperatively inside [`useEffect`](../../../docs/en/api/useEffect.md)
- **MVVM (ViewModel)**: `ThermostatViewModel` observes the domain result with [`useModel`](../../../docs/en/api/useModel.md) and publishes bindable state with [`useSnapshot`](../../../docs/en/api/useSnapshot.md)
- **MVA (Adapter)**: `Thermostat` and `MvaViewChannel` do not know each other at all; `ThermostatAdapter` mediates both directions with [`usePort`](../../../docs/en/api/usePort.md) and `useConnect`

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'MVP vs MVVM vs MVA architecture comparison' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Eco (19°C)' in the MVP panel. All three panels switch together to 19°C cooling.
2. Click '+1°C' in the MVVM panel. All three panels switch together to 20°C holding (idle).
3. Click '+1°C' in the MVA panel. The Adapter mediates the intent and all three panels switch to 21°C heating.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [thermostat.ts](./thermostat.ts) | `Thermostat`. Pure domain Model computing target/ambient temperature and mode. |
| [mvp.ts](./mvp.ts) | `ThermostatPresenter` and the passive View contract `ThermostatPassiveView`. |
| [mvvm.ts](./mvvm.ts) | `ThermostatViewModel`. Observes the domain with `useModel` and publishes a bindable Snapshot. |
| [mva.ts](./mva.ts) | `MvaViewChannel` and `ThermostatAdapter`. Neither the domain nor the view channel references the other. |
| [mv-patterns.ts](./mv-patterns.ts) | Assembly function `createMvPatterns`. Attaches all three patterns to one `Thermostat` and cleans up in reverse order. |
| [mv-patterns-view.tsx](./mv-patterns-view.tsx) | React view showing all three panels side by side. |
| [mv-patterns.test.ts](./mv-patterns.test.ts) | Checks synchronization across all three patterns, bounds, and disposal without React. |
| [mv-patterns-view.test.tsx](./mv-patterns-view.test.tsx) | Checks that clicking buttons in any panel updates all three panels together. |

```text
                        ┌──changed (useConnect)──▶ ThermostatPresenter (MVP) ──render()──▶ Passive View
Thermostat (shared)     ├──result (useModel)─────▶ ThermostatViewModel (MVVM) ─Snapshot─▶ React binding
                        └──changed / step ◀──────▶ ThermostatAdapter (MVA) ◀──useConnect─▶ MvaViewChannel
```

## Usage

```tsx
const mv = createMvPatterns({ initialTarget: 22, initialAmbient: 20 })
root.render(
  <MvPatternsView
    presenter={mv.presenter}
    passiveViewHost={mv.passiveViewHost}
    viewModel={mv.viewModel}
    mvaView={mv.mvaView}
  />,
)
// after unmounting the screen
mv.dispose()
```
