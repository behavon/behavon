import type { ReactElement } from "react";
import Behavon from "behavon";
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
import { databaseDriver, priceSource, searchApi, uploadApi } from "./browser-services";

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
  readonly guide: DemoGuide;
  create(): DemoInstance;
}

export const demoCases: readonly DemoCase[] = [
  {
    id: "counter",
    label: "카운터",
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
    id: "todo-list",
    label: "할 일 목록",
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
    label: "팀 보드",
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
      return { element: <BoardView board={team.board} />, dispose: team.dispose };
    },
  },
  {
    id: "search",
    label: "검색",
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
    label: "업로드 대기열",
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
    label: "DB 세션",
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
    label: "견적 요청",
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
    label: "계좌 이체",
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
    label: "도서관 대출·반납·예약 대기",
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
    label: "거래소 시뮬레이션",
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
    label: "신호등",
    guide: {
      summary: "빨강, 초록, 노랑을 도는 신호등입니다. 어느 색에서든 고장 날 수 있습니다.",
      steps: [
        "다음을 세 번 눌러 한 바퀴 돕니다.",
        "'고장 내기'를 누릅니다. 어느 색이었든 점멸이 됩니다.",
        "점멸 중에는 다음과 '고장 내기'가 눌리지 않습니다. 맞는 규칙이 없기 때문입니다.",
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
    label: "개찰구",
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
    label: "자판기",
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
    label: "엘리베이터",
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
    label: "미디어 플레이어",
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
    label: "반사적 주문",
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
    label: "참·거짓 식 줄이기",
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
    label: "페아노 산술",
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
    label: "람다 대수",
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
    label: "사실에서 결론 끌어내기",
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
    label: "재료를 쓰는 부엌",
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
    label: "격자 합계 모으기",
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
    label: "격자 변화 알리기",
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
];
