// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Elevator } from "./elevator";
import { ElevatorView } from "./elevator-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("ElevatorView", () => {
  it("moves one floor at a time toward a call and clears the call on arriving", async () => {
    const elevator = Behavon.createModel(Elevator, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<ElevatorView elevator={elevator} />);
      await settle();
    });
    const floor = () => container.querySelector("output")?.textContent;
    const calls = () => container.querySelectorAll("p")[1]?.textContent;
    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const click = async (label: string) => {
      await act(async () => {
        button(label).click();
        await settle();
      });
    };
    const move = "Move one step";

    expect(floor()).toBe("1");
    expect(calls()).toBe("No calls");
    expect(button(move).disabled).toBe(true);

    await click("Call floor 3");
    expect(floor()).toBe("1");
    expect(calls()).toBe("Calls: 3");
    await click(move);
    await click(move);
    expect(floor()).toBe("3");
    expect(calls()).toBe("Calls: 3");
    await click(move);
    expect(floor()).toBe("3");
    expect(calls()).toBe("No calls");

    // From floor 3, floor 4 is nearer than floor 1.
    await click("Call floor 1");
    await click("Call floor 4");
    await click(move);
    expect(floor()).toBe("4");
    await click(move);
    expect(calls()).toBe("Calls: 1");

    // Calling the floor it is at clears the call without moving.
    await click("Call floor 4");
    await click(move);
    expect(floor()).toBe("4");
    expect(calls()).toBe("Calls: 1");

    await act(async () => root.unmount());
    elevator.dispose();
  });
});
