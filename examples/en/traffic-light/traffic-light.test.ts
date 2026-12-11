import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { TrafficLight } from "./traffic-light";

const settle = () => Promise.resolve();

describe("traffic light", () => {
  it("cycles red, green, yellow and back to red", async () => {
    const light = Behavon.createModel(TrafficLight, undefined);
    const view = Behavon.getSnapshot(light.view);
    const colors: (string | undefined)[] = [];
    await settle();
    colors.push(view()?.color);
    for (let index = 0; index < 3; index += 1) {
      light.next();
      await settle();
      colors.push(view()?.color);
    }
    expect(colors).toEqual(["red", "green", "yellow", "red"]);
    light.dispose();
  });

  it("fails from any color, ignores next while blinking, and restarts at red", async () => {
    const light = Behavon.createModel(TrafficLight, undefined);
    const view = Behavon.getSnapshot(light.view);
    light.next();
    light.fail();
    await settle();
    expect(view()).toEqual({ color: "blinking", working: false });

    light.next();
    await settle();
    expect(view()).toEqual({ color: "blinking", working: false });

    light.fail();
    await settle();
    expect(view()).toEqual({ color: "blinking", working: false });

    light.repair();
    await settle();
    expect(view()).toEqual({ color: "red", working: true });
    // A working light has nothing to repair.
    light.repair();
    await settle();
    expect(view()).toEqual({ color: "red", working: true });
    light.dispose();
  });
});
