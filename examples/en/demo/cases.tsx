import { MobilityScreen } from "../../mobility-analytics-screen";
import { getExamplePurpose, type ExamplePurpose } from "../../example-purpose";
import { SelectionTotals } from "../../selection-totals";
import { TotalsScreen } from "../../selection-totals-screen";
import { SelectionLab } from "../../selection-lab";
import { LabScreen } from "../../selection-lab-screen";
import { ObservatoryScreen } from "../../selection-observatory-screen";
import { Lines, SelectionDemo } from "../basic-selection/demo";
import { HeartbeatDemo } from "../basic-heartbeat/demo";
import { DeadlineDemo } from "../basic-deadline/demo";
import type { ReactElement } from "react";
import Behavon, { term } from "behavon";
import { BankView } from "../bank-transfer/bank-view";
import { createBank } from "../bank-transfer/bank";
import { createLibrary } from "../library-circulation/library";
import { LibraryView } from "../library-circulation/library-view";
import { Counter } from "../counter/counter";
import { CounterView } from "../counter/counter-view";
import { OrdersReport } from "../db-session/orders-report";
import { OrdersReportView } from "../db-session/orders-report-view";
import { MarketView } from "../market-simulation/market-view";
import { defaultScenario } from "../market-simulation/scenario";
import { createSimulation } from "../market-simulation/simulation";
import { createQuoteRequest } from "../quote-request/quote-board";
import { QuoteView } from "../quote-request/quote-view";
import { Search } from "../search/search";
import { SearchView } from "../search/search-view";
import { createTeamBoard } from "../team-board/board";
import { BoardView } from "../team-board/board-view";
import { createFakeTransport } from "../team-board/fake-transport";
import { createMvPatterns } from "../mv-patterns/mv-patterns";
import { MvPatternsView } from "../mv-patterns/mv-patterns-view";
import { EcsExample } from "../ecs";
import { EcsVerificationPanel } from "../ecs-verification/compare-view";
import { createTodoList } from "../todo-list/todo-app";
import { TodoView } from "../todo-list/todo-view";
import { UploadQueue } from "../upload-queue/upload-queue";
import { UploadQueueView } from "../upload-queue/upload-queue-view";
import { Simplifier, and, not, or } from "../boolean-simplifier/simplifier";
import { SimplifierView } from "../boolean-simplifier/simplifier-view";
import { Elevator } from "../elevator/elevator";
import { ElevatorView } from "../elevator/elevator-view";
import { Family } from "../forward-chaining/family";
import { FamilyView } from "../forward-chaining/family-view";
import { createGrid as createEventsGrid } from "../grid-events/wiring";
import { GridView as EventsGridView } from "../grid-events/grid-view";
import { createGrid as createRollupGrid } from "../grid-rollup/grid";
import { GridView as RollupGridView } from "../grid-rollup/grid-view";
import { Lambda, app, lam, ref } from "../lambda-calculus/lambda";
import { LambdaView } from "../lambda-calculus/lambda-view";
import { Kitchen } from "../linear-logic-kitchen/kitchen";
import { KitchenView } from "../linear-logic-kitchen/kitchen-view";
import { MediaPlayer } from "../media-player/media-player";
import { MediaPlayerView } from "../media-player/media-player-view";
import { Arithmetic } from "../peano-arithmetic/arithmetic";
import { ArithmeticView } from "../peano-arithmetic/arithmetic-view";
import { Order } from "../reflective-order/order";
import { OrderPanel } from "../reflective-order/order-view";
import { Policy } from "../reflective-order/policy";
import { TrafficLight } from "../traffic-light/traffic-light";
import { TrafficLightView } from "../traffic-light/traffic-light-view";
import { Turnstile } from "../turnstile/turnstile";
import { TurnstileView } from "../turnstile/turnstile-view";
import { VendingMachine } from "../vending-machine/vending-machine";
import { VendingMachineView } from "../vending-machine/vending-machine-view";
import { RuleCompilerModel } from "../rule-compiler/compiler";
import { RuleCompilerPanel } from "../rule-compiler/compiler-view";
import { InterpreterDemo } from "../reflective-interpreter/interpreter";
import { InterpreterPanel } from "../reflective-interpreter/interpreter-view";
import { StrategyDemo } from "../strategy-language/strategy";
import { StrategyPanel } from "../strategy-language/strategy-view";
import { ReflectiveWorkflow } from "../reflective-workflow/workflow";
import { WorkflowPanel } from "../reflective-workflow/workflow-view";
import { StoryDesigner } from "../constraint-story-designer/story";
import { StoryDesignerPanel } from "../constraint-story-designer/story-view";
import { LolliRecipeDemo } from "../lolli-interpreter/lolli";
import { LolliRecipePanel } from "../lolli-interpreter/lolli-view";
import { LolliVerificationDemo, PROPERTY_CASES } from "../lolli-verification/verification";
import { LOLLI_PROPERTIES } from "../../ko/lolli-interpreter/properties";
import { LolliVerificationPanel } from "../lolli-verification/verification-view";
import { createApplication } from "../api-server/application";
import { ApiServerView } from "../api-server/api-server-view";
import { Chat } from "../chat/chat";
import { ChatView } from "../chat/chat-view";
import { Account as RoleAccount, BankContext } from "../role-oriented-bank/bank";
import { RoleBankView } from "../role-oriented-bank/bank-view";
import { createFullDocument } from "../subject-oriented-editor/document";
import { DocumentEditorPanel } from "../subject-oriented-editor/document-view";
import { BasicState } from "../basic-state/basic-state";
import { BasicStateScreen } from "../basic-state/basic-state-view";
import { BasicReducer } from "../basic-reducer/basic-reducer";
import { BasicReducerScreen } from "../basic-reducer/basic-reducer-view";
import { BasicMemo } from "../basic-memo/basic-memo";
import { BasicMemoScreen } from "../basic-memo/basic-memo-view";
import { BasicMutable } from "../basic-mutable/basic-mutable";
import { BasicMutableScreen } from "../basic-mutable/basic-mutable-view";
import { BasicPortSnapshot } from "../basic-port-snapshot/basic-port-snapshot";
import { BasicPortSnapshotScreen } from "../basic-port-snapshot/basic-port-snapshot-view";
import { BasicExternalStore, createPreferenceStore } from "../basic-external-store/basic-external-store";
import { BasicExternalStoreScreen } from "../basic-external-store/basic-external-store-view";
import { createPriceCalculator } from "../basic-model-hierarchy/basic-model-hierarchy";
import { BasicModelHierarchyView } from "../basic-model-hierarchy/basic-model-hierarchy-view";
import { BasicArrayGrid } from "../basic-array-state/basic-array-state";
import { BasicArrayStateView } from "../basic-array-state/basic-array-state-view";
import { UnsafeFloatBuffer } from "../basic-array-unsafe/basic-array-unsafe";
import { BasicArrayUnsafeView } from "../basic-array-unsafe/basic-array-unsafe-view";
import { createConnectedPair } from "../basic-connect/basic-connect";
import { BasicConnectView } from "../basic-connect/basic-connect-view";
import { ChannelEffect } from "../basic-effect/basic-effect";
import { BasicEffectView } from "../basic-effect/basic-effect-view";
import { BasicResourceDemo, createManualResourceHarness } from "../basic-resource/basic-resource";
import { BasicResourceView } from "../basic-resource/basic-resource-view";
import { BasicFutureLatest, createManualFutureDriver } from "../basic-future-latest/basic-future-latest";
import { BasicFutureLatestView } from "../basic-future-latest/basic-future-latest-view";
import { BasicFutureSerial, createManualSerialDriver } from "../basic-future-serial/basic-future-serial";
import { BasicFutureSerialView } from "../basic-future-serial/basic-future-serial-view";
import { BasicTransaction } from "../basic-transaction/basic-transaction";
import { BasicTransactionView } from "../basic-transaction/basic-transaction-view";
import { createTransfer } from "../basic-transaction-atomic/basic-transaction-atomic";
import { AtomicTransferView } from "../basic-transaction-atomic/basic-transaction-atomic-view";
import { BasicMachine } from "../basic-machine/basic-machine";
import { BasicMachineView } from "../basic-machine/basic-machine-view";
import { GreetingTarget, MetaSupervisor } from "../basic-machine-meta/basic-machine-meta";
import { BasicMachineMetaView } from "../basic-machine-meta/basic-machine-meta-view";
import { BasicInspector, createInspectorDriver } from "../basic-inspector/basic-inspector";
import { BasicInspectorView } from "../basic-inspector/basic-inspector-view";
import {
  CASE_CATALOG_BY_ID,
  type ExampleEnvironment,
  type ExampleTagId,
  type ExampleTier,
} from "../../catalog";
import {
  createDemoChatSocketFactory,
  databaseDriver,
  priceSource,
  searchApi,
  uploadApi,
} from "./browser-services";

/** A running case: the screen to render and how to release its Models. */
export interface DemoInstance {
  readonly element: ReactElement;
  dispose(): void;
}

/** What the demo shows above the screen of a case. */
export interface DemoGuide {
  /** What the case is. */
  readonly summary: string;
  /** Things to try, in order. */
  readonly steps: readonly string[];
  /** Why it behaves that way: a line of the case's source and what it does. */
  readonly why: readonly { readonly code: string; readonly text: string }[];
}

export interface DemoCase {
  readonly purpose: ExamplePurpose;
  readonly id: string;
  readonly label: string;
  readonly optionLabel: string;
  readonly whenToRead: string;
  readonly tags: readonly ExampleTagId[];
  readonly entryFiles: readonly string[];
  readonly tier: ExampleTier;
  readonly topic: string;
  readonly apis: readonly string[];
  readonly prerequisites: readonly string[];
  readonly related: readonly string[];
  readonly tryChanging: string;
  readonly environment: ExampleEnvironment;
  readonly guide: DemoGuide;
  create(): DemoInstance;
}

interface RawDemoCase {
  readonly id: string;
  readonly guide: DemoGuide;
  create(): DemoInstance;
}

function enrichCase(raw: RawDemoCase): DemoCase {
  const meta = CASE_CATALOG_BY_ID.get(raw.id);
  if (meta === undefined) {
    throw new Error(`Missing CASE_CATALOG entry for demo case '${raw.id}'`);
  }
  const title = meta.title.en;
  return {
    id: raw.id,
    purpose: getExamplePurpose(raw.id),
    guide: raw.guide,
    create: raw.create,
    label: title,
    optionLabel: `${raw.id} · ${title}`,
    whenToRead: meta.whenToRead.en,
    tags: meta.tags,
    entryFiles: meta.entryFiles.en,
    tier: meta.tier,
    topic: meta.topic.en,
    apis: meta.apis,
    prerequisites: meta.prerequisites,
    related: meta.related,
    tryChanging: meta.tryChanging.en,
    environment: meta.environment,
  };
}

const rawDemoCases: readonly RawDemoCase[] = [
  {
    id: "mobility-analytics",
    guide: {
      summary: "Explore linked charts and aggregates with zone, time and distance filters on synthetic trips. Zones are 0–15; zone 15 is the airport.",
      steps: ["Keep the default 100,000 rows and select 'Prepare data': the unfiltered trip count becomes 100,000 after preparation.", "Select 07–10 to restrict the time range, then 'Reset filters': the full 0–24 hour range and 100,000 trips return. Zone and distance filters also reset.", "Select 'Compare engines': inspect each engine's check and samples, plus the requested and actual paths and fallback reasons. Successful runs compare all 458 statistics against JS; an unsupported engine reports an error, not a speed result. Timings depend on the device."],
      why: [{ code: "export function MobilityScreen(", text: "Both cases share the screen and analysis path; the benchmark prop selects the comparison view. useSelection binds chart targets inside mobility-charts.tsx." }],
    },
    create() {
      return { element: <MobilityScreen lang="en" benchmark={false} />, dispose() {} };
    },
  },
  {
    id: "analytics-benchmark",
    guide: {
      summary: "Compare requested and actual JS, WASM SIMD, WebGPU and auto paths, fallback reasons and observed timings using the dashboard's synthetic data and query.",
      steps: ["Keep the default 100,000 rows and select 'Prepare data': the unfiltered trip count becomes 100,000 after preparation.", "Select 07–10 to restrict the time range, then 'Reset filters': the full 0–24 hour range and 100,000 trips return. Zone and distance filters also reset.", "Select 'Compare engines': inspect each engine's check and samples, plus the requested and actual paths and fallback reasons. Successful runs compare all 458 statistics against JS; an unsupported engine reports an error, not a speed result. Timings depend on the device."],
      why: [{ code: "export function MobilityScreen(", text: "Both cases share the screen and analysis path; the benchmark prop selects the comparison view. useSelection binds chart targets inside mobility-charts.tsx." }],
    },
    create() {
      return { element: <MobilityScreen lang="en" benchmark={true} />, dispose() {} };
    },
  },
  {
    id: "basic-state",
    guide: {
      summary: "Observe initial state reading, functional increments, changing the step size and restarting, and direct-value vs functional batching.",
      steps: [
        "Click 'Increment once' to advance from the initial 0 to 1.",
        "Click 'Set step to 2 and restart', then click 'Increment once' to get 2.",
        "Click 'Reset' (count 0, step 1), then 'Direct value twice': count 1. Reset again before 'Functional twice': count 2. Each comparison starts from 0.",
      ],
      why: [
        {
          code: "setCount((n) => n + step);",
          text: "A functional update receives the pending value after earlier updates in the batch, whereas a direct value replaces it with the snapshot read at call time.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicState, 0);
      return { element: <BasicStateScreen model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-reducer",
    guide: {
      summary: "Handles deposits, withdrawals, and overdraft refusals through explicit actions and a lazy initializer function.",
      steps: [
        "Click 'Deposit 10' to bring the balance to 20.",
        "Click 'Withdraw 5' to bring the balance to 15.",
        "Click 'Withdraw 20' to trigger an overdraft refusal and verify the balance stays at 15.",
      ],
      why: [
        {
          code: "const [state, dispatch] = Behavon.useReducer(ledgerReducer, startingBalance, initLedgerState);",
          text: "The third initializer argument builds the initial state once, and every transition goes through an action passed to dispatch.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicReducer, 10);
      return { element: <BasicReducerScreen model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-memo",
    guide: {
      summary: "Recomputes the filtered list only when the query dependency changes, preserving array reference identity across unrelated state updates.",
      steps: [
        "Click \"Filter 'ap'\": the list becomes apple, apricot and the list revision count increases once.",
        "Click 'Change unrelated state' several times and verify the list revision count does not increase.",
        "Click \"Filter 'be'\": only berry remains and the list revision count increases once more.",
      ],
      why: [
        {
          code: "return catalog.filter((item) => item.toLowerCase().includes(normalized));",
          text: "useMemo runs the filter factory only when catalog or query changes, returning the exact previous array reference otherwise.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicMemo, ["apple", "apricot", "berry", "melon"]);
      return { element: <BasicMemoScreen model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-selection",
    guide: {
      summary: "Match SVG circles by key and matrix cells by position within each row.",
      steps: [
        "Click A, B → Publish → B, C → Publish. A disappears and B moves.",
        "Click C, B and publish. B moves to second place with value 25.",
        "Change cells empties row two and appends 7 to the last row. Restore matrix returns to the 4×4 table.",
      ],
      why: [{ code: "tool.document.selectAll().data(rows, row => row.id)\n.join(enter => enter.append(() => new Circle()))", text: "B keeps its identity." }],
    },
    create() {
      const model = Behavon.createModel(Lines, undefined);
      return { element: <SelectionDemo model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-mutable",
    guide: {
      summary: "Accumulates entries inside a mutable handle without scheduling re-evaluations, then flushes them to the screen on demand.",
      steps: [
        "Click 'Record to buffer (no re-eval)' twice. The visible list does not re-render yet.",
        "Click 'Flush to screen (re-eval)' to publish both buffered entries at once.",
        "Click 'Reset' to clear both the buffer and the screen.",
      ],
      why: [
        {
          code: "const draftLog = Behavon.useMutable<readonly string[]>([]);",
          text: "Calling set on useMutable updates the stored value immediately without scheduling a Model re-evaluation.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicMutable, undefined);
      return { element: <BasicMutableScreen model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-port-snapshot",
    guide: {
      summary: "Declares a public Port, publishes individual child Snapshot paths selectively, and inspects endpoints via getInterface.",
      steps: [
        "Click 'Update header only' and verify only the header subscriber updates while the body subscriber stays untouched.",
        "Click 'Update body only' and verify only the body subscriber updates.",
        "Check the getInterface output showing the registered Signal endpoints on the Model.",
      ],
      why: [
        {
          code: "publishView(viewId.header, header);",
          text: "Publishing to a child Snapshot identity notifies only subscribers of that child path (and the root), leaving sibling subscribers idle.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicPortSnapshot, { header: "Notice", body: "Initial body" });
      return { element: <BasicPortSnapshotScreen model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-external-store",
    guide: {
      summary: "Subscribes a Model to a plain JavaScript store outside Behavon, re-evaluating automatically on external changes and cleaning up on dispose.",
      steps: [
        "Click 'External store: Fahrenheit (F)' to switch units outside the Model and watch 20°C become 68°F.",
        "Click '+5°C' to combine internal Model state with the external unit for 77°F.",
        "Click 'External store: Celsius (C)' and 'Reset temperature' to return to 20°C.",
      ],
      why: [
        {
          code: "const unit = Behavon.useSyncExternalStore(store.subscribe, store.getSnapshot);",
          text: "External store notifications schedule a Model re-evaluation with the latest snapshot, and dispose() unsubscribes automatically.",
        },
      ],
    },
    create() {
      const store = createPreferenceStore("C");
      const model = Behavon.createModel(BasicExternalStore, store);
      return {
        element: <BasicExternalStoreScreen model={model} store={store} />,
        dispose: () => model.dispose(),
      };
    },
  },
  {
    id: "basic-model-hierarchy",
    guide: {
      summary: "A parent Model observes a child tax-rate Model's output and updates the child's input via useModel.",
      steps: [
        "Click 'Base price +50': base price 150 at 10% gives total 165.",
        "Click 'Base rate 20%': the child receives 20 and the parent total becomes 180.",
        "Click 'Surcharge +1%': the child effective rate becomes 21 and the parent total becomes 181.5.",
      ],
      why: [
        {
          code: "const [effectiveRate, setChildRate] = Behavon.useModel(taxRateModel);",
          text: "Whenever the observed child Model commits a new output value, the observing parent Model automatically re-evaluates.",
        },
      ],
    },
    create() {
      const pair = createPriceCalculator(10);
      return {
        element: <BasicModelHierarchyView calculator={pair.calculator} taxRate={pair.taxRate} />,
        dispose: pair.dispose,
      };
    },
  },
  {
    id: "basic-array-state",
    guide: {
      summary: "Updates individual 2D array cells or appends rows while inspecting dirty.indices() and dirty.lengthChanged().",
      steps: [
        "Click '(0, 1) +1' to see only row 0 reported in dirty.indices() with lengthChanged: false.",
        "Click 'Append row' to see the new row index and lengthChanged: true.",
        "Click 'Touch note' to confirm an unrelated state re-evaluation leaves dirty empty.",
      ],
      why: [
        {
          code: "const [grid, setAt, dirty] = Behavon.useArrayState<GridRows>(INITIAL_GRID);",
          text: "Only paths modified via setAt appear in dirty, while untouched sibling row arrays keep their previous references.",
        },
      ],
    },
    create() {
      const gridModel = Behavon.createModel(BasicArrayGrid, undefined);
      return { element: <BasicArrayStateView gridModel={gridModel} />, dispose: () => gridModel.dispose() };
    },
  },
  {
    id: "basic-array-unsafe",
    guide: {
      summary: "Mutates a Float32Array buffer in place without copying and controls change notifications explicitly with dirty.mark and dirty.unmark.",
      steps: [
        "Click 'Slot 1 +5 (mark)' to mutate index 1 in place and publish index 1 via dirty.",
        "Click 'Slot 3 +10 (mark)' to mutate and publish index 3.",
        "Click 'Restore slot 1 & unmark' to see unmark cancel a marked path in the same batch.",
      ],
      why: [
        {
          code: "setAt.unsafe(({ array, dirty }) => {",
          text: "Because in-place mutation preserves the array reference, downstream hooks depend on [dirty, values] and explicit dirty.mark calls.",
        },
      ],
    },
    create() {
      const buffer = Behavon.createModel(UnsafeFloatBuffer, undefined);
      return { element: <BasicArrayUnsafeView buffer={buffer} />, dispose: () => buffer.dispose() };
    },
  },
  {
    id: "basic-connect",
    guide: {
      summary: "Receive each ping through a Slot and a private callback. Disconnecting stops only the Slot.",
      steps: [
        "Click 'Send ping' to deliver a Signal from the sender into the receiver's Slot list.",
        "Sever the connection and send another ping. The Slot list stays at ping-1 while the useListen count rises from 1 to 2.",
        "Click 'Start over' to re-create a fresh connected pair.",
      ],
      why: [
        {
          code: "Behavon.useListen(src.ping, countPing);",
          text: "Receive each ping through a Slot and a private callback. Disconnecting stops only the Slot.",
        },
        {
          code: "const disconnect = Behavon.useConnect(src.ping, dst.onPing);",
          text: "useConnect cleans up automatically on owner disposal and also returns an imperative disconnect handle for manual severing.",
        },
      ],
    },
    create() {
      const pair = createConnectedPair();
      return {
        element: <BasicConnectView sender={pair.sender} receiver={pair.receiver} wiring={pair.wiring} />,
        dispose: pair.dispose,
      };
    },
  },
  {
    id: "basic-heartbeat",
    guide: { summary: "Start to see both observers receive the same sequence. Stop to freeze both counters.", steps: ["Press Start and wait one second: 1 / 1. Press Stop before the next tick; both values stay 1 / 1 even after four seconds.", "Press Start again: after one second it is 1 / 1, after two seconds 2 / 2. Restart begins a new sequence at 1."],
      why: [{ code: "Behavon.useListen(source.tick, receive)", text: "Start to see both observers receive the same sequence. Stop to freeze both counters." }] },
    create() { return { element: <HeartbeatDemo />, dispose() {} }; },
  },
  {
    id: "basic-deadline",
    guide: { summary: "Approve within three seconds of requesting payment to cancel expiration.", steps: ["Press Request, then Approve within three seconds: Approved remains visible past the original deadline.", "Press Request, wait two seconds, then Request again. One second later it is still Pending; three seconds after the second request it becomes Expired. The second request replaces the first deadline."],
      why: [{ code: "Behavon.useListen(source.expired, receive)", text: "Approve within three seconds of requesting payment to cancel expiration." }] },
    create() { return { element: <DeadlineDemo />, dispose() {} }; },
  },
  {
    id: "basic-effect",
    guide: {
      summary: "Shows post-commit setup and dependency-driven cleanup order, skipping re-runs when unrelated state changes.",
      steps: [
        "On load, the lifecycle log starts with 'connect:general'.",
        "Click 'Channel: alerts' to see 'disconnect:general' followed immediately by 'connect:alerts'.",
        "Click 'Local count +1' to verify changing state outside the Effect's dependencies does not re-run the Effect.",
      ],
      why: [
        {
          code: "log.push(`disconnect:${channelName}`);",
          text: "The cleanup function returned by useEffect runs right before the next setup on dependency change, and once more on dispose().",
        },
      ],
    },
    create() {
      const channel = Behavon.createModel(ChannelEffect, { initialChannel: "general", log: [] });
      return { element: <BasicEffectView channel={channel} />, dispose: () => channel.dispose() };
    },
  },
  {
    id: "basic-resource",
    guide: {
      summary: "Steps deterministically through resource open, action execution, graceful close (waiting for actions), and force abort.",
      steps: [
        "Click 'Start open' then 'Finish open' to transition into the open phase.",
        "Click 'Start action', then 'Graceful close', then 'Finish action' and 'Finish close' to watch close wait for the running action.",
        "Open again, click 'Start action', then click 'Force abort' to drop immediately and reject the action with ResourceActionSupersededError.",
      ],
      why: [
        {
          code: "const [snapshot, session] = Behavon.useResource(SteppedSession, harness);",
          text: "Graceful close waits for active resource actions to settle, whereas abort closes immediately and supersedes in-flight actions.",
        },
      ],
    },
    create() {
      const harness = createManualResourceHarness();
      const resourceDemo = Behavon.createModel(BasicResourceDemo, harness);
      return { element: <BasicResourceView resourceDemo={resourceDemo} />, dispose: () => resourceDemo.dispose() };
    },
  },
  {
    id: "basic-future-latest",
    guide: {
      summary: "Control completion order manually: request A then B, finish B then A, and verify the displayed result stays B.",
      steps: [
        "Click 'Request A' then 'Request B' to supersede and abort A.",
        "Click 'Resolve B' followed by 'Resolve A' and verify the final result remains B#2.",
        "Click 'Reject cancelled run late' to confirm late errors from cancelled runs are routed to futureDiagnostics without altering state.",
      ],
      why: [
        {
          code: `{ concurrency: "latest" },`,
          text: "Starting a newer run immediately aborts the previous AbortSignal and prevents stale completions or errors from overwriting state.",
        },
      ],
    },
    create() {
      const driver = createManualFutureDriver();
      const model = Behavon.createModel(BasicFutureLatest, driver);
      return { element: <BasicFutureLatestView model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-future-serial",
    guide: {
      summary: "Enqueue B while A is running and verify B's factory function does not start until A completes.",
      steps: [
        "Click 'Enqueue A' then 'Enqueue B' and confirm started lists only A#1 while B#2 waits in queued.",
        "Click 'Resolve A' to watch A#1 finish and B#2 start immediately.",
        "Click 'Resolve B' to complete both runs in strict FIFO order.",
      ],
      why: [
        {
          code: `{ concurrency: "serial" },`,
          text: "Queued runs wait for the active run to settle, guaranteeing their factories never overlap.",
        },
      ],
    },
    create() {
      const driver = createManualSerialDriver();
      const model = Behavon.createModel(BasicFutureSerial, driver);
      return { element: <BasicFutureSerialView model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-transaction",
    guide: {
      summary: "Locks two labeled states in one synchronous transaction to commit atomically, roll back on failure, and Undo/Redo committed steps.",
      steps: [
        "Click 'Move 30 (commit)' to update left to 70 and right to 30 together and record one history entry.",
        "Click 'Try move 200 (rollback — insufficient)' to trigger rollback and confirm both balances stay 70 and 30.",
        "Click 'Undo' and 'Redo' to revert and reapply the committed transaction atomically.",
      ],
      why: [
        {
          code: "Behavon.transaction.rollback(txId);",
          text: "Rolling back discards every staged set inside the transaction and leaves history untouched.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicTransaction, 100);
      return { element: <BasicTransactionView model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-transaction-atomic",
    guide: {
      summary: "A coordinator uses both accounts’ replies to commit or roll back a transfer without locking any states of its own.",
      steps: [
        "Click 'Transfer 30' to change the balances from 100 and 0 to 70 and 30.",
        "Click 'Transfer 200'. The deposit returns true, but the withdrawal returns false, so both balances stay at 70 and 30.",
      ],
      why: [
        {
          code: "let ok = false;",
          text: "Without a reply, ok stays false. A joined deposit returns true when its body succeeds. An outer false still discards that deposit.",
        },
      ],
    },
    create() {
      const model = createTransfer();
      return { element: <AtomicTransferView model={model} />, dispose: model.dispose };
    },
  },
  {
    id: "basic-machine",
    guide: {
      summary: "Drives a credit gate using unconditional (rl) and conditional (crl) rules while recording transitions in machine.trace.",
      steps: [
        "Click 'Add credit (apply)' once, then 'Try open gate (apply open-gate)' — 1 credit is not enough so the gate stays closed.",
        "Click 'Add credit (apply)' a second time, then 'Try open gate (apply open-gate)' to satisfy credits >= 2 and open the gate.",
        "Click 'Pass gate (apply pass)' and inspect the applied rule names in the transition trace.",
        "Click 'Start over', then 'Rewrite up to 10 (rewrite)': four rules (add-credit-0, add-credit-1, open-gate, pass) apply in one command and it stops with stuck.",
      ],
      why: [
        {
          code: "const [state, machine] = Behavon.useMachine(TicketGateMachine, initialCredits, { trace: true });",
          text: "Enabling trace records each applied rule label and before/after terms for reading via machine.trace.read().",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicMachine, 0);
      return { element: <BasicMachineView model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-machine-meta",
    guide: {
      summary: "A supervisor machine replaces, adds, and deletes rules on a live target module while verifying q/unquote and up/down roundtrips.",
      steps: [
        "Click 'Apply approve (metaApply)' to transition the target from draft to ready.",
        "Click 'Upgrade approve to VIP (metaReplaceRule)', then 'Reset to draft & step (metaSeq)' to reach vip-ready.",
        "Click 'Add archive rule (metaAddRule)', 'Delete archive rule (metaDelRule)', and 'Restore standard draft (controller)' to observe live rule list edits.",
      ],
      why: [
        {
          code: `rl("upgrade-vip", "idle", metaReplaceRule("target", "approve", q(vipApproveRule))),`,
          text: "Passing a quoted rule q(...) to metaReplaceRule swaps the named transition rule in place on the connected target machine.",
        },
      ],
    },
    create() {
      const target = Behavon.createModel(GreetingTarget, undefined);
      const supervisor = Behavon.createModel(MetaSupervisor, target);
      return {
        element: <BasicMachineMetaView supervisor={supervisor} />,
        dispose: () => {
          supervisor.dispose();
          target.dispose();
        },
      };
    },
  },
  {
    id: "basic-inspector",
    guide: {
      summary: "Inspects evaluation reasons, external causes, state diffs, and offline session replay with behavon/inspector plus behavon/eslint metadata.",
      steps: [
        "Click 'Bump with reason (withInspectionReason)' then 'Re-query session (exportSession)' to inspect the user-click reason and output diff.",
        "Click 'Record external cause (+5, recordExternalEvent)' then 'Re-query session (exportSession)' to see external event correlation.",
        "Verify the 22 public Hook names and 5 ESLint rules from behavon/eslint listed below.",
        "In development mode, click 'Collect and merge long-term stats'. A (1, 1 ms) and B (10 ms) combine into three samples with a mean of 4 ms and bin counts of two and one.",
      ],
      why: [
        {
          code: `withInspectionReason("user-click", () => {`,
          text: "Wrapping state updates in withInspectionReason attaches a readable reason label to evaluation history and causality nodes.",
        },
      ],
    },
    create() {
      const driver = createInspectorDriver();
      const model = Behavon.createModel(BasicInspector, driver);
      return {
        element: <BasicInspectorView model={model} />,
        dispose: () => {
          model.dispose();
          driver.dispose();
        },
      };
    },
  },

  {
    id: "counter",
    guide: {
      summary: "Connect a single Model to React through a Port and Snapshot: press +1, then reset and observe the count return to 0.",
      steps: [
        "Click +1: 0 becomes 1. Click -1: it returns to 0.",
        "Click +5: 0 becomes 5.",
        "Reset goes back to the starting value, 0.",
      ],
      why: [
        {
          code: "const increment = Behavon.useCallback(() => setCount((n) => n + 1), [setCount]);",
          text: "The value lives in one useState, and each button only calls an exported Signal.",
        },
      ],
    },
    create() {
      const counter = Behavon.createModel(Counter, 0);
      return { element: <CounterView counter={counter} />, dispose: () => counter.dispose() };
    },
  },
  {
    id: "selection-totals",
    guide: {
      summary: "Move amount 20 to B and observe A=10, B=50 and the unchanged total 60. Filter to B and compare whole-data (60) and visible-data (50) denominators.",
      steps: ["Click 'Move 20 → B': A=10, B=50, total 60. A is 10/60 (16.7%) and B is 50/60 (83.3%).", "Check 'Show B only': B stays 50/60 (83.3%). Check 'Use visible total as denominator': B becomes 50/50 (100.0%) while total stays 60. Uncheck both boxes and click 'Move 20 → A': A and B each return to 30/60 (50.0%)."],
      why: [{ code: 'await tool.aggregate(rows, group, amount, { backend, precision: "f32" })', text: "Observe the actual backend and unsupported errors." }],
    },
    create() {
      const model = Behavon.createModel(SelectionTotals, undefined);
      return { element: <TotalsScreen model={model} lang="en" />, dispose: () => model.dispose() };
    },
  },
  {
    id: "selection-lab",
    guide: {
      summary: "Compare letter joins, age rankings, a tree, a network and streaming series with the original data.",
      steps: ["In General Update Pattern choose ABC then BCD: B/C keep their nodes, D enters, A leaves after 750 ms.", "In Object Constancy change 18–24 to 14–17: Alaska moves from rank 5 to 1. In Collapsible Tree click analytics twice: 35→42→35 nodes while the parent remains.", "In Force-Directed Graph drag and release a character: motion resumes among 77 characters and 254 links. In Realtime Horizon Chart set Bands to 3: Bands 3 is displayed, with 20 rows updating every 250 ms."],
      why: [{ code: "selectAll().data(input, letter => letter)", text: "Keep letters with the same key." }],
    },
    create() {
      return { element: <LabScreen lang="en" />, dispose: () => {} };
    },
  },
  {
    id: "selection-observatory",
    guide: {
      summary: "Observe synchronized ranking, regions, adjacency and selected site history.",
      steps: ["Select B from ranking, tree or network, then advance: 70→95 and rank 2→1.", "Advance to reading four (missing) and five (reentry); B stays selected.", "Play, pause, resume, then clear selection. Manual next remains available while paused."],
      why: [{ code: 'Behavon.useSignal(port, "select", select);', text: "Selection preserves observation time." }],
    },
    create() {
      const model = Behavon.createModel(SelectionLab, undefined);
      return { element: <ObservatoryScreen model={model} lang="en" />, dispose: () => model.dispose() };
    },
  },
  {
    id: "todo-list",
    guide: {
      summary: "Add a task, complete it, and filter the list. Observe the remaining count change even when the new task is hidden by the completed filter.",
      steps: [
        "Type a task and click Add.",
        "Tick a checkbox to complete a task. The 'n left' count below goes down.",
        "Click Active and Completed to filter the list.",
        "Add a task while Completed is on: it does not show in the list and only 'n left' goes up. Click All to see it.",
        "Clear completed removes the completed tasks.",
      ],
      why: [
        {
          code: "const [state, dispatch] = Behavon.useReducer(todoReducer, input.initial);",
          text: "Every change goes through one reducer. The list, the footer, and the input each receive only their own value.",
        },
      ],
    },
    create() {
      const todos = createTodoList(["Buy milk", "Return a book"]);
      return { element: <TodoView app={todos.app} />, dispose: todos.dispose };
    },
  },
  {
    id: "team-board",
    guide: {
      summary: "A board where you pick a member and give them tasks. The members, the tasks, and the progress are separate Models.",
      steps: [
        "Click Kim. The add button changes to 'Add for Kim'. Once someone is picked you cannot go back to nobody.",
        "Type a task and add it: one task assigned to Kim appears, progress 0/1 done (0%).",
        "Tick it: progress becomes 1/1 done (100%).",
        "Reload from server goes back to the list stored on the server. Ticks are not stored there, so they are all cleared.",
      ],
      why: [
        {
          code: "Behavon.useConnect(selected, listener.memberSelected);",
          text: "The members Model sends the picked member through a Signal, and a Slot of the tasks Model receives it.",
        },
      ],
    },
    create() {
      const team = createTeamBoard({
        members: [{ id: "kim", name: "Kim" }, { id: "lee", name: "Lee" }],
        transport: createFakeTransport().transport,
      });
      return {
        element: <BoardView members={team.members} tasks={team.tasks} summary={team.summary} />,
        dispose: team.dispose,
      };
    },
  },
  {
    id: "search",
    guide: {
      summary: "Searches on every keystroke, and a new search cancels the one before it.",
      steps: [
        "Type a fruit name, or part of one, such as 'apple', 'pear', or just 'p'. The results come after 0.3 seconds.",
        "Typing 'slow' takes 2 seconds. It is not a fruit, so there are 0 results.",
        "Type 'slow', then change it to 'pear' before the 2 seconds are over. The log gets 'Cancelled: slow'.",
        "Every keystroke starts a search and cancels the one before it, so the log grows quickly.",
      ],
      why: [
        {
          code: `{ concurrency: "latest" },`,
          text: "When a new run starts, the run that has not finished yet is cancelled.",
        },
      ],
    },
    create() {
      const search = Behavon.createModel(Search, searchApi);
      return { element: <SearchView search={search} />, dispose: () => search.dispose() };
    },
  },
  {
    id: "upload-queue",
    guide: {
      summary: "Queues files and uploads them one at a time.",
      steps: [
        "Type 'a, b, c' and click Upload. They finish in order, one second each.",
        "Click Cancel current upload while one is running. That file is cancelled and the next one starts.",
        "Upload 'fail.txt, d'. Only the file with 'fail' in its name fails, and the next one carries on.",
        "Clear finished removes only the finished lines. Failed and cancelled lines stay.",
      ],
      why: [
        {
          code: `{ concurrency: "serial" },`,
          text: "Runs are queued: the next one starts after the one before it has ended.",
        },
      ],
    },
    create() {
      const queue = Behavon.createModel(UploadQueue, uploadApi);
      return { element: <UploadQueueView queue={queue} />, dispose: () => queue.dispose() };
    },
  },
  {
    id: "db-session",
    guide: {
      summary: "Opens a database connection, runs a query, and cancels it or closes the connection while it runs.",
      steps: [
        "Wait half a second until it says Connected.",
        "Click Run query. After 2 seconds the orders at or above the minimum total appear, largest first: 3 rows for the initial 10000, 4 rows for 0.",
        "Click Run query again and then Close connection right away. The query runs to the end and shows its result, and then the connection closes.",
        "Click Reconnect.",
        "Click Run query and then Cancel right away. The query is cancelled and the connection is dropped with it. Click Reconnect before the next query.",
      ],
      why: [
        {
          code: "const [connection, session] = Behavon.useResource(DbSession, sessionInput);",
          text: "The Resource owns the connection. The Model receives its phase (opening, open, closed) and shows it.",
        },
        {
          code: "session.abort();",
          text: "Cancelling is done by dropping the connection. A result of a dropped connection is discarded even if it arrives late.",
        },
      ],
    },
    create() {
      const report = Behavon.createModel(OrdersReport, { url: "demo://shop", driver: databaseDriver });
      return { element: <OrdersReportView report={report} />, dispose: () => report.dispose() };
    },
  },
  {
    id: "quote-request",
    guide: {
      summary: "Asks three suppliers for the same quote, collects the answers as they arrive, and picks the lowest price.",
      steps: [
        "Type 'pen' and 10 and request. The answers arrive at 0.4, 0.9, and 1.5 seconds, and the lowest price goes 1100, 1000, 900.",
        "Request 'screw' and Ganada answers Not available. Dara does not carry 'bolt', and Maba does not carry 'washer'.",
        "Request 'pen' and then 'ruler' before all the answers are in. The late answers of the first request do not get into the list.",
      ],
      why: [
        {
          code: "Behavon.useConnect(board.quoteRequested, supplier.quote);",
          text: "One request Signal is connected to the Slot of each supplier Model, with one link Model per supplier.",
        },
      ],
    },
    create() {
      const quotes = createQuoteRequest([
        { name: "Ganada", priceOf: priceSource(400, 120, "screw") },
        { name: "Dara", priceOf: priceSource(900, 110, "bolt") },
        { name: "Maba", priceOf: priceSource(1_500, 100, "washer") },
      ]);
      return { element: <QuoteView board={quotes.board} />, dispose: quotes.dispose };
    },
  },
  {
    id: "bank-transfer",
    guide: {
      summary: "Moves money between accounts. The withdrawal, the deposit, the fee, and the record are committed together or undone together.",
      steps: [
        "Send 1000 from Kim to Lee. Kim goes down by 1500 (the amount and the fee of 500) and the Fees account goes up by 500.",
        "Send 10000 from Kim to Lee. The balance does not cover it with the fee, so it fails and all three accounts stay as they were.",
        "Send 1000 again. It goes through and the failure message disappears.",
        "The Fees account cannot be the sender or the receiver. A transfer that names it is refused.",
      ],
      why: [
        {
          code: "source.withdraw(amount + fee);",
          text: "The withdrawal comes last. When it is refused, the deposits and the record made earlier in the same transaction are undone too.",
        },
      ],
    },
    create() {
      const bank = createBank({
        accounts: { kim: { name: "Kim", balance: 10_000 }, lee: { name: "Lee", balance: 3_000 }, bank: { name: "Fees", balance: 0 } },
        feeAccount: "bank",
        fee: 500,
      });
      return { element: <BankView bank={bank.bank} accounts={bank.accounts} />, dispose: bank.dispose };
    },
  },
  {
    id: "library-circulation",
    guide: {
      summary: "Handles borrowing, reserving, returning, cancelling reservations, and borrowing reserved books across multiple Models in transactions, with Undo/Redo per committed operation.",
      steps: [
        "Borrow b1 as member A, then reserve b1 as member B and member C.",
        "Return b1 as member A. The loan is removed from A, B is assigned automatically, and the whole cascade is recorded as one history entry.",
        "Click Undo to restore the state before the return (borrowed by A, queue B and C), and click Redo to reapply the assignment to B.",
        "Click Start over, borrow b1 and b2 as member A, then try to borrow b3 as A. The borrow limit error rolls back the transaction, leaving b3 available and the history unchanged.",
      ],
      why: [
        {
          code: "history.record(label, changes);",
          text: "Changes from the domain Models that participated in the transaction are collected and recorded as one HistoryModel entry on commit. Failures roll back and are excluded.",
        },
      ],
    },
    create() {
      const created = createLibrary({
        books: { b1: "Computer Architecture", b2: "Operating Systems", b3: "Database Systems" },
        members: { A: { name: "Member A" }, B: { name: "Member B" }, C: { name: "Member C" } },
      });
      return {
        element: (
          <LibraryView
            library={created.library}
            history={created.history}
            books={created.books}
            members={created.members}
            reservations={created.reservations}
          />
        ),
        dispose: created.dispose,
      };
    },
  },
  {
    id: "market-simulation",
    guide: {
      summary: "An exchange where three stocks (ACME, BOLT, CORE) and four traders place orders step by step. The same starting conditions always give the same result.",
      steps: [
        "Click Next step. The prices appear. There are no prices at step 0.",
        "At step 1 only Random A and Random B place orders. Momentum and Contrarian compare with the previous prices, so they start at step 2.",
        "A refusal such as 'Not enough shares: ACME 0 < 2' means selling 2 shares while holding 0. 'Not enough cash' reads the same way: what there is on the left, what is needed on the right.",
        "Click Start over and then Next step the same number of times. The result is the same.",
      ],
      why: [
        {
          code: "exchange.execute(current, frozen, orders.toSorted(byTrader));",
          text: "The clock Model collects the prices and the orders of one step and hands them to the exchange. The orders are executed or refused one by one, in trader order.",
        },
      ],
    },
    create() {
      const simulation = createSimulation(defaultScenario);
      return { element: <MarketView clock={simulation.clock} views={simulation.views} />, dispose: simulation.dispose };
    },
  },
  {
    id: "traffic-light",
    guide: {
      summary: "A traffic light that cycles red, green, yellow. It can break at any color.",
      steps: [
        "Click Next three times to go around once.",
        "Click Break it. Whatever the color was, it becomes Blinking.",
        "While blinking, Next and Break it are disabled: the screen disables both while out of order, and the Model's `next` also skips `step()` while blinking.",
        "Click Repair and it starts again from red.",
      ],
      why: [
        {
          code: `rl("fail", term("light", v("Color")), "blinking"),`,
          text: "One rule matches every color. Anything can stand in the place of Color.",
        },
      ],
    },
    create() {
      const light = Behavon.createModel(TrafficLight, undefined);
      return { element: <TrafficLightView light={light} />, dispose: () => light.dispose() };
    },
  },
  {
    id: "turnstile",
    guide: {
      summary: "A turnstile that unlocks with a coin and locks again after one person passes.",
      steps: [
        "Click Push while it is locked. Nobody gets through.",
        "Click Insert coin and then Push. One person has passed and it is locked again.",
        "Click Insert coin twice. The second coin is returned.",
        "The last line shows what happened to the input you just sent.",
      ],
      why: [
        {
          code: `rl("unlock", bag("locked", "coin"), "unlocked"),`,
          text: "This rule needs both locked and a coin. An input is put into the state, used once by a rule, and is gone.",
        },
      ],
    },
    create() {
      const turnstile = Behavon.createModel(Turnstile, undefined);
      return { element: <TurnstileView turnstile={turnstile} />, dispose: () => turnstile.dispose() };
    },
  },
  {
    id: "vending-machine",
    guide: {
      summary: "A vending machine where the coins, the stock, and the drinks that came out are all tokens in one bag. A cola costs two coins and a water one.",
      steps: [
        "Insert one coin and click Cola. Nothing happens. The reason is shown below.",
        "Insert one more coin and click Cola. Two coins and one cola in stock are gone, and a cola comes out.",
        "Buy one more cola and the stock is 0. After that no cola can be bought, even with coins.",
        "Refund gives back all the coins left. With no coins nothing happens.",
      ],
      why: [
        {
          code: `rl("buy-cola", bag("coin", "coin", "cola-stock"), "cola"),`,
          text: "It matches only when two coins and one cola in stock are all there. No code checks separately whether the money is enough.",
        },
      ],
    },
    create() {
      const vending = Behavon.createModel(VendingMachine, { cola: 2, water: 3 });
      return { element: <VendingMachineView vending={vending} />, dispose: () => vending.dispose() };
    },
  },
  {
    id: "elevator",
    guide: {
      summary: "The elevator of a four-floor building. It moves one floor at a time toward the floors that were called.",
      steps: [
        "Click Call floor 3. The calls show 3 and the elevator does not move yet.",
        "Click Move one step twice to reach floor 3.",
        "Click it once more: it stops at floor 3 and the call is cleared.",
        "Click Call floor 1 and Call floor 4, then move. It goes to the nearer floor 4 first.",
        "Calling the floor it is at only clears the call without moving. Calling the same floor twice makes two calls and two stops.",
      ],
      why: [
        {
          code: `crl("up-2", bag(at(2), call(v("Target"))), bag(at(3), call(v("Target"))), (bindings) => target(bindings) > 2),`,
          text: "The condition keeps only the calls in a direction it can go, and the nearest of them is chosen.",
        },
      ],
    },
    create() {
      const elevator = Behavon.createModel(Elevator, undefined);
      return { element: <ElevatorView elevator={elevator} />, dispose: () => elevator.dispose() };
    },
  },
  {
    id: "media-player",
    guide: {
      summary: "A player that has play, pause, and stop only while the power is on.",
      steps: [
        "With the power off, Play and Stop are disabled.",
        "Click Power on. It comes on stopped.",
        "Click Play, Pause, and Resume in turn. It is one button whose name follows the state.",
        "Click Power off while playing and turn it on again. It starts stopped.",
      ],
      why: [
        {
          code: `rl("power-off", term("on", v("Mode")), "off"),`,
          text: "It turns off from every mode. The mode exists only inside on(...), so it is gone once the power is off.",
        },
      ],
    },
    create() {
      const player = Behavon.createModel(MediaPlayer, undefined);
      return { element: <MediaPlayerView player={player} />, dispose: () => player.dispose() };
    },
  },
  {
    id: "reflective-order",
    guide: {
      summary: "The steps of an order (pay, ship, refund) are rules, and a policy adds or removes the rules of the running order. In 'Machine state', {...} is a bag and item(book, 1) is one book.",
      steps: [
        "Click Pay. The status becomes Paid.",
        "Click Refund (no rule). Nothing happens, because the rules now do not include refund.",
        "Click Allow refund. refund appears in the rules now. If it is already allowed, nothing happens.",
        "Click Refund. Now it works.",
        "Click Start over, then Pay, then Hold shipping. ship is gone from the rules and Ship does nothing.",
      ],
      why: [
        {
          code: `term("done", "allow-refund", metaAddRule("order", q(refundRule))),`,
          text: "When this rule of the policy is applied, the refund rule is added to the order machine. A rule is a value that can be passed around.",
        },
      ],
    },
    create() {
      const order = Behavon.createModel(Order, { itemId: "book", quantity: 1 });
      const policy = Behavon.createModel(Policy, order);
      return {
        element: <OrderPanel order={order} policy={policy} />,
        dispose: () => {
          policy.dispose();
          order.dispose();
        },
      };
    },
  },
  {
    id: "boolean-simplifier",
    guide: {
      summary: "Simplifies a true/false expression with the laws of logic. ! is 'not', & is 'and', | is 'or', and p and q are propositions whose value is not known.",
      steps: [
        "Each click of One step applies one law and records 'law: the expression after it' below.",
        "To the end reduces ((false | p) & !!(q | true)) to p and disables both buttons.",
        "With One step alone, whether nothing is left is only known after one more click. The buttons are disabled then.",
      ],
      why: [
        {
          code: `rl("not-not", not(not(v("P"))), v("P")),`,
          text: "One law is one rule. A 'not' of a 'not' can be dropped, anywhere inside the expression too.",
        },
      ],
    },
    create() {
      const simplifier = Behavon.createModel(Simplifier, and(or(false, "p"), not(not(or("q", true)))));
      return { element: <SimplifierView simplifier={simplifier} />, dispose: () => simplifier.dispose() };
    },
  },
  {
    id: "peano-arithmetic",
    guide: {
      summary: "Writes a number as zero wrapped in s that many times (2 is s(s(zero))) and computes addition and multiplication with four rules. The numbers of the language are not used.",
      steps: [
        "Click One step a few times. The current term changes in one place at a time.",
        "Calculate runs to the end and shows 3 * 4 = 12.",
        "Once the result is there, the buttons are disabled.",
      ],
      why: [
        {
          code: `rl("plus-succ", term("plus", succ(v("M")), v("N")), succ(term("plus", v("M"), v("N")))),`,
          text: "(M + 1) + N is (M + N) + 1. This rule takes the left number down one at a time.",
        },
      ],
    },
    create() {
      const arithmetic = Behavon.createModel(Arithmetic, { left: 3, right: 4, operator: "times" });
      return { element: <ArithmeticView arithmetic={arithmetic} />, dispose: () => arithmetic.dispose() };
    },
  },
  {
    id: "lambda-calculus",
    guide: {
      summary: "Reduces an untyped lambda term. \\x.body is a function of x, (f a) applies f to a, and body[x:=a] is the body with x being replaced by a. The first term applies a function that returns its first argument to \\x.x and then to z.",
      steps: [
        "Each click of One step moves the substitution one level inward.",
        "50 steps leaves \\x.x.",
        "'Reduced this far' means it is not known yet whether more is left. One more click tells.",
      ],
      why: [
        {
          code: `rl("beta", app(term("lam", v("N"), v("B")), v("A")), subst(v("B"), v("N"), v("A"))),`,
          text: "Applying a function becomes a substitution. The other rules carry the substitution out one level at a time.",
        },
      ],
    },
    create() {
      const identity = lam("x", ref("x"));
      const constant = lam("x", lam("y", ref("x")));
      const lambda = Behavon.createModel(Lambda, app(app(constant, identity), ref("z")));
      return { element: <LambdaView lambda={lambda} />, dispose: () => lambda.dispose() };
    },
  },
  {
    id: "forward-chaining",
    guide: {
      summary: "Derives every ancestor relation from facts of the form 'someone is the parent of someone'.",
      steps: [
        "Click Infer. Six ancestor relations appear under Derived facts.",
        "Click it again. Nothing changes.",
        "Type joe as the parent and kim as the child, click Add fact, then Infer. The four ancestors of kim are added.",
        "A fact that is already there cannot be added again.",
      ],
      why: [
        {
          code: `(b) => !hasAncestor(b.get("Rest"), b.get("X"), b.get("Z")),`,
          text: "The condition filters out a fact that is already there, so it stops when there is nothing new to add.",
        },
      ],
    },
    create() {
      const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"], ["ann", "joe"]]);
      return { element: <FamilyView family={family} />, dispose: () => family.dispose() };
    },
  },
  {
    id: "linear-logic-kitchen",
    guide: {
      summary: "A kitchen where an ingredient is gone once it is used. One egg cannot go into both the dough and the batter.",
      steps: [
        "Click Dough. One flour and the egg are gone and there is a dough.",
        "Click Batter. It cannot be made without an egg.",
        "Click Bread. The dough is gone and the oven is still there.",
        "Click Start over and make the Batter first this time. Now the Dough cannot be made.",
      ],
      why: [
        {
          code: `rl("bread", bag("oven", "dough"), bag("oven", "bread")),`,
          text: "The oven is written on both sides, so it stays. The dough is only on the left, so it is gone.",
        },
      ],
    },
    create() {
      const kitchen = Behavon.createModel(Kitchen, ["flour", "flour", "egg", "milk", "butter", "oven", "pan"]);
      return { element: <KitchenView kitchen={kitchen} />, dispose: () => kitchen.dispose() };
    },
  },
  {
    id: "grid-rollup",
    guide: {
      summary: "The group table (Groups) reads the row sums of a number grid (Cells). Only the changed rows are added again, and while the sums stay the group table is not evaluated again.",
      steps: [
        "In the cell table, click row 1 column 1. The row 1 sum and the total become 1, and 'Rows added again' shows only row 1.",
        "Type Sales as the name, pick row 2, and click Rename. Only the name of row 2 changes; 'Rows added again' stays.",
        "Type Costs as the name and click Add group. Both tables get a third row, and 'Rows added again' shows row 3.",
      ],
      why: [
        {
          code: `for (const r of dirty.indices()) next[r] = sumRow(rows[r]);`,
          text: "dirty.indices() names only the rows that changed, so only those rows are added again.",
        },
        {
          code: `return same ? previous : next;`,
          text: "When every sum stays, the previous array is returned. The result is the same, so Groups, which reads it with useModel, is not evaluated again.",
        },
        {
          code: `setTitleAt([row], title);`,
          text: "Renaming changes only the state of Groups. setCellsInput is not called, so Cells stays as it is.",
        },
      ],
    },
    create() {
      const grid = createRollupGrid(["A", "B"]);
      return { element: <RollupGridView cells={grid.cells} groups={grid.groups} />, dispose: () => grid.dispose() };
    },
  },
  {
    id: "grid-events",
    guide: {
      summary: "The number grid (Cells) and the group table (Groups) do not know each other. An outside wiring Model connects Signals to Slots: only the rows whose sum changed are told in one batch, and the receiver fixes its own array.",
      steps: [
        "Type C as the name and click Add group. C appears in the group table, and the cell table gets a third row too.",
        "In the cell table, click row 3 column 2 twice. 'Row 3 sum 1' and 'Row 3 sum 2' stack up under Notices received, and the sum of C becomes 2.",
        "Type D as the name and click Add group. A fourth row appears, but its sum is still 0, so no notice is added.",
      ],
      why: [
        {
          code: `Behavon.useConnect(c.rowsChanged, g.applyRowDeltas);`,
          text: "Connects rowsChanged, sent by Cells, to applyRowDeltas of Groups. Neither Model contains the other's name.",
        },
        {
          code: `if (deltas.length > 0) rowsChanged(deltas);`,
          text: "In the Effect after the commit, only the dirty paths are added again, and a notice goes out only when some sum differs.",
        },
      ],
    },
    create() {
      const grid = createEventsGrid(["A", "B"]);
      return { element: <EventsGridView cells={grid.cells} groups={grid.groups} />, dispose: () => grid.dispose() };
    },
  },
  {
    id: "reflective-workflow",
    guide: {
      summary: "The stages of an order workflow are transition rules of a machine, and policy commands compile and install new transition rules while it runs.",
      steps: [
        "Press 'Advance to pay'. The current stage becomes pay.",
        "Press 'Insert inspect before ship'. The process becomes order -> pay -> inspect -> ship.",
        "Press 'Insert inspect before ship' again. The rejection shows duplicate-stage.",
        "Press 'Advance to ship'. It has not passed inspect, so the current stage stays pay.",
        "Press 'Advance to inspect' and then 'Advance to ship' to reach ship.",
      ],
      why: [
        {
          code: `<button type="button" onClick={() => workflow.insertBefore("ship", "inspect")}>`,
          text: "One policy command goes through the compiler machine and changes the transition rules of the running workflow machine.",
        },
      ],
    },
    create() {
      const workflow = Behavon.createModel(ReflectiveWorkflow, "ORD-1");
      return { element: <WorkflowPanel workflow={workflow} />, dispose: () => workflow.dispose() };
    },
  },
  {
    id: "constraint-story-designer",
    guide: {
      summary: "Constraints between goal, method, and ending are propagated: values that cannot be picked are turned off, and a value left alone is forced. Changing the design mode changes the genre constraints.",
      steps: [
        "Under Goal, press 'Escape'. 'Confront' under Method turns off.",
        "Under Ending, press 'Revealed'. Method becomes 'Bargain [forced]' and 'Stealth' turns off.",
        "Press 'Revealed [selected]' to clear it. 'Stealth' turns on again.",
        "Press 'Tragic'. Ending becomes 'Revealed [forced]'.",
      ],
      why: [
        {
          code: `onClick={() => designer.setMode(mode)}`,
          text: "The mode buttons change the genre rules of the running constraint machine and propagate again with the new rules.",
        },
      ],
    },
    create() {
      const designer = Behavon.createModel(StoryDesigner, undefined);
      return { element: <StoryDesignerPanel designer={designer} />, dispose: () => designer.dispose() };
    },
  },
  {
    id: "lolli-interpreter",
    guide: {
      summary: "Pure rl rules search whether the goal can be proven from recipes (persistent context Γ) and ingredients (linear context Δ). An ingredient is gone once used.",
      steps: [
        "Press 'Run query'. The result is 'Provable'. The search history says the first answer is at entry 415.",
        "Press 'Switch search policy' and then 'Run query'. The policy is bfs; the answer is the same, but the first answer is now at entry 478.",
        "Press 'Require inspect for bread' and then 'Run query'. Making bread now needs inspect, so the result is 'Not provable'.",
        "Press 'Reset' and then 'Run query'. It is 'Provable' again.",
      ],
      why: [
        {
          code: `<button type="button" onClick={() => demo.requireInspect()}>`,
          text: "Another machine rewrites the running program (the recipe rules). From the next query on, proofs use the changed recipes.",
        },
      ],
    },
    create() {
      const demo = Behavon.createModel(LolliRecipeDemo, undefined);
      return { element: <LolliRecipePanel demo={demo} />, dispose: () => demo.dispose() };
    },
  },
  {
    id: "lolli-verification",
    guide: {
      summary: `Compares the interpreter of the linear logic recipe proof with a separately written oracle, and checks ${LOLLI_PROPERTIES.length} linear logic properties on queries generated from a seed. The same seed gives the same queries.`,
      steps: [
        "Press 'Draw and compare a query'. Γ#2 Δ#0 goal#39 is drawn; the interpreter and the oracle both have 'No answers', so the verdict is 'Agree'.",
        "Press 'Draw and compare a query' again. Γ#3 Δ#1 goal#43 is drawn; both sides give 'X = a, Y = _0'.",
        "Press 'Compare the whole family'. All 1020 queries are compared: provable 207, disagreements 0, with 'Run 1' and the time taken. Pressing it again gives the same result as 'Run 2'.",
        `Press 'Check all properties'. All ${LOLLI_PROPERTIES.length} properties show 'Passed (${PROPERTY_CASES} cases, …)' with 'run 1' and the time taken, and the whole check shows its run number and time.`,
        "Enter 7 as the seed and press 'Apply seed'. The results go back to 'Not checked'; pressing 'Check' on the multiplicity property passes with seed 9.",
      ],
      why: [
        {
          code: `<button type="button" onClick={() => demo.compareAll()}>`,
          text: "The interpreter searches for proofs with rl rules; the oracle implements the same semantics separately as TypeScript recursion. The comparison checks on all 1020 queries that both give the same answer substitutions.",
        },
      ],
    },
    create() {
      const demo = Behavon.createModel(LolliVerificationDemo, undefined);
      return { element: <LolliVerificationPanel demo={demo} />, dispose: () => demo.dispose() };
    },
  },
  {
    id: "rule-compiler",
    guide: {
      summary: "Reversing a rule may require input that was lost. Inspect rules as data terms and install only safe inverse rules into the target machine, initially at g(42).",
      steps: [
        "Press 'Reverse f(X) → g(X)'. An undo rule is generated and installed, and undo appears in the target machine's rules.",
        "Press 'Step the target'. The target machine's term becomes f(42).",
        "Press 'Reverse f(X, Y) → g(X)'. Reversed, nothing says where Y comes from, so it is rejected. The target stays f(42) and the rule list stays undo; undo-lossy is not installed.",
      ],
      why: [
        {
          code: `const lossy = rl("lossy", term("f", v("X"), v("Y")), term("g", v("X")));`,
          text: "A separate compiler machine checks inversion before installing undo in the target machine. f(X) → g(X) can restore g(42) to f(42); f(X, Y) → g(X) is rejected because its inverse cannot determine Y.",
        },
      ],
    },
    create() {
      const compiler = Behavon.createModel(RuleCompilerModel, term("g", 42));
      return { element: <RuleCompilerPanel compiler={compiler} />, dispose: () => compiler.dispose() };
    },
  },
  {
    id: "reflective-interpreter",
    guide: {
      summary: "Applying pair(X, X) when the two positions differ would be incorrect. Encode rules and terms as data and interpret matching and application with pure rl rules to observe repeated-variable checks and application paths.",
      steps: [
        "Press 'Run with fuel 10'. The status is stuck and the result term is wrap(same(k), diff(x, y)).",
        "The order of application lists dup @ [0], then other @ [1].",
        "Press 'Run with fuel 1'. Only dup @ [0] applies: status limit, result wrap(same(k), pair(x, y)). This starts again from the initial term, not the previous result.",
      ],
      why: [
        {
          code: `rl("dup", term("pair", v("X"), v("X")), term("same", v("X"))),`,
          text: "Expressing matching as interpreter rules exposes structural comparison of repeated variables. dup turns pair(k, k) into same(k), but rejects pair(x, y), which other turns into diff(x, y). Fuel distinguishes a bounded run.",
        },
      ],
    },
    create() {
      const demo = Behavon.createModel(InterpreterDemo, undefined);
      return { element: <InterpreterPanel demo={demo} />, dispose: () => demo.dispose() };
    },
  },
  {
    id: "strategy-language",
    guide: {
      summary: "The same a → b → c rules can yield different results under different orders and budgets. Separate execution policy into a strategy Term and optimize it in another machine to compare results and exhaustion.",
      steps: [
        "Press 'repeat(step)'. It applies until nothing is left: success: c, applied 2 times.",
        "Press 'seq(skip, seq(apply(ab), skip))'. The optimized strategy is apply(ab), and both runs give success: b.",
        "Press 'limit(1, seq(skip, apply(ab)))'. The optimized strategy is the same as written, and both runs run out of budget before apply: exhausted: a.",
      ],
      why: [
        {
          code: `{ name: "limit(1, seq(skip, apply(ab)))", strategy: sLimit(1, sSeq(sSkip(), sApply("ab"))) },`,
          text: "Separating strategy as data changes order, repetition, and budget without changing domain rules. Preserve limit bodies because each constructor entry spends budget: limit(1, seq(skip, apply(ab))) yields exhausted: a, while removing skip and seq to get limit(1, apply(ab)) yields success: b.",
        },
      ],
    },
    create() {
      const demo = Behavon.createModel(StrategyDemo, undefined);
      return { element: <StrategyPanel demo={demo} />, dispose: () => demo.dispose() };
    },
  },
  {
    id: "mv-patterns",
    guide: {
      summary: "Changing domain behavior while comparing UI wiring obscures the cause of differences. Attach MVP, MVVM, and MVA to one Thermostat instance to compare their wiring.",
      steps: [
        "Click 'Eco (19°C)' in the MVP panel. All three panels switch together to 19°C cooling.",
        "Click '+1°C' in the MVVM panel. All three panels switch together to 20°C holding (idle).",
        "Click '+1°C' in the MVA panel. The Adapter mediates the intent and all three panels switch to 21°C heating.",
      ],
      why: [
        {
          code: "const viewModel = Behavon.createModel(ThermostatViewModel, thermostat);",
          text: "Reusing one Thermostat keeps temperature and mode shared across all panels. MVP drives an imperative Passive View, MVVM exposes a ViewModel Snapshot, and MVA mediates a two-way Adapter. The 19→20→21°C sequence exposes shared state through different wiring.",
        },
      ],
    },
    create() {
      const mv = createMvPatterns({ initialTarget: 22, initialAmbient: 20 });
      return {
        element: (
          <MvPatternsView
            presenter={mv.presenter}
            passiveViewHost={mv.passiveViewHost}
            viewModel={mv.viewModel}
            mvaView={mv.mvaView}
          />
        ),
        dispose: mv.dispose,
      };
    },
  },
  {
    id: "ecs",
    guide: {
      summary: "Explore eight simulations using the same world interface and four update strategies (plain, array, batch, ecs).",
      steps: [
        "In StateChange, set the center and radius, then click Toggle region. Click it again to restore the previous activity.",
        "Use Step to advance once, or Play and Pause to advance automatically.",
        "Save a checkpoint, change the update strategy, and restore the checkpoint. Step to continue from the saved tick.",
        "Follow each scene task and result. In Factory, block six ticks and release two to conserve output and resume consumption. Compare four strategies for 5 ticks from a checkpoint to inspect state, first differences, row/column records and mean completion time. ECS verification is a separate 72-tick comparison.",
      ],
      why: [
        {
          code: "export function EcsExample() {",
          text: "Both languages use the same playground. Each scene runs through the selected world strategy and displays the frame from a completed tick.",
        },
      ],
    },
    create() {
      return { element: <EcsExample />, dispose() {} };
    },
  },
  {
    id: "ecs-verification",
    guide: {
      summary: "On a verification workload shaped like the model computation of a grand-strategy game, run the baseline R0 and the Behavon implementation R1 together on a small world and compare the published state on every Tick. Measurements by scale run separately with the Node runner (run.mjs).",
      steps: [
        "Leave the store layout at array and the days at 3, then click 'Run comparison'. Ticks compared is 72, the verdict is 'Match', and frames published is 72.",
        "Switch the store layout to label, then to row, and run again. The verdict is 'Match' and the digest of the last state equals the one from array.",
      ],
      why: [
        {
          code: "compareR0R1(strategy, days).then(",
          text: "The button runs the same comparison as r1.test.ts. R0 and R1 advance the same number of Ticks, the digest of the state R1 publishes is compared with R0 on every Tick, and the correctness conditions are checked once a day. One Frame is published per Tick, so frames published equals the Tick count.",
        },
      ],
    },
    create() {
      return { element: <EcsVerificationPanel />, dispose() {} };
    },
  },
  {
    id: "benchmark",
    guide: {
      summary: "Compare Behavon, Zustand and Redux Toolkit across 21 core and 39 extended production workloads.",
      steps: [
        "Pick a load and repetition count, then choose Run all 21. Each measurement shows its checksum and PASS or FAIL: PASS requires the expected checksum and zero errors. A fast FAIL is not a successful result.",
        "Compare final publication in scenario 1 and the one, zero and two observers in scenario 2.",
        "Inspect setup and listener checks in 3 and 4. Compare implementations within each aggregate in 5.",
        "Check raw exposure separately from settlement in 6A, then inspect unrelated renders in 7.",
        "Choose Extended 8–20 and run the 39 cases. Scenario 15 defaults to one second. Keep the tab visible for 20.",
      ],
      why: [
        {
          code: "model.finish();",
          text: "Pure computation publishes the checksum once after the last update.",
        },
      ],
    },
    create() {
      return {
        element: <>
          <a href="./benchmark.html" target="_blank" rel="noopener">Open production benchmark in a new tab</a>
          <iframe title="Production benchmark" src="./benchmark.html" style={{ width: "100%", height: "80vh", border: 0 }} />
        </>,
        dispose() {},
      };
    },
  },
  {
    id: "chat",
    guide: {
      summary: "Opens and closes a WebSocket connection with useResource, exchanges messages, reports drop reasons, and reconnects.",
      steps: [
        "Wait 0.1 seconds after opening until the status says 'Connected' and the welcome message arrives.",
        "Type a message and click Send to append it under your name.",
        "Send '/drop' to simulate an unexpected server disconnect (1006), then click 'Reconnect' to join again.",
      ],
      why: [
        {
          code: "const [connection, socket] = Behavon.useResource(ChatSocket, socketInput);",
          text: "One Resource owns opening, listening, graceful closing, and aborting on Model disposal.",
        },
      ],
    },
    create() {
      const factory = createDemoChatSocketFactory();
      const chat = Behavon.createModel(Chat, {
        url: "wss://demo.behavon.local/room",
        name: "Kim",
        createSocket: factory.createSocket,
      });
      return { element: <ChatView chat={chat} />, dispose: () => chat.dispose() };
    },
  },
  {
    id: "api-server",
    guide: {
      summary: "Turns HTTP requests into request objects (input, reply, reject) routed from Gateway Signals to UserService Slots.",
      steps: [
        "Click 'My profile (GET /me)' before signing in to see a 401 UNAUTHORIZED response.",
        "Click 'Sign up (POST /users)' and then 'Sign in (POST /sessions)' to receive a session token.",
        "Click 'My profile (GET /me)' again to receive 200 with the registered member profile.",
      ],
      why: [
        {
          code: "Behavon.useConnect(gateway.register, service.register);",
          text: "The Routes Model wires each public Gateway Signal to one UserService Slot, decoupling HTTP transport from domain logic.",
        },
      ],
    },
    create() {
      const app = createApplication();
      return { element: <ApiServerView gateway={app.gateway} />, dispose: app.dispose };
    },
  },
  {
    id: "subject-oriented-editor",
    guide: {
      summary: "Directly coupling editing, versioning, and locking makes storage policy changes spread across features. Compose three independent Subjects in a parent Weaving Model that defines version-on-save and lock blocking.",
      steps: [
        "Click 'Append text' and then 'Save': content Hello!, version v2. The saved Signal is wired to the versioning Slot.",
        "Click 'Lock read-only' and then 'Append text': content stays Hello!, version stays v2, and blocked attempts includes edit.",
        "Click 'Unlock' and then 'Restore v1': content returns to Hello and the restored content is recorded as v3, preserving the earlier versions.",
      ],
      why: [
        {
          code: "const view = useSyncExternalStore(Behavon.subscribe(doc.view), Behavon.getSnapshot(doc.view));",
          text: "The Weaving Model composes policy through one DocumentPort without changing the three Subjects. Wiring saved to record stores Hello! as v2; the lock guard blocks edits. The lock applies to operations through this Port.",
        },
      ],
    },
    create() {
      const created = createFullDocument("doc-1", "Hello");
      return { element: <DocumentEditorPanel doc={created.doc} />, dispose: created.dispose };
    },
  },
  {
    id: "role-oriented-bank",
    guide: {
      summary: "Accounts and balances must survive unbinding a savings role. Separate Account and Role lifetimes: BankContext manages savings roles and a temporary TransactionContext manages transfer roles.",
      steps: [
        "Click 'Bind savings (10%)' then 'Apply interest' to raise account A-1 from 1000 to 1100.",
        "Click 'Run role transfer' to move 300 from A-1 to B-1 so both accounts settle at 800.",
        "Lower Limit to 100 and click 'Run role transfer': transfer-failed is shown, balances stay 800/800 and committed history stays at one entry. Click 'Unbind savings': the savings marker disappears while A-1 stays 800 and B-1 stays 800.",
      ],
      why: [
        {
          code: "onClick={() => bank.bindSavings(targetAccount, 0.1)}",
          text: "The Context creates and disposes Roles while Accounts retain their balances. Observe 1000→1100 with 10% interest, then 800/800 after transferring 300; unbinding savings removes only the role. Transfer roles live for the operation, and a limit breach rolls back atomically.",
        },
      ],
    },
    create() {
      const alice = Behavon.createModel(RoleAccount, { id: "A-1", owner: "Kim", initialBalance: 1_000 });
      const bob = Behavon.createModel(RoleAccount, { id: "B-1", owner: "Lee", initialBalance: 500 });
      const accounts = { "A-1": alice, "B-1": bob };
      const bank = Behavon.createModel(BankContext, { accounts });
      return {
        element: <RoleBankView bank={bank} accounts={accounts} />,
        dispose: () => {
          bank.dispose();
          bob.dispose();
          alice.dispose();
        },
      };
    },
  },
];

export const demoCases: readonly DemoCase[] = rawDemoCases.map(enrichCase);
