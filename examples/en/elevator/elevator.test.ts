import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Elevator } from "./elevator";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("elevator", () => {
  it("goes to the called floor one floor at a time and clears the call", async () => {
    const elevator = Behavon.createModel(Elevator, undefined);
    const view = Behavon.getSnapshot(elevator.view);
    await settle();
    expect(view()).toEqual({ floor: 1, calls: [] });

    elevator.move();
    await settle();
    expect(view()).toEqual({ floor: 1, calls: [] });

    elevator.call(3);
    elevator.call(9);
    elevator.move();
    await settle();
    expect(view()).toEqual({ floor: 2, calls: [3] });
    elevator.move();
    await settle();
    expect(view()).toEqual({ floor: 3, calls: [3] });
    elevator.move();
    await settle();
    expect(view()).toEqual({ floor: 3, calls: [] });
    elevator.dispose();
  });

  it("serves the nearest call first", async () => {
    const elevator = Behavon.createModel(Elevator, undefined);
    const view = Behavon.getSnapshot(elevator.view);
    elevator.call(3);
    elevator.move();
    elevator.move();
    elevator.move();
    await settle();
    expect(view()).toEqual({ floor: 3, calls: [] });

    // From floor 3, floor 4 is one floor away and floor 1 is two.
    elevator.call(1);
    elevator.call(4);
    const floors: (number | undefined)[] = [];
    for (let index = 0; index < 6; index += 1) {
      elevator.move();
      await settle();
      floors.push(view()?.floor);
    }
    expect(floors).toEqual([4, 4, 3, 2, 1, 1]);
    expect(view()).toEqual({ floor: 1, calls: [] });
    elevator.dispose();
  });
});
