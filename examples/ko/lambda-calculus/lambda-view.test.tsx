// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Lambda, app, lam, ref } from "./lambda";
import { LambdaView } from "./lambda-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function mount(term: Parameters<typeof app>[0]) {
  const lambda = Behavon.createModel(Lambda, term);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<LambdaView lambda={lambda} />);
    await settle();
  });
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
  return {
    button,
    term: () => container.querySelector("output")?.textContent,
    lines: () => [...container.querySelectorAll("p")].map((item) => item.textContent),
    async click(label: string) {
      await act(async () => {
        button(label).click();
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      lambda.dispose();
    },
  };
}

describe("LambdaView", () => {
  it("shows the term after each reduction", async () => {
    const screen = await mount(app(lam("x", ref("x")), ref("z")));

    expect(screen.term()).toBe("(\\x.x z)");
    expect(screen.lines()).toEqual(["시작 전", "규칙 적용 0번"]);
    await screen.click("한 단계");
    expect(screen.term()).toBe("x[x:=z]");
    expect(screen.lines()).toEqual(["여기까지 줄였습니다. 더 있을 수 있습니다", "규칙 적용 1번"]);
    await screen.click("50단계");
    expect(screen.term()).toBe("z");
    expect(screen.lines()).toEqual(["더 줄일 것이 없습니다", "규칙 적용 2번"]);
    expect(screen.button("한 단계").disabled).toBe(true);
    expect(screen.button("50단계").disabled).toBe(true);

    await screen.unmount();
  });

  it("reduces the term of the demo to the identity function", async () => {
    const identity = lam("x", ref("x"));
    const constant = lam("x", lam("y", ref("x")));
    const screen = await mount(app(app(constant, identity), ref("z")));

    await screen.click("50단계");
    expect(screen.term()).toBe("\\x.x");

    await screen.unmount();
  });
});
