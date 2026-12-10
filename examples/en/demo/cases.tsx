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
    label: "Counter",
    guide: {
      summary: "The smallest Model: one number that goes up and down.",
      steps: [
        "Click +1 and -1 to change the number.",
        "+5 adds five at once.",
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
    id: "todo-list",
    label: "Todo list",
    guide: {
      summary: "A list where you add tasks, complete them, and filter them.",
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
    label: "Team board",
    guide: {
      summary: "A board where you pick a member and give them tasks. The members, the tasks, and the progress are separate Models.",
      steps: [
        "Click a member. The add button changes to 'Add for Kim'. Once someone is picked you cannot go back to nobody.",
        "Type a task and add it.",
        "Tick it and the progress below changes.",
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
      return { element: <BoardView board={team.board} />, dispose: team.dispose };
    },
  },
  {
    id: "search",
    label: "Search",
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
    label: "Upload queue",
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
    label: "DB session",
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
    label: "Quote request",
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
    label: "Bank transfer",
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
    label: "Library circulation",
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
    label: "Market simulation",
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
    label: "Traffic light",
    guide: {
      summary: "A traffic light that cycles red, green, yellow. It can break at any color.",
      steps: [
        "Click Next three times to go around once.",
        "Click Break it. Whatever the color was, it becomes Blinking.",
        "While blinking, Next and Break it are disabled, because no rule matches.",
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
    label: "Turnstile",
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
    label: "Vending machine",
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
    label: "Elevator",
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
    label: "Media player",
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
    label: "Reflective order",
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
    label: "Boolean simplifier",
    guide: {
      summary: "Simplifies a true/false expression with the laws of logic. ! is 'not', & is 'and', | is 'or', and p and q are propositions whose value is not known.",
      steps: [
        "Each click of One step applies one law and records 'law: the expression after it' below.",
        "To the end goes on until nothing is left to simplify.",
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
    label: "Peano arithmetic",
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
    label: "Lambda calculus",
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
    label: "Forward chaining",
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
    label: "Linear logic kitchen",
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
    label: "Grid rollup",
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
    label: "Grid events",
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
];
