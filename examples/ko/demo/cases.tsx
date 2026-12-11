import { SelectionLab } from "../../selection-lab";
import { LabScreen } from "../../selection-lab-screen";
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
import { InterpreterDemo } from "../reflective-interpreter/interpreter-demo";
import { InterpreterPanel } from "../reflective-interpreter/interpreter-view";
import { StrategyDemo } from "../strategy-language/strategy-demo";
import { StrategyPanel } from "../strategy-language/strategy-view";
import { ReflectiveWorkflow } from "../reflective-workflow/workflow";
import { WorkflowPanel } from "../reflective-workflow/workflow-view";
import { StoryDesigner } from "../constraint-story-designer/story";
import { StoryDesignerPanel } from "../constraint-story-designer/story-view";
import { LolliRecipeDemo } from "../lolli-interpreter/lolli";
import { LolliRecipePanel } from "../lolli-interpreter/lolli-view";
import { LolliVerificationDemo, PROPERTY_CASES } from "../lolli-verification/verification";
import { LOLLI_PROPERTIES } from "../lolli-interpreter/properties";
import { LolliVerificationPanel } from "../lolli-verification/verification-view";
import { createApplication } from "../api-server/application";
import { ApiServerView } from "../api-server/api-server-view";
import { Chat } from "../chat/chat";
import { ChatView } from "../chat/chat-view";
import { Account as RoleAccount } from "../role-oriented-bank/account";
import { BankContext } from "../role-oriented-bank/bank-context";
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
  const title = meta.title.ko;
  return {
    id: raw.id,
    guide: raw.guide,
    create: raw.create,
    label: title,
    optionLabel: `${raw.id} · ${title}`,
    whenToRead: meta.whenToRead.ko,
    tags: meta.tags,
    entryFiles: meta.entryFiles.ko,
    tier: meta.tier,
    topic: meta.topic.ko,
    apis: meta.apis,
    prerequisites: meta.prerequisites,
    related: meta.related,
    tryChanging: meta.tryChanging.ko,
    environment: meta.environment,
  };
}

const rawDemoCases: readonly RawDemoCase[] = [
  {
    id: "basic-state",
    guide: {
      summary: "초기값 읽기, 함수형 증가, 증가량 변경 뒤 다시 시작, 일반 값 대 함수형 연속 호출 차이를 한 화면에서 확인합니다.",
      steps: [
        "'한 번 증가'를 누르면 초기값 0에서 1이 됩니다.",
        "'증가량 2로 바꾸고 다시 시작'을 누른 뒤 '한 번 증가'를 누르면 2가 됩니다.",
        "'초기화' 뒤 '일반 값 2회 호출'과 '함수형 2회 호출'을 비교해 배칭 누적을 확인합니다.",
      ],
      why: [
        {
          code: "setCount((n) => n + step);",
          text: "함수형 갱신은 앞선 대기 갱신이 반영된 값을 받아 누적하고, 일반 값 갱신은 호출 시점 값으로 교체합니다.",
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
      summary: "지연 초기화 함수와 명시적 액션 디스패치로 입금·출금·잔액 부족 거부를 한 리듀서에서 처리합니다.",
      steps: [
        "'10 입금'을 눌러 잔액이 20이 되는지 확인합니다.",
        "'5 출금'을 눌러 잔액이 15가 되는지 확인합니다.",
        "'20 출금'을 눌러 잔액 부족으로 거부되고 잔액 15가 유지되는지 확인합니다.",
      ],
      why: [
        {
          code: "const [state, dispatch] = Behavon.useReducer(ledgerReducer, startingBalance, initLedgerState);",
          text: "세 번째 인자인 초기화 함수가 처음 상태를 만들고, 모든 변경은 dispatch가 넘긴 액션으로만 일어납니다.",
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
      summary: "의존성 배열에 포함된 검색어가 바뀔 때만 파생 목록을 다시 계산하고, 무관한 상태 변경에서는 이전 배열 참조를 유지합니다.",
      steps: [
        "\"'ap'로 필터\"를 눌러 파생 목록과 목록 변경 횟수가 갱신되는지 확인합니다.",
        "'무관한 상태 변경'을 여러 번 눌러도 목록 변경 횟수는 그대로인지 확인합니다.",
        "\"'be'로 필터\"를 눌러 의존성이 바뀔 때만 다시 계산되는지 확인합니다.",
      ],
      why: [
        {
          code: "return catalog.filter((item) => item.toLowerCase().includes(normalized));",
          text: "useMemo는 catalog나 query가 바뀔 때만 필터 함수를 실행하고, 그 외 재평가에서는 이전 배열 참조를 그대로 돌려줍니다.",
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
      summary: "SVG 원은 키로, 행렬의 셀은 각 행 안의 위치로 연결합니다.",
      steps: [
        "A, B → 발행 → B, C → 발행 순서로 누르면 A가 사라지고 B가 이동합니다.",
        "C, B를 누르고 발행하면 B가 두 번째로 이동하고 값이 25가 됩니다.",
        "셀 변경을 누르면 두 번째 행이 비고 마지막 행에 7이 추가됩니다. 원본 복원으로 4×4 표를 되돌립니다.",
      ],
      why: [{ code: "tool.document.selectAll().data(rows, row => row.id)\n.join(enter => enter.append(() => new Circle()))", text: "B의 참조가 유지됩니다." }],
    },
    create() {
      const model = Behavon.createModel(Lines, undefined);
      return { element: <SelectionDemo model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-mutable",
    guide: {
      summary: "재평가를 일으키지 않고 명령형 버퍼에 값을 쌓아 두었다가 필요할 때 한 번에 화면으로 발행합니다.",
      steps: [
        "'버퍼에 기록 (재평가 없음)'을 두 번 누릅니다. 아직 화면 목록은 바뀌지 않습니다.",
        "'화면에 반영 (재평가)'을 누르면 버퍼에 쌓인 두 항목이 한꺼번에 나타납니다.",
        "'초기화'로 버퍼와 화면을 비웁니다.",
      ],
      why: [
        {
          code: "const draftLog = Behavon.useMutable<readonly string[]>([]);",
          text: "useMutable의 set은 값을 즉시 바꾸지만 Model 재평가를 예약하지 않습니다.",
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
      summary: "Port로 공개 인터페이스를 선언하고 계층형 Snapshot의 하위 경로만 부분 발행해 구독 컴포넌트를 선택적으로 갱신합니다.",
      steps: [
        "'제목만 변경'을 눌러 제목 영역만 다시 그려지고 본문 영역은 유지되는지 확인합니다.",
        "'본문만 변경'을 눌러 본문 영역만 갱신되는지 확인합니다.",
        "화면에 표시된 getInterface 엔드포인트 목록에서 공개 Signal 등록 수를 확인합니다.",
      ],
      why: [
        {
          code: "publishView(viewId.header, header);",
          text: "하위 Snapshot 식별자로 발행하면 해당 경로와 루트 구독자에게만 알리고 형제 경로 구독자는 깨우지 않습니다.",
        },
      ],
    },
    create() {
      const model = Behavon.createModel(BasicPortSnapshot, { header: "공지", body: "첫 본문" });
      return { element: <BasicPortSnapshotScreen model={model} />, dispose: () => model.dispose() };
    },
  },
  {
    id: "basic-external-store",
    guide: {
      summary: "Behavon 바깥의 일반 JavaScript 스토어를 구독해 외부 단위가 바뀌면 Model이 자동 재평가되고 종료 시 구독을 정리합니다.",
      steps: [
        "'외부 스토어: 화씨(F)'를 눌러 Model Signal 호출 없이도 20°C가 68°F로 바뀌는지 확인합니다.",
        "'+5°C'를 눌러 내부 온도와 외부 단위가 결합된 77°F가 되는지 확인합니다.",
        "'외부 스토어: 섭씨(C)'와 '온도 초기화'를 눌러 20°C로 돌아가는지 확인합니다.",
      ],
      why: [
        {
          code: "const unit = Behavon.useSyncExternalStore(store.subscribe, store.getSnapshot);",
          text: "외부 스토어가 알림을 내보내면 Model이 다시 평가되어 최신 스냅샷을 읽고, dispose 시 구독 해제 함수가 호출됩니다.",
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
      summary: "상위 Model이 useModel로 하위 세율 Model의 출력을 읽고 setChildInput으로 하위 입력을 바꿉니다.",
      steps: [
        "'기본 금액 +50'을 눌러 상위 상태 변경만으로 총액이 다시 계산되는지 확인합니다.",
        "'기본 세율 20%'를 눌러 상위가 하위 입력을 바꾸고 총액이 갱신되는지 확인합니다.",
        "'가산율 +1%'를 눌러 하위 내부 상태 변경이 상위로 전파되는지 확인합니다.",
      ],
      why: [
        {
          code: "const [effectiveRate, setChildRate] = Behavon.useModel(taxRateModel);",
          text: "하위 Model의 반환값이 바뀌면 관찰 중인 상위 Model이 자동으로 다시 평가됩니다.",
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
      summary: "2차원 배열에서 특정 칸만 바꾸거나 행을 추가하며 dirty.indices()와 dirty.lengthChanged() 변화를 관찰합니다.",
      steps: [
        "'(0, 1) +1'을 눌러 0번 행만 dirty로 기록되고 길이 변화는 false인지 확인합니다.",
        "'행 추가'를 눌러 새 행 인덱스와 lengthChanged: true가 표시되는지 확인합니다.",
        "'메모 변경'을 눌러 배열을 건드리지 않은 재평가에서는 dirty가 비어 있는지 확인합니다.",
      ],
      why: [
        {
          code: "const [grid, setAt, dirty] = Behavon.useArrayState<GridRows>(INITIAL_GRID);",
          text: "setAt으로 바꾼 경로만 dirty에 기록되며 바뀌지 않은 다른 행 배열의 참조는 그대로 유지됩니다.",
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
      summary: "Float32Array 버퍼를 복사 없이 제자리에서 수정하고 dirty.mark와 dirty.unmark로 변경 알림 범위를 직접 제어합니다.",
      steps: [
        "'1번 칸 +5 (mark)'를 눌러 배열 참조 복사 없이 1번 인덱스가 dirty로 발행되는지 확인합니다.",
        "'3번 칸 +10 (mark)'를 눌러 3번 인덱스가 발행되는지 확인합니다.",
        "'1번 칸 복원 후 unmark'를 눌러 mark 후 같은 경로를 unmark하면 변경 목록에서 빠지는지 확인합니다.",
      ],
      why: [
        {
          code: "setAt.unsafe(({ array, dirty }) => {",
          text: "제자리 갱신에서는 배열 참조가 그대로이므로 dirty.mark로 표시한 경로와 [dirty, values] 의존성으로 변경을 전달합니다.",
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
      summary: "같은 ping을 Slot과 비공개 콜백으로 받습니다. 연결 해제는 Slot에만 적용됩니다.",
      steps: [
        "'핑 보내기'를 눌러 발신 Signal이 수신 Slot으로 전달되어 목록에 쌓이는지 확인합니다.",
        "'연결 끊기' 뒤 다시 핑을 보내세요. Slot 목록은 ping-1에 머물고 useListen 수신 횟수는 1에서 2로 늘어납니다.",
        "'처음부터 다시'를 누르면 새 연결로 다시 시작합니다.",
      ],
      why: [
        {
          code: "Behavon.useListen(src.ping, countPing);",
          text: "같은 ping을 Slot과 비공개 콜백으로 받습니다. 연결 해제는 Slot에만 적용됩니다.",
        },
        {
          code: "const disconnect = Behavon.useConnect(src.ping, dst.onPing);",
          text: "useConnect는 소유 Model이 종료될 때 자동 정리될 뿐 아니라 반환된 함수를 호출해 실행 중에 즉시 연결을 끊을 수도 있습니다.",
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
    guide: { summary: "시작하면 두 수신자가 같은 순번을 받고 정지하면 둘 다 멈춥니다.", steps: ["시작하면 두 수신자가 같은 순번을 받고 정지하면 둘 다 멈춥니다.", "정지 후 다시 시작해 순번을 확인하세요."],
      why: [{ code: "Behavon.useListen(source.tick, receive)", text: "시작하면 두 수신자가 같은 순번을 받고 정지하면 둘 다 멈춥니다." }] },
    create() { return { element: <HeartbeatDemo />, dispose() {} }; },
  },
  {
    id: "basic-deadline",
    guide: { summary: "결제 요청 후 3초 안에 승인하면 만료가 취소됩니다.", steps: ["결제 요청 후 3초 안에 승인하면 만료가 취소됩니다.", "재요청해 기한을 교체하고 만료까지 기다리세요."],
      why: [{ code: "Behavon.useListen(source.expired, receive)", text: "결제 요청 후 3초 안에 승인하면 만료가 취소됩니다." }] },
    create() { return { element: <DeadlineDemo />, dispose() {} }; },
  },
  {
    id: "basic-effect",
    guide: {
      summary: "의존성이 바뀔 때만 이전 정리(cleanup) 함수 뒤에 새 설정(setup) 함수가 실행되는 수명주기를 로그로 확인합니다.",
      steps: [
        "처음 열리면 로그에 'connect:general' 한 줄이 기록되어 있습니다.",
        "'alerts 채널'을 누르면 'disconnect:general' 뒤에 'connect:alerts'가 순서대로 기록됩니다.",
        "'로컬 카운터 +1'을 눌러도 채널 의존성이 같으므로 Effect 로그가 늘어나지 않는지 확인합니다.",
      ],
      why: [
        {
          code: "log.push(`disconnect:${channelName}`);",
          text: "정리 함수는 의존성이 바뀌어 다음 Effect가 돌기 직전과 Model이 dispose될 때 실행됩니다.",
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
      summary: "수동 단계 제어기로 자원의 열기·작업·정상 닫기(작업 대기) 대 강제 중단(즉시 취소)을 비교합니다.",
      steps: [
        "'열기 시작' → '열기 완료'를 차례로 눌러 상태를 open으로 만듭니다.",
        "'작업 시작' 뒤 '정상 닫기 (close)'를 누르고 '작업 완료' → '닫기 완료'를 눌러 작업이 끝난 뒤 닫히는지 확인합니다.",
        "다시 '열기 시작' → '열기 완료' → '작업 시작' 뒤 '강제 중단 (abort)'을 눌러 작업이 ResourceActionSupersededError로 즉시 취소되는지 확인합니다.",
      ],
      why: [
        {
          code: "const [snapshot, session] = Behavon.useResource(SteppedSession, harness);",
          text: "정상 close는 실행 중인 action이 끝날 때까지 기다리고, abort는 즉시 자원을 끊으며 진행 중 action을 무효화합니다.",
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
      summary: "완료 시점을 직접 제어하며 A 다음 B를 요청하고 B 완료 뒤 A를 완료해도 결과는 B로 유지되는 것을 확인합니다.",
      steps: [
        "'A 요청' 다음 'B 요청'을 눌러 A가 superseded로 취소되는 것을 확인합니다.",
        "'B 완료'를 누른 뒤 'A 완료'를 눌러도 최종 표시 결과가 B#2로 유지되는 것을 확인합니다.",
        "'취소된 실행 지연 오류 발생 (late-rejection)'을 눌러 화면 상태 변경 없이 futureDiagnostics에만 기록되는지 확인합니다.",
      ],
      why: [
        {
          code: `{ concurrency: "latest" },`,
          text: "새 실행이 시작되면 이전 실행의 AbortSignal을 즉시 취소하고 뒤늦게 도착한 결과나 오류로 상태를 덮어쓰지 않습니다.",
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
      summary: "A가 진행 중일 때 B를 추가하면 A가 완료되기 전까지 B의 실행 함수가 시작되지 않음을 확인합니다.",
      steps: [
        "'A 추가' 다음 'B 추가'를 눌러 started에는 A#1만 있고 B#2는 queued에 머무는지 확인합니다.",
        "'A 완료'를 눌러 A#1이 끝남과 동시에 B#2가 started로 넘어가는지 확인합니다.",
        "'B 완료'를 눌러 두 작업이 순서대로 완료되는지 확인합니다.",
      ],
      why: [
        {
          code: `{ concurrency: "serial" },`,
          text: "앞선 실행이 끝날 때까지 다음 요청을 대기열에 보관하므로 두 작업의 factory가 동시에 겹쳐 실행되지 않습니다.",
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
      summary: "두 상태를 하나의 트랜잭션으로 잠가 확정(commit)하거나 실패 시 되돌리고(rollback), 확정된 작업만 Undo/Redo합니다.",
      steps: [
        "'30 이동 (commit)'을 눌러 왼쪽 70, 오른쪽 30으로 함께 바뀌고 이력이 남는지 확인합니다.",
        "'200 이동 시도 (rollback)'를 눌러 잔액 부족으로 롤백되고 두 값이 70, 30 그대로인지 확인합니다.",
        "'Undo'와 'Redo'를 눌러 확정된 변경이 한 묶음으로 되돌려지고 다시 적용되는지 확인합니다.",
      ],
      why: [
        {
          code: "Behavon.transaction.rollback(txId);",
          text: "rollback은 같은 트랜잭션 안에서 앞서 수행한 set 변경까지 모두 취소하고 이력에도 남기지 않습니다.",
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
      summary: "조정자가 상태를 직접 잠그지 않고 두 계좌의 응답을 모아 이체를 확정하거나 되돌립니다.",
      steps: [
        "'30 이체'를 눌러 두 잔액이 100과 0에서 70과 30으로 바뀌는지 확인합니다.",
        "'200 이체'를 누릅니다. 입금은 true를 반환하지만 출금은 false를 반환해 두 잔액이 70과 30으로 유지됩니다.",
      ],
      why: [
        {
          code: "let ok = false;",
          text: "응답이 없으면 ok는 false로 남습니다. 합류한 입금의 true는 입금 본문이 성공했다는 뜻이며 바깥 범위가 false를 반환하면 입금도 취소됩니다.",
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
      summary: "무조건 규칙(rl)과 조건부 규칙(crl)으로 크레딧 개찰구를 움직이고 step·apply·rewrite와 trace 기록을 확인합니다.",
      steps: [
        "'크레딧 추가 (apply)'를 한 번 누르고 '문 열기 시도 (apply open-gate)'를 누르면 크레딧이 1개라 열리지 않습니다.",
        "'크레딧 추가 (apply)'를 한 번 더 누른 뒤 '문 열기 시도 (apply open-gate)'를 누르면 크레딧 2개가 조건을 통과해 열립니다.",
        "'통과 (apply pass)'를 누르고 아래 전이 trace에 기록된 적용 규칙 이름을 확인합니다.",
        "'처음부터 다시'를 누른 뒤 '연속 실행 (rewrite 10)'을 누르면 네 규칙(add-credit-0, add-credit-1, open-gate, pass)이 한 번에 적용되고 stuck으로 멈춥니다.",
      ],
      why: [
        {
          code: "const [state, machine] = Behavon.useMachine(TicketGateMachine, initialCredits, { trace: true });",
          text: "trace 옵션을 켜면 적용된 규칙 이름과 전후 Term을 machine.trace.read()로 순서대로 읽을 수 있습니다.",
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
      summary: "감독자 머신이 연결된 대상 머신의 규칙을 실행 중에 교체·추가·삭제하고 q/unquote와 up/down 변환을 확인합니다.",
      steps: [
        "'승인 실행 (metaApply)'을 눌러 draft가 ready로 바뀌는지 확인합니다.",
        "'VIP 승인 규칙 교체 (metaReplaceRule)' 뒤 '초안 복귀 후 1단계 (metaSeq)'를 눌러 vip-ready가 되는지 확인합니다.",
        "'보관 규칙 추가 (metaAddRule)'와 '보관 규칙 제거 (metaDelRule)', '기본 규칙·초안 복원 (controller)'을 차례로 눌러 규칙 목록 변화를 관찰합니다.",
      ],
      why: [
        {
          code: `rl("upgrade-vip", "idle", metaReplaceRule("target", "approve", q(vipApproveRule))),`,
          text: "q(...)로 인용한 규칙을 metaReplaceRule에 넘기면 실행 중인 대상 머신의 규칙을 제자리에서 새 규칙으로 바꿉니다.",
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
      summary: "behavon/inspector로 평가 원인·외부 인과·상태 Diff·오프라인 세션 재생을 확인하고 behavon/eslint 규칙 목록을 조회합니다.",
      steps: [
        "'원인 태그 증가 (withInspectionReason)' 뒤 '세션 재집계 (exportSession)'를 눌러 user-click 원인과 Diff를 확인합니다.",
        "'외부 인과 기록 (+5, recordExternalEvent)' 뒤 '세션 재집계 (exportSession)'를 눌러 외부 이벤트와 인과 기록을 확인합니다.",
        "하단에 공개 Hook 22개와 ESLint 규칙 5개가 함께 표시되는지 확인합니다.",
        "개발 모드에서 '장기 통계 수집 및 병합'을 눌러 A(1, 1ms)와 B(10ms)를 합친 3건의 평균이 4ms이고 각 구간에 2건과 1건이 표시되는지 확인합니다.",
      ],
      why: [
        {
          code: `withInspectionReason("user-click", () => {`,
          text: "상태 변경을 withInspectionReason으로 감싸면 평가 이력과 인과 그래프에 사람이 읽을 수 있는 변경 이유가 함께 남습니다.",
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
      summary: "숫자 하나를 올리고 내리는 가장 작은 Model입니다.",
      steps: [
        "+1과 -1을 눌러 숫자를 바꿉니다.",
        "+5를 누르면 한 번에 5가 오릅니다.",
        "초기화를 누르면 처음 값 0으로 돌아갑니다.",
      ],
      why: [
        {
          code: "const increment = Behavon.useCallback(() => setCount((n) => n + 1), [setCount]);",
          text: "값은 useState 하나에 있고, 버튼은 밖으로 내보낸 Signal만 부릅니다.",
        },
      ],
    },
    create() {
      const counter = Behavon.createModel(Counter, 0);
      return { element: <CounterView counter={counter} />, dispose: () => counter.dispose() };
    },
  },
  {
    id: "selection-lab",
    guide: {
      summary: "원본 데이터로 문자 조인, 연령 순위, 트리, 관계망, 시계열을 비교합니다.",
      steps: ["Object Constancy의 연령을 바꾸고 Collapsible Tree에서 analytics를 펼칩니다.", "Force-Directed Graph에서 인물을 드래그하고 Realtime Horizon Chart의 밴드 수를 바꿉니다."],
      why: [{ code: "branches.selectAll().data(region => region.sites, d => d.id).join(enter => enter.append(() => ({})));", text: "순위 조인 결과를 지역별로 다시 연결합니다." }],
    },
    create() {
      const model = Behavon.createModel(SelectionLab, undefined);
      return { element: <LabScreen model={model} lang="ko" />, dispose: () => model.dispose() };
    },
  },
  {
    id: "todo-list",
    guide: {
      summary: "할 일을 더하고, 끝내고, 걸러 보는 목록입니다.",
      steps: [
        "글을 적고 추가를 누릅니다.",
        "체크 상자를 눌러 끝냅니다. 아래의 'n개 남음'이 줄어듭니다.",
        "'남은 일'과 '완료'를 눌러 목록을 걸러 봅니다.",
        "'완료'를 켠 채 새 할 일을 추가하면 목록에는 보이지 않고 'n개 남음'만 늘어납니다. '전체'를 누르면 보입니다.",
        "'완료 항목 정리'로 끝낸 것을 지웁니다.",
      ],
      why: [
        {
          code: "const [state, dispatch] = Behavon.useReducer(todoReducer, input.initial);",
          text: "모든 변화가 reducer 하나를 거칩니다. 목록, 아래 줄, 입력 칸은 각자 자기 값만 받아 그립니다.",
        },
      ],
    },
    create() {
      const todos = createTodoList(["우유 사기", "책 반납"]);
      return { element: <TodoView app={todos.app} />, dispose: todos.dispose };
    },
  },
  {
    id: "team-board",
    guide: {
      summary: "팀원을 고르고 그 사람에게 할 일을 주는 보드입니다. 팀원, 할 일, 진행률이 서로 다른 Model입니다.",
      steps: [
        "팀원 이름을 누릅니다. 추가 버튼의 글자가 '김에게 추가'로 바뀝니다. 한 번 고르면 고르지 않은 상태로는 돌아갈 수 없습니다.",
        "할 일을 적고 추가합니다.",
        "체크하면 아래 진행률이 바뀝니다.",
        "'서버에서 다시 불러오기'를 누르면 서버에 저장된 목록으로 돌아갑니다. 체크는 서버에 저장되지 않아서 모두 풀립니다.",
      ],
      why: [
        {
          code: "Behavon.useConnect(selected, listener.memberSelected);",
          text: "팀원 Model이 고른 사람을 Signal로 내보내고, 할 일 Model의 Slot이 그것을 받습니다.",
        },
      ],
    },
    create() {
      const team = createTeamBoard({
        members: [{ id: "kim", name: "김" }, { id: "lee", name: "이" }],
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
      summary: "글자를 칠 때마다 검색하고, 새 검색이 시작되면 이전 검색을 취소합니다.",
      steps: [
        "'사과', '배', '포도' 같은 과일 이름을 넣습니다. 0.3초 뒤에 결과가 나옵니다.",
        "'느림'을 넣으면 2초가 걸립니다. 과일 이름이 아니라서 결과는 0건입니다.",
        "'느림'을 넣고 2초가 지나기 전에 '배'로 바꿉니다. 기록에 '취소: 느림'이 남습니다.",
        "글자를 하나 칠 때마다 검색이 시작되고 앞의 검색은 취소되어, 기록이 빨리 길어집니다.",
      ],
      why: [
        {
          code: `{ concurrency: "latest" },`,
          text: "새 실행이 시작되면 아직 끝나지 않은 이전 실행을 취소합니다.",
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
      summary: "파일을 줄 세워 한 번에 하나씩 올립니다.",
      steps: [
        "'a, b, c'를 넣고 올리기를 누릅니다. 하나에 1초씩 차례로 끝납니다.",
        "올라가는 중에 '지금 올리는 파일 취소'를 누릅니다. 그 파일은 취소되고 다음 파일이 이어서 올라갑니다.",
        "'실패.txt, d'를 올립니다. 이름에 '실패'가 들어간 파일만 실패하고 다음 파일은 계속됩니다.",
        "'완료 항목 지우기'는 완료된 줄만 지웁니다. 실패하거나 취소된 줄은 남습니다.",
      ],
      why: [
        {
          code: `{ concurrency: "serial" },`,
          text: "실행을 줄 세워, 앞의 것이 끝난 뒤에 다음 것을 시작합니다.",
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
      summary: "DB 연결을 열고, 조회하고, 조회 중에 취소하거나 연결을 닫습니다.",
      steps: [
        "'연결됨'이 될 때까지 0.5초 기다립니다.",
        "조회를 누르면 2초 뒤에 최소 금액 이상인 주문이 금액이 큰 순서로 나옵니다. 처음 값 10000이면 3건, 0을 넣으면 4건입니다.",
        "다시 조회를 누르고 곧바로 '연결 닫기'를 누릅니다. 조회는 끝까지 가서 결과가 나오고, 그 뒤에 연결이 닫힙니다.",
        "'다시 연결'을 누릅니다.",
        "조회를 누르고 곧바로 취소를 누릅니다. 조회가 취소되면서 연결도 끊깁니다. 다시 조회하려면 '다시 연결'을 눌러야 합니다.",
      ],
      why: [
        {
          code: "const [connection, session] = Behavon.useResource(DbSession, sessionInput);",
          text: "연결은 Resource가 소유합니다. Model은 그 상태(연결 중, 연결됨, 닫힘)를 받아 그립니다.",
        },
        {
          code: "session.abort();",
          text: "취소는 연결을 끊는 것으로 합니다. 끊긴 연결의 조회 결과는 늦게 와도 버려집니다.",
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
      summary: "공급자 세 곳에 같은 견적을 요청하고, 오는 대로 모아 최저가를 고릅니다.",
      steps: [
        "품목에 '펜', 수량에 10을 넣고 요청합니다. 0.4초, 0.9초, 1.5초에 응답이 하나씩 오고 최저가가 1100원, 1000원, 900원으로 바뀝니다.",
        "'나사'를 요청하면 가나상사가 공급 불가로 답합니다. '볼트'는 다라유통, '와셔'는 마바물산이 공급하지 않습니다.",
        "'펜'을 요청하고 응답이 다 오기 전에 '자'를 요청합니다. 앞 요청의 늦은 응답은 목록에 섞이지 않습니다.",
      ],
      why: [
        {
          code: "Behavon.useConnect(board.quoteRequested, supplier.quote);",
          text: "요청 Signal 하나에 공급자 Model의 Slot이 하나씩 연결돼 있습니다. 공급자마다 연결 Model을 하나 둡니다.",
        },
      ],
    },
    create() {
      const quotes = createQuoteRequest([
        { name: "가나상사", priceOf: priceSource(400, 120, "나사") },
        { name: "다라유통", priceOf: priceSource(900, 110, "볼트") },
        { name: "마바물산", priceOf: priceSource(1_500, 100, "와셔") },
      ]);
      return { element: <QuoteView board={quotes.board} />, dispose: quotes.dispose };
    },
  },
  {
    id: "bank-transfer",
    guide: {
      summary: "계좌 사이에 돈을 옮깁니다. 출금, 입금, 수수료, 기록이 한 묶음으로 확정되거나 한꺼번에 되돌려집니다.",
      steps: [
        "김에서 이로 1000원을 보냅니다. 김은 1500원(금액과 수수료 500원)이 줄고 수수료 계좌가 500원 늡니다.",
        "김에서 이로 10000원을 보냅니다. 수수료까지 내기에는 잔액이 모자라 실패하고, 세 계좌 모두 그대로입니다.",
        "다시 1000원을 보냅니다. 성공하면 실패 알림이 사라집니다.",
        "수수료 계좌는 보내는 계좌나 받는 계좌로 쓸 수 없습니다. 고르면 이체가 거절됩니다.",
      ],
      why: [
        {
          code: "source.withdraw(amount + fee);",
          text: "출금을 맨 마지막에 합니다. 출금이 거절되면 같은 transaction 안에서 먼저 한 입금과 기록도 되돌려집니다.",
        },
      ],
    },
    create() {
      const bank = createBank({
        accounts: { kim: { name: "김", balance: 10_000 }, lee: { name: "이", balance: 3_000 }, bank: { name: "수수료", balance: 0 } },
        feeAccount: "bank",
        fee: 500,
      });
      return { element: <BankView bank={bank.bank} accounts={bank.accounts} />, dispose: bank.dispose };
    },
  },
  {
    id: "library-circulation",
    guide: {
      summary: "도서 대출·예약·반납·예약 취소·예약 대출을 여러 Model에 걸친 transaction으로 처리하고, 확정된 작업 단위로 Undo/Redo합니다.",
      steps: [
        "도서 b1, 회원 A로 '대출'을 누릅니다. 이어서 회원 B와 C로 각각 '예약'을 누릅니다.",
        "회원 A로 '반납'을 누릅니다. A의 대출에서 빠지고 첫 번째 예약자 B에게 자동 배정되며, 작업 이력에 하나의 항목으로 남습니다.",
        "'Undo'를 누르면 반납 이전(A 대출 중, 대기열 B·C)으로 한 번에 돌아가고, 'Redo'를 누르면 다시 B 배정 상태가 됩니다.",
        "'처음부터 다시'를 누른 뒤 회원 A로 b1·b2를 대출하고 b3을 대출하면 한도 초과로 실패하고, b3 상태와 작업 이력은 변하지 않습니다.",
      ],
      why: [
        {
          code: "history.record(label, changes);",
          text: "한 transaction 안에서 바뀐 업무 Model들의 변경만 모아 확정될 때 HistoryModel에 하나의 항목으로 기록합니다. 실패하면 롤백되고 이력에 남지 않습니다.",
        },
      ],
    },
    create() {
      const created = createLibrary({
        books: { b1: "컴퓨터 구조", b2: "운영체제", b3: "데이터베이스" },
        members: { A: { name: "회원 A" }, B: { name: "회원 B" }, C: { name: "회원 C" } },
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
      summary: "종목 셋(ACME, BOLT, CORE)과 투자자 넷이 단계마다 주문을 내는 거래소입니다. 같은 시작 조건이면 언제나 같은 결과가 나옵니다.",
      steps: [
        "'다음 단계'를 누릅니다. 가격이 나타납니다. 단계 0에는 가격이 없습니다.",
        "1단계에서는 '무작위 A'와 '무작위 B'만 주문합니다. '추세'와 '역추세'는 직전 가격과 비교해야 해서 2단계부터 주문합니다.",
        "거부 줄의 '보유 부족: ACME 0 < 2'는 가진 것이 0주인데 2주를 팔려 했다는 뜻입니다. '현금 부족'도 왼쪽이 가진 돈, 오른쪽이 필요한 돈입니다.",
        "'처음부터 다시'를 누르고 같은 횟수만큼 '다음 단계'를 누릅니다. 같은 결과가 나옵니다.",
      ],
      why: [
        {
          code: "exchange.execute(current, frozen, orders.toSorted(byTrader));",
          text: "시계 Model이 한 단계의 가격과 주문을 모아 거래소에 넘깁니다. 주문은 투자자 순서로 하나씩 체결되거나 거부됩니다.",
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
      summary: "빨강, 초록, 노랑을 도는 신호등입니다. 어느 색에서든 고장 날 수 있습니다.",
      steps: [
        "다음을 세 번 눌러 한 바퀴 돕니다.",
        "'고장 내기'를 누릅니다. 어느 색이었든 점멸이 됩니다.",
        "점멸 중에는 다음과 '고장 내기'가 눌리지 않습니다. 화면이 고장 상태에서 두 버튼을 막고, Model의 `next`도 점멸 상태에서는 `step()`을 부르지 않습니다.",
        "수리를 누르면 빨강부터 다시 시작합니다.",
      ],
      why: [
        {
          code: `rl("fail", term("light", v("Color")), "blinking"),`,
          text: "규칙 하나가 어느 색에나 맞습니다. Color 자리에는 무엇이 와도 됩니다.",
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
      summary: "동전을 넣으면 열리고, 한 사람이 지나가면 다시 잠기는 개찰구입니다.",
      steps: [
        "잠긴 채 밀기를 누릅니다. 지나가지 못합니다.",
        "'동전 넣기'를 누르고 밀기를 누릅니다. 통과가 1명이 되고 다시 잠깁니다.",
        "'동전 넣기'를 두 번 누릅니다. 두 번째 동전은 돌려줍니다.",
        "맨 아래 줄은 방금 누른 입력이 어떻게 처리됐는지 보여 줍니다.",
      ],
      why: [
        {
          code: `rl("unlock", bag("locked", "coin"), "unlocked"),`,
          text: "잠김과 동전이 함께 있어야 맞는 규칙입니다. 입력은 상태에 들어갔다가 규칙에 한 번 쓰이고 없어집니다.",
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
      summary: "동전, 재고, 나온 음료가 모두 한 묶음 안의 토큰인 자판기입니다. 콜라는 동전 둘, 물은 동전 하나입니다.",
      steps: [
        "동전 하나를 넣고 콜라를 누릅니다. 아무 일도 없습니다. 아래에 까닭이 나옵니다.",
        "동전을 하나 더 넣고 콜라를 누릅니다. 동전 둘과 재고 하나가 줄고 콜라가 나옵니다.",
        "콜라를 한 번 더 사면 재고가 0이 됩니다. 그 뒤에는 동전이 있어도 콜라를 살 수 없습니다.",
        "반환을 누르면 남은 동전을 모두 돌려받습니다. 동전이 없으면 아무 일도 없습니다.",
      ],
      why: [
        {
          code: `rl("buy-cola", bag("coin", "coin", "cola-stock"), "cola"),`,
          text: "동전 둘과 콜라 재고 하나가 모두 있어야 맞습니다. 돈이 충분한지 따로 검사하는 코드는 없습니다.",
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
      summary: "4층 건물의 엘리베이터입니다. 호출된 층으로 한 층씩 움직입니다.",
      steps: [
        "'3층 호출'을 누릅니다. 호출에 3이 생기고 엘리베이터는 아직 움직이지 않습니다.",
        "'한 단계 진행'을 두 번 눌러 3층으로 갑니다.",
        "한 번 더 누르면 3층에 멈추고 호출이 지워집니다.",
        "'1층 호출'과 '4층 호출'을 누르고 진행합니다. 가까운 4층부터 갑니다.",
        "지금 있는 층을 호출하면 움직이지 않고 호출만 지워집니다. 같은 층을 두 번 호출하면 호출이 둘 쌓여 두 번 멈춥니다.",
      ],
      why: [
        {
          code: `crl("up-2", bag(at(2), call(v("Target"))), bag(at(3), call(v("Target"))), (bindings) => target(bindings) > 2),`,
          text: "조건이 갈 수 있는 방향의 호출만 남기고, 그중 가까운 호출을 고릅니다.",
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
      summary: "전원이 켜져 있을 때만 재생, 일시정지, 정지가 있는 플레이어입니다.",
      steps: [
        "전원이 꺼져 있으면 재생과 정지가 눌리지 않습니다.",
        "'전원 켜기'를 누릅니다. 정지 상태로 켜집니다.",
        "재생, 일시정지, '이어서 재생'을 차례로 누릅니다. 버튼 하나가 상태에 따라 이름이 바뀝니다.",
        "재생 중에 '전원 끄기'를 누르고 다시 켭니다. 정지 상태에서 시작합니다.",
      ],
      why: [
        {
          code: `rl("power-off", term("on", v("Mode")), "off"),`,
          text: "어느 모드에서든 꺼집니다. 모드는 on(...) 안에만 있어서 꺼지면 사라집니다.",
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
      summary: "주문의 단계(결제, 배송, 환불)가 규칙이고, 정책이 실행 중인 주문의 규칙을 더하거나 뺍니다. '머신의 상태'의 {...}는 묶음이고 item(book, 1)은 책 1권입니다.",
      steps: [
        "결제를 누릅니다. 상태가 '결제됨'이 됩니다.",
        "'환불 (규칙 없음)'을 누릅니다. 아무 일도 없습니다. 지금 있는 규칙에 refund가 없기 때문입니다.",
        "'환불 허용'을 누릅니다. 지금 있는 규칙에 refund가 생깁니다. 이미 허용돼 있으면 아무 일도 없습니다.",
        "환불을 누릅니다. 이제 됩니다.",
        "'처음부터 다시'를 누르고, 결제 뒤에 '배송 보류'를 누릅니다. 규칙에서 ship이 사라지고 배송이 듣지 않습니다.",
      ],
      why: [
        {
          code: `term("done", "allow-refund", metaAddRule("order", q(refundRule))),`,
          text: "정책의 이 규칙이 적용되면 주문 머신에 refund 규칙이 더해집니다. 규칙도 주고받을 수 있는 값입니다.",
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
      summary: "참·거짓 식을 논리 법칙으로 줄입니다. !는 '아니다', &는 '그리고', |는 '또는'이고, p와 q는 값을 모르는 명제입니다.",
      steps: [
        "'한 단계'를 누를 때마다 법칙 하나가 적용되고, 아래에 '법칙 이름: 그 뒤의 식'이 기록됩니다.",
        "'끝까지'를 누르면 더 줄일 것이 없을 때까지 갑니다.",
        "'한 단계'만 누를 때는, 더 줄일 것이 없는지를 한 번 더 눌러 봐야 알 수 있습니다. 그때 버튼이 꺼집니다.",
      ],
      why: [
        {
          code: `rl("not-not", not(not(v("P"))), v("P")),`,
          text: "법칙 하나가 규칙 하나입니다. '아니다'의 '아니다'는 없애도 되고, 식 안쪽에서도 적용됩니다.",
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
      summary: "숫자를 zero에 s를 몇 번 씌웠는가로 적고(2는 s(s(zero))), 덧셈과 곱셈을 규칙 네 개로 계산합니다. 언어의 숫자 연산을 쓰지 않습니다.",
      steps: [
        "'한 단계'를 몇 번 누릅니다. 지금 식이 한 번에 한 곳씩 바뀝니다.",
        "계산을 누르면 끝까지 가서 3 * 4 = 12가 나옵니다.",
        "결과가 나오면 버튼이 꺼집니다.",
      ],
      why: [
        {
          code: `rl("plus-succ", term("plus", succ(v("M")), v("N")), succ(term("plus", v("M"), v("N")))),`,
          text: "(M + 1) + N은 (M + N) + 1입니다. 이 규칙이 왼쪽 수를 하나씩 줄입니다.",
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
      summary: "타입 없는 람다 항을 줄입니다. \\x.본문은 x를 받는 함수, (f a)는 f에 a를 넣는 것, 본문[x:=a]는 본문의 x를 a로 바꾸는 중이라는 뜻입니다. 처음 항은 첫째 인자를 돌려주는 함수에 \\x.x와 z를 차례로 넣은 것입니다.",
      steps: [
        "'한 단계'를 누를 때마다 치환이 한 겹씩 안으로 들어갑니다.",
        "'50단계'를 누르면 \\x.x가 남습니다.",
        "'여기까지 줄였습니다'는 더 줄일 것이 남았는지 아직 모른다는 뜻입니다. 한 번 더 누르면 알 수 있습니다.",
      ],
      why: [
        {
          code: `rl("beta", app(term("lam", v("N"), v("B")), v("A")), subst(v("B"), v("N"), v("A"))),`,
          text: "함수에 인자를 넣는 일을 치환으로 바꿉니다. 나머지 규칙이 치환을 한 겹씩 수행합니다.",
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
      summary: "'누가 누구의 부모다'라는 사실에서 모든 조상 관계를 끌어냅니다.",
      steps: [
        "추론을 누릅니다. 끌어낸 사실에 조상 관계 여섯 개가 생깁니다.",
        "한 번 더 누릅니다. 달라지지 않습니다.",
        "부모에 joe, 자식에 kim을 넣고 '사실 추가'를 누른 뒤 추론을 누릅니다. kim의 조상 넷이 더해집니다.",
        "이미 있는 사실은 다시 추가할 수 없습니다.",
      ],
      why: [
        {
          code: `(b) => !hasAncestor(b.get("Rest"), b.get("X"), b.get("Z")),`,
          text: "조건이 이미 있는 사실을 걸러 냅니다. 그래서 새로 더할 것이 없으면 멈춥니다.",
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
      summary: "재료는 쓰면 없어지는 부엌입니다. 달걀 하나로 반죽과 팬케이크 반죽을 둘 다 만들 수는 없습니다.",
      steps: [
        "반죽을 누릅니다. 밀가루와 달걀이 하나씩 줄고 반죽이 생깁니다.",
        "'팬케이크 반죽'을 누릅니다. 달걀이 없어 못 만듭니다.",
        "빵을 누릅니다. 반죽은 없어지고 오븐은 남습니다.",
        "'처음부터 다시'를 누르고 이번에는 '팬케이크 반죽'부터 만듭니다. 이번에는 반죽을 못 만듭니다.",
      ],
      why: [
        {
          code: `rl("bread", bag("oven", "dough"), bag("oven", "bread")),`,
          text: "오븐은 양쪽에 적혀 있어 남고, 반죽은 왼쪽에만 있어 없어집니다.",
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
      summary: "숫자 격자(Cells)의 행별 합계를 그룹 표(Groups)가 읽습니다. 바뀐 행만 다시 더하고, 합계가 그대로면 그룹 표는 다시 평가되지 않습니다.",
      steps: [
        "셀 표에서 1행 1열을 누릅니다. 1행 합계와 전체가 1이 되고, '다시 더한 행'에 1행만 나옵니다.",
        "이름에 매출을 넣고 행에서 2행을 고른 뒤 '이름 바꾸기'를 누릅니다. 2행 이름만 바뀌고 '다시 더한 행'은 그대로입니다.",
        "이름에 비용을 넣고 '그룹 추가'를 누릅니다. 두 표에 3행이 생기고 '다시 더한 행'에 3행이 나옵니다.",
      ],
      why: [
        {
          code: `for (const r of dirty.indices()) next[r] = sumRow(rows[r]);`,
          text: "dirty.indices()가 바뀐 행만 알려 주므로 그 행만 다시 더합니다.",
        },
        {
          code: `return same ? previous : next;`,
          text: "합계가 모두 그대로면 이전 배열을 돌려줍니다. 결과값이 같으니 useModel로 읽는 Groups는 다시 평가되지 않습니다.",
        },
        {
          code: `setTitleAt([row], title);`,
          text: "이름 바꾸기는 Groups의 state만 바꿉니다. setCellsInput을 부르지 않으니 Cells는 그대로입니다.",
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
      summary: "숫자 격자(Cells)와 그룹 표(Groups)는 서로를 모릅니다. 바깥의 배선 Model이 Signal을 Slot에 이어, 합계가 바뀐 행만 묶어 알리고 받는 쪽이 자기 배열을 고칩니다.",
      steps: [
        "이름에 C를 넣고 '그룹 추가'를 누릅니다. 그룹 표에 C가 생기고 셀 표에도 3행이 생깁니다.",
        "셀 표에서 3행 2열을 두 번 누릅니다. 받은 알림에 '3행 합계 1', '3행 합계 2'가 차례로 쌓이고 C의 합계가 2가 됩니다.",
        "이름에 D를 넣고 '그룹 추가'를 누릅니다. 4행이 생기지만 합계가 0 그대로라 받은 알림은 늘지 않습니다.",
      ],
      why: [
        {
          code: `Behavon.useConnect(c.rowsChanged, g.applyRowDeltas);`,
          text: "Cells가 보내는 rowsChanged를 Groups의 applyRowDeltas에 잇습니다. 두 Model 어디에도 상대의 이름이 없습니다.",
        },
        {
          code: `if (deltas.length > 0) rowsChanged(deltas);`,
          text: "확정 뒤 Effect에서 dirty 경로만 다시 더하고, 합계가 달라진 행이 있을 때만 알립니다.",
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
      summary: "주문 워크플로우의 단계가 머신의 전이 규칙이고, 정책 명령이 실행 중에 새 전이 규칙을 컴파일해 설치합니다.",
      steps: [
        "'pay 진행'을 누릅니다. 현재 단계가 pay가 됩니다.",
        "'배송 전 검수 삽입'을 누릅니다. 프로세스가 order -> pay -> inspect -> ship이 됩니다.",
        "'배송 전 검수 삽입'을 한 번 더 누릅니다. 거부 사유에 duplicate-stage가 나옵니다.",
        "'ship 진행'을 누릅니다. inspect를 거치지 않았으므로 현재 단계가 그대로 pay입니다.",
        "'inspect 진행'과 'ship 진행'을 차례로 누르면 ship까지 갑니다.",
      ],
      why: [
        {
          code: `<button type="button" onClick={() => workflow.insertBefore("ship", "inspect")}>`,
          text: "정책 명령 하나가 컴파일러 머신을 거쳐 실행 중인 워크플로우 머신의 전이 규칙을 바꿉니다.",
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
      summary: "목표·해결 방식·결말 사이의 제약을 전파해, 고를 수 없는 값은 끄고 하나만 남은 값은 자동 확정합니다. 설계 모드를 바꾸면 장르 제약이 바뀝니다.",
      steps: [
        "목표에서 '탈출'을 누릅니다. 해결 방식의 '대결'이 꺼집니다.",
        "결말에서 '진실 공개'를 누릅니다. 해결 방식이 '협상 [자동 확정]'이 되고 '잠입'이 꺼집니다.",
        "'진실 공개 [선택]'을 눌러 선택을 풉니다. '잠입'이 다시 켜집니다.",
        "'비극적 서사'를 누릅니다. 결말이 '진실 공개 [자동 확정]'이 됩니다.",
      ],
      why: [
        {
          code: `onClick={() => designer.setMode(mode)}`,
          text: "모드 버튼은 실행 중인 제약 머신의 장르 규칙을 바꾸고, 바뀐 규칙으로 다시 전파합니다.",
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
      summary: "레시피(지속 문맥 Γ)와 재료(선형 문맥 Δ)로 목표를 증명할 수 있는지 순수 rl 규칙으로 찾습니다. 재료는 한 번 쓰면 없어집니다.",
      steps: [
        "'질의 실행'을 누릅니다. 결과가 '증명 성공'이고, 탐색 이력에 첫 해가 415번째 이력이라고 나옵니다.",
        "'탐색 전략 전환'을 누르고 '질의 실행'을 누릅니다. 전략이 bfs가 되고, 해는 같지만 첫 해가 478번째 이력으로 바뀝니다.",
        "'bread에 inspect 요구 추가'를 누른 뒤 '질의 실행'을 누릅니다. bread를 만드는 데 inspect가 필요해져 '증명 실패'가 됩니다.",
        "'초기화'를 누르고 '질의 실행'을 누르면 다시 '증명 성공'입니다.",
      ],
      why: [
        {
          code: `<button type="button" onClick={() => demo.requireInspect()}>`,
          text: "실행 중인 프로그램(레시피 규칙)을 다른 머신이 고쳐 씁니다. 다음 질의부터 바뀐 레시피로 증명합니다.",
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
      summary: `선형논리 레시피 증명의 해석기를 따로 짠 오라클과 비교하고, 선형논리 성질 ${LOLLI_PROPERTIES.length}개를 시드로 생성한 질의로 검사합니다. 같은 시드면 같은 질의가 나옵니다.`,
      steps: [
        "'질의 하나 뽑아 비교'를 누릅니다. Γ#2 Δ#0 goal#39가 뽑히고, 해석기와 오라클 모두 '해 없음'이라 판정이 '일치'입니다.",
        "'질의 하나 뽑아 비교'를 한 번 더 누릅니다. Γ#3 Δ#1 goal#43이 뽑히고, 두 쪽 모두 'X = a, Y = _0'입니다.",
        "'모음 전체 비교'를 누릅니다. 1020개를 모두 비교해 증명 가능 207개, 불일치 0개이고, '1번째 실행'과 걸린 시간이 나옵니다. 한 번 더 누르면 결과는 같고 '2번째 실행'이 됩니다.",
        `'모든 속성 검사'를 누릅니다. ${LOLLI_PROPERTIES.length}개 속성이 모두 '통과 (${PROPERTY_CASES}개, …)'이고, 속성마다 '1번째 실행'과 걸린 시간, 전체 검사의 실행 횟수와 걸린 시간이 나옵니다.`,
        "시드에 7을 넣고 '시드 적용'을 누릅니다. 검사 결과가 '검사 전'으로 돌아가고, 개수 속성의 '검사'를 누르면 시드 9로 통과합니다.",
      ],
      why: [
        {
          code: `<button type="button" onClick={() => demo.compareAll()}>`,
          text: "해석기는 rl 규칙으로 증명을 찾고, 오라클은 같은 의미론을 TypeScript 재귀로 따로 구현했습니다. 둘이 같은 질의에 같은 해 치환을 내는지 1020개 질의 모두에서 비교합니다.",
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
      summary: "규칙을 검사하고 뒤집는 일도 리라이팅 규칙이 합니다. 만든 규칙은 대상 머신에 설치됩니다. 대상 머신의 처음 항은 g(42)입니다.",
      steps: [
        "'f(X) → g(X) 반전'을 누릅니다. undo 규칙이 생성되어 설치되고, 대상 머신의 규칙에 undo가 나옵니다.",
        "'대상 한 단계'를 누릅니다. 대상 머신의 항이 f(42)가 됩니다.",
        "'f(X, Y) → g(X) 반전'을 누릅니다. 뒤집으면 Y가 어디서 오는지 알 수 없어 거부됩니다.",
      ],
      why: [
        {
          code: `const lossy = rl("lossy", term("f", v("X"), v("Y")), term("g", v("X")));`,
          text: "뒤집은 규칙의 오른쪽 변수가 왼쪽에 모두 있는지를 컴파일러 머신의 규칙이 검사합니다. 이 규칙을 뒤집으면 Y가 왼쪽에 없으므로 거부됩니다.",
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
      summary: "리라이팅 규칙을 해석하는 인터프리터를 순수 rl 규칙만으로 만들었습니다. 화면의 규칙 두 개와 처음 항을 인코딩해 인터프리터 머신에서 실행합니다.",
      steps: [
        "'연료 10으로 실행'을 누릅니다. 상태가 stuck이고 결과 항이 wrap(same(k), diff(x, y))입니다.",
        "적용 순서에 dup @ [0], other @ [1]이 차례로 나옵니다.",
        "'연료 1로 실행'을 누릅니다. 한 번만 적용하고 상태가 limit이 됩니다.",
      ],
      why: [
        {
          code: `rl("dup", term("pair", v("X"), v("X")), term("same", v("X"))),`,
          text: "같은 변수 X가 두 번 나오는 규칙입니다. 인터프리터 규칙이 두 자리를 구조 비교해 같을 때만 적용합니다. 그래서 pair(k, k)는 same이 되고 pair(x, y)는 diff가 됩니다.",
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
      summary: "어떤 규칙을 언제 적용할지를 전략 Term으로 적고 규칙으로 해석합니다. 최적화도 전략 Term을 리라이팅하는 별도 머신입니다. 대상 머신은 a → b → c입니다.",
      steps: [
        "'repeat(step)'을 누릅니다. 더 적용할 것이 없을 때까지 적용해 success: c, 2번 적용입니다.",
        "'seq(skip, seq(apply(ab), skip))'을 누릅니다. 최적화한 전략은 apply(ab)이고, 두 실행 모두 success: b입니다.",
        "'limit(1, seq(skip, apply(ab)))'을 누릅니다. 최적화한 전략이 적은 것과 같고, 두 실행 모두 apply 전에 예산이 바닥나 exhausted: a입니다.",
      ],
      why: [
        {
          code: `{ name: "limit(1, seq(skip, apply(ab)))", strategy: sLimit(1, sSeq(sSkip(), sApply("ab"))) },`,
          text: "limit 안에서는 생성자에 들어갈 때마다 예산이 줄어듭니다. skip을 없애면 결과가 달라지므로 최적화는 limit 본문을 고치지 않습니다.",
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
      summary: "하나의 도메인 Model(Thermostat)에 MVP(Passive View), MVVM(ViewModel), MVA(Adapter)를 동시에 붙여 비교합니다.",
      steps: [
        "MVP 패널에서 '절전 (19°C)'을 누릅니다. 세 패널이 모두 19°C 냉방 상태로 함께 바뀝니다.",
        "MVVM 패널에서 '+1°C'를 누릅니다. 세 패널이 모두 20°C 유지(대기) 상태로 바뀝니다.",
        "MVA 패널에서 '+1°C'를 누릅니다. Adapter가 중재해 세 패널이 모두 21°C 난방 상태로 바뀝니다.",
      ],
      why: [
        {
          code: "const viewModel = Behavon.createModel(ThermostatViewModel, thermostat);",
          text: "도메인 Model을 고치지 않고도 MVP(명령형 Passive View), MVVM(useModel+Snapshot), MVA(양방향 Adapter)를 같은 인스턴스에 붙일 수 있습니다.",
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
      summary: "같은 월드 인터페이스와 네 가지 갱신 전략(plain·array·batch·ecs)으로 여덟 가지 시뮬레이션을 실행합니다.",
      steps: [
        "상태 전환에서 중심과 반경을 정해 영역 전환을 누르세요. 한 번 더 누르면 활성 상태가 돌아옵니다.",
        "한 틱 실행으로 한 번 진행하거나 재생과 일시 정지로 자동 진행을 조작하세요.",
        "체크포인트를 저장하고 갱신 전략을 바꾼 뒤 복원하세요. 저장한 틱에서 다음 틱을 실행할 수 있습니다.",
        "킥볼이나 보이드 생태계 등 다른 시뮬레이션을 고르고 해당 조작을 사용해 보세요.",
      ],
      why: [
        {
          code: "export function EcsExample() {",
          text: "두 언어가 같은 실험실 화면을 사용합니다. 각 시뮬레이션은 선택한 전략으로 실행되고 완료된 틱의 프레임을 표시합니다.",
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
      summary: "대전략 게임의 모델 계산과 같은 형태의 검증 부하에서, 기준 구현 R0와 Behavon 구현 R1을 작은 월드로 함께 돌려 매 Tick 발행 상태를 대조합니다. 규모별 측정은 Node 실행기(run.mjs)로 따로 합니다.",
      steps: [
        "저장소 방식 array, 일수 3 그대로 '대조 실행'을 누릅니다. 비교한 Tick 72, 판정 '일치', 발행된 프레임 72가 나옵니다.",
        "저장소 방식을 label로, 다음에 row로 바꿔 다시 실행합니다. 판정은 '일치'이고 마지막 상태 요약값은 array와 같습니다.",
      ],
      why: [
        {
          code: "compareR0R1(strategy, days).then(",
          text: "버튼은 r1.test.ts와 같은 대조를 실행합니다. R0와 R1을 같은 Tick 수만큼 진행하고, 매 Tick R1이 발행한 상태의 요약값을 R0와 비교하며, 하루마다 정답 조건을 검사합니다. Tick 하나에 프레임 하나가 발행되므로 발행된 프레임 수는 Tick 수와 같습니다.",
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
      summary: "운영 빌드에서 Behavon, Zustand, Redux Toolkit을 기본 21개와 확장 39개 조건으로 비교합니다.",
      steps: [
        "부하와 반복 횟수를 선택하고 21개 모두 실행을 누릅니다.",
        "1번의 최종 발행과 2번의 단일 구독·최종 조회·이중 구독을 비교합니다.",
        "3·4번의 준비 시간과 리스너 검사 횟수를 비교하고, 5번은 집계 방식별로 같은 표 안에서 비교합니다.",
        "6A에서 계좌별 중간 불일치와 완료 판정을 따로 확인하고, 7번의 비대상 렌더 횟수를 확인합니다.",
        "확장 8–20을 선택하고 39개 조건을 실행합니다. 15번은 기본 1초이며 20번은 탭을 화면에 유지합니다.",
      ],
      why: [
        {
          code: "model.finish();",
          text: "순수 계산에서는 마지막 갱신이 끝난 뒤에만 검증값을 발행합니다.",
        },
      ],
    },
    create() {
      return {
        element: <>
          <a href="./benchmark.html" target="_blank" rel="noopener">운영 빌드로 새 탭에서 열기</a>
          <iframe title="Production benchmark" src="./benchmark.html" style={{ width: "100%", height: "80vh", border: 0 }} />
        </>,
        dispose() {},
      };
    },
  },
  {
    id: "chat",
    guide: {
      summary: "useResource로 WebSocket 연결을 열고 메시지를 주고받으며, 서버 끊김 이유를 표시하고 다시 연결합니다.",
      steps: [
        "열고 0.1초 기다리면 상태가 '연결됨'이 되고 안내 메시지가 도착합니다.",
        "메시지를 입력하고 보내기를 누르면 내 이름으로 메시지가 추가됩니다.",
        "'/끊기'를 보내면 서버 연결 끊김(1006)이 재현되고, '다시 연결'을 누르면 다시 접속합니다.",
      ],
      why: [
        {
          code: "const [connection, socket] = Behavon.useResource(ChatSocket, socketInput);",
          text: "소켓의 열기·메시지 구독·정상 종료와 강제 정리를 Resource 하나가 맡고 Model이 종료되면 소켓도 함께 정리됩니다.",
        },
      ],
    },
    create() {
      const factory = createDemoChatSocketFactory();
      const chat = Behavon.createModel(Chat, {
        url: "wss://demo.behavon.local/room",
        name: "김",
        createSocket: factory.createSocket,
      });
      return { element: <ChatView chat={chat} />, dispose: () => chat.dispose() };
    },
  },
  {
    id: "api-server",
    guide: {
      summary: "HTTP 요청을 요청 객체(input, reply, reject)로 바꿔 Gateway Signal에서 UserService Slot으로 전달해 가입·로그인·내 정보를 처리합니다.",
      steps: [
        "로그인 전 '내 정보 (GET /me)'를 누르면 401 UNAUTHORIZED 응답이 기록됩니다.",
        "'회원 가입 (POST /users)'에 이어 '로그인 (POST /sessions)'을 누르면 세션 토큰이 발급됩니다.",
        "다시 '내 정보 (GET /me)'를 누르면 200 응답과 가입한 회원 정보가 반환됩니다.",
      ],
      why: [
        {
          code: "Behavon.useConnect(gateway.register, service.register);",
          text: "Routes Model이 Gateway의 각 공개 Signal을 UserService의 Slot 하나에 연결해 HTTP 계층과 도메인 서비스를 분리합니다.",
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
      summary: "서로를 모르는 편집·버전·읽기전용 Subject 세 개를 부모 Weaving Model이 Correspondence·Merge·Override로 합성합니다.",
      steps: [
        "'내용 추가'를 누른 뒤 '저장'을 누르면 저장 Signal이 버전 기록 Slot과 병합되어 v2가 기록됩니다.",
        "'읽기 전용 잠금'을 누른 뒤 '내용 추가'를 누르면 Override 규칙이 편집을 막고 차단된 시도에 edit을 남깁니다.",
        "'잠금 해제'를 누르고 'v1 복원'을 누르면 처음 본문으로 돌아가고 새 버전이 기록됩니다.",
      ],
      why: [
        {
          code: "const view = useSyncExternalStore(Behavon.subscribe(doc.view), Behavon.getSnapshot(doc.view));",
          text: "두 Subject를 한 줄도 고치지 않고 Weaving Model의 단일 DocumentPort만으로 편집·버전·잠금 상태를 합성해 구독합니다.",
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
      summary: "순수 계좌(Player)는 역할을 모르고, BankContext와 TransactionContext가 저축·출금·입금 Role을 동적으로 바인딩·전환합니다.",
      steps: [
        "'저축 바인딩 (10%)' 뒤 '이자 지급'을 눌러 A-1 계좌 잔액이 1000에서 1100으로 오르는지 확인합니다.",
        "'역할 이체 실행'을 눌러 A-1에서 B-1로 300을 이체하고 두 계좌가 800, 800이 되는지 확인합니다.",
        "한도를 100으로 낮춘 뒤 '역할 이체 실행'을 누르면 한도 초과로 원자적 롤백되고, '저축 해제'를 눌러도 잔액은 유지됩니다.",
      ],
      why: [
        {
          code: "onClick={() => bank.bindSavings(targetAccount, 0.1)}",
          text: "Account 본체를 고치지 않고 Context가 Role 인스턴스를 동적으로 생성·해제하며 다중 구독 Snapshot으로 상태를 동기화합니다.",
        },
      ],
    },
    create() {
      const alice = Behavon.createModel(RoleAccount, { id: "A-1", owner: "김", initialBalance: 1_000 });
      const bob = Behavon.createModel(RoleAccount, { id: "B-1", owner: "이", initialBalance: 500 });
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
