// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoCases } from "./cases";
import { createDemoHost } from "./demo-host";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Follows the "things to try" of a guide on the real demo case, in the order the guide gives them.
// The cases whose guide is followed by their own screen test are not repeated here.

let container: HTMLElement;
let host: ReturnType<typeof createDemoHost>;

/** Lets `ms` of the fake services' time pass. */
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
});

async function open(id: string) {
  await act(async () => {
    host.show(id);
  });
  await wait(1);
}

const all = (selector: string) => [...container.querySelectorAll(`[data-case] ${selector}`)];
const texts = (selector: string) => all(selector).map((item) => item.textContent);
const text = (selector: string) => container.querySelector(`[data-case] ${selector}`)?.textContent;
const button = (label: string) => all("button").find((item) => item.textContent === label) as HTMLButtonElement;

async function click(target: string | Element) {
  const element = typeof target === "string" ? button(target) : target;
  expect(element, String(target)).toBeDefined();
  await act(async () => {
    (element as HTMLElement).click();
  });
  await wait(1);
}

async function type(label: string, value: string) {
  const field = container.querySelector(`[data-case] input[aria-label='${label}']`) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(1);
}

async function choose(label: string, value: string) {
  const field = container.querySelector(`[data-case] select[aria-label='${label}']`) as HTMLSelectElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await wait(1);
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  host = createDemoHost(container, demoCases);
});

afterEach(async () => {
  await act(async () => host.dispose());
  container.remove();
  vi.useRealTimers();
});

describe("the things to try of a demo guide", () => {
  it("counter", async () => {
    await open("counter");
    const count = () => text("output");
    await click("+1");
    expect(count()).toBe("1");
    await click("-1");
    expect(count()).toBe("0");
    await click("+5");
    expect(count()).toBe("5");
    await click("초기화");
    expect(count()).toBe("0");
  });

  it("todo-list", async () => {
    await open("todo-list");
    const items = () => texts("li label");
    const left = () => text("footer span");
    await type("할 일", "빨래하기");
    await click("추가");
    expect(items()).toHaveLength(3);
    expect(left()).toBe("3개 남음");

    await click(all("li input[type='checkbox']")[0] as Element);
    expect(left()).toBe("2개 남음");

    await click("남은 일");
    expect(items()).toHaveLength(2);
    await click("완료");
    expect(items()).toHaveLength(1);

    // Added while Completed is on: not in the list, only counted.
    await type("할 일", "청소하기");
    await click("추가");
    expect(items()).toHaveLength(1);
    expect(left()).toBe("3개 남음");
    await click("전체");
    expect(items()).toHaveLength(4);

    await click("완료 항목 정리");
    expect(items()).toHaveLength(3);
  });

  it("team-board", async () => {
    await open("team-board");
    const progress = () => text("[aria-label='진행률']");
    await click("김");
    expect(button("김에게 추가")).toBeDefined();
    // Once someone is picked, clicking them again does not go back to nobody.
    await click("김");
    expect(button("김에게 추가")).toBeDefined();

    await type("새 할 일", "문서 쓰기");
    await click("김에게 추가");
    expect(text("li span")).toBe("김");

    await click(all("li input[type='checkbox']")[0] as Element);
    expect(progress()).toBe("1/1 완료 (100%)");

    // The tick is not stored on the server, so reloading clears it.
    await click("서버에서 다시 불러오기");
    expect(texts("li label")).toHaveLength(1);
    expect(progress()).toBe("0/1 완료 (0%)");
  });

  it("search", async () => {
    await open("search");
    const results = () => texts("[aria-label='결과'] li");
    const log = () => texts("[aria-label='기록'] li");
    const status = () => text("[role='status']");
    const term = "검색어";
    const slow = "느림";

    await type(term, "배");
    await wait(300);
    expect(results()).toEqual(["배"]);

    await type(term, slow);
    await wait(1_000);
    expect(status()).toBe("검색 중…");
    await wait(1_000);
    expect(status()).toBe("검색 완료");
    expect(results()).toEqual([]);

    // A new search before the slow one is over cancels it.
    await type(term, "");
    await wait(300);
    await type(term, slow);
    await wait(500);
    await type(term, "배");
    await wait(300);
    expect(results()).toEqual(["배"]);
    expect(log()).toContain("취소: 느림");
  });

  it("upload-queue", async () => {
    await open("upload-queue");
    const entries = () => texts("li");
    const names = "파일 이름(쉼표로 구분)";
    const failing = "실패.txt";

    await type(names, "a, b, c");
    await click("올리기");
    await wait(1_000);
    expect(entries()).toEqual(["a: 완료", "b: 업로드 중", "c: 대기"]);

    // Cancelling the current file lets the next one start.
    await click("지금 올리는 파일 취소");
    expect(entries()).toEqual(["a: 완료", "b: 취소", "c: 업로드 중"]);
    await wait(1_000);
    expect(entries()[2]).toBe("c: 완료");

    await type(names, `${failing}, d`);
    await click("올리기");
    await wait(2_000);
    expect(entries()[3]).toContain(`${failing}: 실패`);
    expect(entries()[4]).toBe("d: 완료");

    await click("완료 항목 지우기");
    expect(entries()).toHaveLength(2);
    expect(entries()[0]).toBe("b: 취소");
    expect(entries()[1]).toContain(failing);
  });

  it("db-session", async () => {
    await open("db-session");
    const connection = () => text("[aria-label='연결']");
    const status = () => text("[role='status']");
    const rows = () => all("tbody tr").length;
    const run = "조회";

    expect(connection()).toBe("연결 중…");
    await wait(500);
    expect(connection()).toBe("연결됨");

    await click(run);
    await wait(2_000);
    expect(rows()).toBe(3);
    expect(text("tbody tr")).toBe("최91000");
    await type("최소 금액", "0");
    await click(run);
    await wait(2_000);
    expect(rows()).toBe(4);

    // Closing while a query runs: the query finishes first, then the connection closes.
    await type("최소 금액", "10000");
    await click(run);
    await click("연결 닫기");
    await wait(3_000);
    expect(status()).toBe("조회 완료");
    expect(rows()).toBe(3);
    expect(connection()).toBe("연결 안 됨");

    await click("다시 연결");
    await wait(500);
    expect(connection()).toBe("연결됨");

    // Cancelling drops the connection with the query.
    await click(run);
    await click("취소");
    await wait(500);
    expect(status()).toBe("조회 취소됨");
    expect(connection()).toBe("연결 안 됨");
    expect(button("다시 연결")).toBeDefined();
  });

  it("quote-request", async () => {
    await open("quote-request");
    const best = () => text("[aria-label='최저가']");
    const answers = () => texts("ol li");
    const item = "품목";
    const request = "견적 요청";

    await type(item, "펜");
    await type("수량", "10");
    await click(request);
    await wait(400);
    expect(best()).toBe("최저가 가나상사 1100원");
    await wait(500);
    expect(best()).toBe("최저가 다라유통 1000원");
    await wait(600);
    expect(best()).toBe("최저가 마바물산 900원");

    await type(item, "나사");
    await click(request);
    await wait(1_500);
    expect(answers()).toContain("가나상사: 공급 불가");

    // The late answers of the first request do not get into the list of the second.
    await type(item, "펜");
    await click(request);
    await wait(400);
    await type(item, "자");
    await click(request);
    await wait(1_500);
    expect(text("[role='status']")).toBe("자 10개: 응답 3개");
    expect(answers()).toHaveLength(3);
  });

  it("bank-transfer", async () => {
    await open("bank-transfer");
    const balances = () => texts("ul[aria-label='계좌'] li");
    const alert = () => text("[role='alert']");
    const amount = "금액";
    const transfer = "이체";

    await click(transfer);
    expect(balances()).toEqual(["김: 8500원", "이: 4000원", "수수료: 500원"]);

    await type(amount, "10000");
    await click(transfer);
    expect(alert()).toBeDefined();
    expect(balances()).toEqual(["김: 8500원", "이: 4000원", "수수료: 500원"]);

    await type(amount, "1000");
    await click(transfer);
    expect(alert()).toBeUndefined();
    expect(balances()).toEqual(["김: 7000원", "이: 5000원", "수수료: 1000원"]);

    // The fee account cannot be the receiver.
    await choose("받는 계좌", "bank");
    await click(transfer);
    expect(alert()).toBeDefined();
    expect(balances()).toEqual(["김: 7000원", "이: 5000원", "수수료: 1000원"]);
  });

  it("library-circulation", async () => {
    await open("library-circulation");
    const book = (id: string) => text(`[data-book='${id}']`);
    const member = (id: string) => text(`[data-member='${id}']`);
    const historyItems = () => texts("ol[aria-label='작업 이력'] li");
    const alert = () => text("[role='alert']");

    // Step 1: borrow b1 as A, reserve b1 as B and C
    await click("대출");
    await choose("회원", "B");
    await click("예약");
    await choose("회원", "C");
    await click("예약");

    // Step 2: return b1 as A -> assigned to B in one history entry
    await choose("회원", "A");
    await click("반납");
    expect(book("b1")).toBe("b1 컴퓨터 구조: 예약 배정 (B) · 대기열: C");
    expect(member("A")).toBe("회원 A (0/2): 없음");
    expect(historyItems()).toHaveLength(4);
    expect(historyItems().at(-1)).toBe("반납:b1:A [member:A, reservation:b1, book:b1]");

    // Step 3: Undo restores before return, Redo reapplies assignment
    await click("Undo");
    expect(book("b1")).toBe("b1 컴퓨터 구조: 대출 중 (A) · 대기열: B, C");
    expect(member("A")).toBe("회원 A (1/2): b1");
    await click("Redo");
    expect(book("b1")).toBe("b1 컴퓨터 구조: 예약 배정 (B) · 대기열: C");

    // Step 4: Start over, borrow b1 and b2 as A, then try b3 -> rolled back and excluded from history
    await open("library-circulation");
    await click("대출");
    await choose("도서", "b2");
    await click("대출");
    await choose("도서", "b3");
    await click("대출");
    expect(alert()).toContain("대출 한도(2권)");
    expect(book("b3")).toBe("b3 데이터베이스: 대출 가능");
    expect(historyItems()).toHaveLength(2);
  });

  it("market-simulation", async () => {
    const next = "다음 단계";
    const orders = () => [
      ...texts("ol[aria-label='이번 단계 체결'] li"),
      ...texts("ol[aria-label='이번 단계 거부'] li"),
    ];
    await open("market-simulation");
    expect(texts("ul[aria-label='가격'] li")).toEqual([]);

    await click(next);
    expect(texts("ul[aria-label='가격'] li")).toHaveLength(3);
    // Only the two random traders place orders at step 1.
    expect(orders().length).toBeGreaterThan(0);
    for (const line of orders()) expect(line).toMatch(/^무작위 [AB] /);

    await click(next);
    await click(next);
    const first = text("main");

    // Starting over and taking the same number of steps gives the same result.
    await open("market-simulation");
    await click(next);
    await click(next);
    await click(next);
    expect(text("main")).toBe(first);
  });

  it("linear-logic-kitchen, starting with the batter", async () => {
    await open("linear-logic-kitchen");
    await click("팬케이크 반죽");
    expect(text("output")).toBe("팬케이크 반죽: 만들었습니다");
    await click("반죽");
    expect(text("output")).toBe("반죽: 재료가 모자랍니다");
  });

  it("elevator, calling the same floor twice", async () => {
    await open("elevator");
    const floor = () => text("output");
    const calls = () => all("p")[1]?.textContent;
    const move = "한 단계 진행";
    await click("3층 호출");
    await click("3층 호출");
    expect(calls()).toBe("호출: 3, 3");
    await click(move);
    await click(move);
    expect(floor()).toBe("3");
    // Two calls, so it stops twice.
    await click(move);
    expect(calls()).toBe("호출: 3");
    await click(move);
    expect(floor()).toBe("3");
    expect(calls()).toBe("호출 없음");
  });

  it("quote-request, the items one supplier does not carry", async () => {
    await open("quote-request");
    const answers = () => texts("ol li");
    await type("품목", "볼트");
    await click("견적 요청");
    await wait(1_500);
    expect(answers().filter((line) => line?.endsWith("공급 불가"))).toEqual(["다라유통: 공급 불가"]);
    await type("품목", "와셔");
    await click("견적 요청");
    await wait(1_500);
    expect(answers().filter((line) => line?.endsWith("공급 불가"))).toEqual(["마바물산: 공급 불가"]);
  });

  it("bank-transfer, the fee account as the sender", async () => {
    await open("bank-transfer");
    const balances = () => texts("ul[aria-label='계좌'] li");
    const before = balances();
    await choose("보내는 계좌", "bank");
    await click("이체");
    expect(text("[role='alert']")).toBeDefined();
    expect(balances()).toEqual(before);
    expect(texts("ol li")).toEqual([]);
  });

  it("market-simulation, how a refusal reads", async () => {
    await open("market-simulation");
    const seen: string[] = [];
    for (let step = 0; step < 10; step += 1) {
      await click("다음 단계");
      for (const line of texts("ol[aria-label='이번 단계 거부'] li")) seen.push(line ?? "");
    }
    // "Not enough shares: ACME 0 < 2": what there is on the left, what is needed on the right.
    const shares = /: 보유 부족: (ACME|BOLT|CORE) (\d+) < (\d+)$/;
    const cash = /: 현금 부족: (\d+) < (\d+)$/;
    expect(seen.some((line) => shares.test(line))).toBe(true);
    for (const line of seen) {
      const numbers = shares.exec(line)?.slice(2) ?? cash.exec(line)?.slice(1);
      expect(numbers, line).toBeDefined();
      expect(Number(numbers?.[0]), line).toBeLessThan(Number(numbers?.[1]));
    }
  });

  it("peano-arithmetic", async () => {
    await open("peano-arithmetic");
    const term = () => text("code");
    expect(text("output")).toBe("3 * 4 = ?");
    const start = term();
    await click("한 단계");
    const second = term();
    expect(second).not.toBe(start);
    await click("한 단계");
    expect(term()).not.toBe(second);
    expect(text("output")).toBe("3 * 4 = ?");

    await click("계산");
    expect(text("output")).toBe("3 * 4 = 12");
    expect(button("한 단계").disabled).toBe(true);
    expect(button("계산").disabled).toBe(true);
  });

  it("boolean-simplifier", async () => {
    const step = "한 단계";
    const finished = "더 줄일 것이 없습니다";
    await open("boolean-simplifier");
    expect(text("output")).toBe("((false | p) & !!(q | true))");

    // Each step applies one law and records "law: the expression after it".
    let laws = 0;
    while (text("p") !== finished) {
      expect(button(step).disabled).toBe(false);
      await click(step);
      if (text("p") === finished) break;
      laws += 1;
      expect(texts("ol li")).toHaveLength(laws);
      expect(texts("ol li").at(-1)).toMatch(new RegExp(`^[a-z-]+: `));
      expect(texts("ol li").at(-1)?.endsWith(`: ${text("output")}`)).toBe(true);
      expect(laws).toBeLessThan(20);
    }
    // The click that found nothing to apply added no law and disabled the buttons.
    expect(laws).toBeGreaterThan(0);
    expect(texts("ol li")).toHaveLength(laws);
    expect(button(step).disabled).toBe(true);
    const result = text("output");
    // false | p = p; q | true = true; p & !!true = p, independently of the rewrite engine.
    expect(result).toBe("p");

    // To the end reaches the same expression in one click.
    await open("boolean-simplifier");
    await click("끝까지");
    expect(text("output")).toBe(result);
    expect(text("p")).toBe(finished);
    expect(texts("ol li")).toHaveLength(laws);
    expect(button("끝까지").disabled).toBe(true);
  });

  it("rule-compiler", async () => {
    await open("rule-compiler");
    expect(text("[data-target]")).toBe("g(42)");
    await click("f(X) → g(X) 반전");
    expect(text("[data-outcome]")).toContain("설치됨");
    expect(text("[data-rules]")).toContain("undo");
    await click("대상 한 단계");
    expect(text("[data-target]")).toBe("f(42)");
    await click("f(X, Y) → g(X) 반전");
    expect(text("[data-outcome]")).toMatch(/^rejected: /);
  });

  it("reflective-interpreter", async () => {
    await open("reflective-interpreter");
    await click("연료 10으로 실행");
    expect(text("output")).toBe("stuck");
    expect(text("[data-term]")).toBe("wrap(same(k), diff(x, y))");
    expect(texts("[data-trace] li")).toEqual(["dup @ [0]", "other @ [1]"]);
    await click("연료 1로 실행");
    expect(text("output")).toBe("limit");
    expect(texts("[data-trace] li")).toEqual(["dup @ [0]"]);
  });

  it("strategy-language", async () => {
    await open("strategy-language");
    await click("repeat(step)");
    expect(text("[data-original]")).toBe("success: c, 2번 적용");
    await click("seq(skip, seq(apply(ab), skip))");
    expect(text("[data-optimized]")).toBe("apply(ab)");
    expect(text("[data-original]")).toBe("success: b, 1번 적용");
    expect(text("[data-after]")).toBe("success: b, 1번 적용");
    await click("limit(1, seq(skip, apply(ab)))");
    expect(text("[data-optimized]")).toBe(text("[data-strategy]"));
    expect(text("[data-original]")).toBe("exhausted: a, 0번 적용");
    expect(text("[data-after]")).toBe("exhausted: a, 0번 적용");
  });

  // reflective-workflow and lolli-interpreter guide steps are already covered by their own screen tests:
  // examples/ko/reflective-workflow/workflow-view.test.tsx and examples/ko/lolli-interpreter/lolli-view.test.tsx.
});
