import { describe, expect, it } from "vitest";
import { init, scenes, type Entity, type Input } from "./scenes";
import { createWorld, strategies, type Frame, type Strategy } from "./world";

const region = { center: 0, radius: 1 };
const last = { center: 3, radius: 0 };
const stateRows: Entity[] = [
  { id: 0, x: 0, y: 0, active: false, angle: 0, kind: "stationary" },
  { id: 1, x: 1, y: 0, active: false, angle: 0, kind: "stationary" },
  { id: 2, x: 3, y: 0, active: false, angle: 0, kind: "stationary" },
];
const initial = { tick: 0, rows: stateRows };

function stateValues(frame: Frame) {
  return frame.rows.map(({ id, active, angle }) => [id, active, angle]);
}

describe.each(strategies)("%s world", (strategy) => {
  it("matches all four StateChange ticks and resumes the same sequence after JSON restoration", async () => {
    const world = createWorld("state", 3, strategy, initial);
    try {
      const one = await world.tick(region);
      expect(one.tick).toBe(1);
      expect(stateValues(one)).toEqual([[0, true, 1], [1, true, 1], [2, false, 0]]);
      expect(one.rows.map((row) => row.kind)).toEqual(["rotating", "rotating", "stationary"]);
      const two = await world.tick();
      expect(two.tick).toBe(2);
      expect(stateValues(two)).toEqual([[0, true, 2], [1, true, 2], [2, false, 0]]);
      const checkpoint: Frame = JSON.parse(JSON.stringify(two));

      const three = await world.tick(region);
      expect(three.tick).toBe(3);
      expect(stateValues(three)).toEqual([[0, false, 2], [1, false, 2], [2, false, 0]]);
      expect(three.rows.map((row) => row.kind)).toEqual(["stationary", "stationary", "stationary"]);
      const four = await world.tick(last);
      expect(four.tick).toBe(4);
      expect(stateValues(four)).toEqual([[0, false, 2], [1, false, 2], [2, true, 1]]);
      expect(stateValues(one)).toEqual([[0, true, 1], [1, true, 1], [2, false, 0]]);

      const restored = createWorld("state", 3, strategy, checkpoint);
      try {
        expect(restored.read()).toEqual(two);
        expect(await restored.tick(region)).toEqual(three);
        expect(await restored.tick(last)).toEqual(four);
      } finally {
        restored.dispose();
      }
    } finally {
      world.dispose();
    }
  });

  it("completes unchanged ticks and isolates disposed runs", async () => {
    const world = createWorld("state", 3, strategy, initial);
    const replacement = createWorld("state", 3, strategy, initial);
    try {
      const one = await world.tick();
      expect(one).toEqual({ tick: 1, rows: stateRows });
      const pending = world.tick(region);
      const settled = pending.catch((error: unknown) => error);
      world.dispose();
      if (strategy === "plain") {
        expect(await settled).toEqual(world.read());
        expect(world.read().tick).toBe(2);
      } else {
        expect(await settled).toBeInstanceOf(Error);
        expect(world.read()).toEqual(one);
      }
      expect(await replacement.tick()).toEqual(one);
    } finally {
      world.dispose();
      replacement.dispose();
    }
    expect(() => world.dispose()).not.toThrow();
    await expect(world.tick()).rejects.toThrow(/dispos|closed/i);
  });

  it.skipIf(strategy === "plain")("rejects overlapping calls and accepts a new input after completion", async () => {
    const world = createWorld("state", 3, strategy, initial);
    try {
      const accepted = world.tick(region);
      await expect(world.tick(last)).rejects.toThrow();
      expect(stateValues(await accepted)).toEqual([[0, true, 1], [1, true, 1], [2, false, 0]]);
      const two = await world.tick(last);
      expect(two.tick).toBe(2);
      expect(stateValues(two)).toEqual([[0, true, 2], [1, true, 2], [2, true, 1]]);
      expect(world.read()).toEqual(two);
    } finally {
      world.dispose();
    }
  });

  it.each(["activation", "attachment", "value"] as const)("toggles the same boundary IDs in %s mode", async (stateMode) => {
    const world = createWorld("state", 3, strategy, initial);
    try {
      const one = await world.tick({ ...region, stateMode });
      expect(stateValues(one)).toEqual([[0, true, 1], [1, true, 1], [2, false, 0]]);
      const two = await world.tick({ ...region, stateMode });
      expect(stateValues(two)).toEqual([[0, false, 1], [1, false, 1], [2, false, 0]]);
      if (stateMode === "attachment") {
        expect(one.rows.map((row) => row.rotating)).toEqual([true, true, undefined]);
        expect(two.rows.every((row) => row.rotating === undefined)).toBe(true);
      }
      if (stateMode === "value") {
        expect(one.rows.map((row) => row.speed)).toEqual([1, 1, 0]);
        expect(two.rows.map((row) => row.speed)).toEqual([0, 0, 0]);
      }
    } finally {
      world.dispose();
    }
  });

  it("moves the player, reflects and slows a kicked ball, and reuses its expired slot", async () => {
    const world = createWorld("kick", 2, strategy);
    try {
      expect((await world.tick({ action: "right" })).rows[0].x).toBe(2);
      expect((await world.tick({ action: "left" })).rows[0].x).toBe(1);
      expect((await world.tick({ action: "kick" })).rows[1]).toMatchObject({ x: 4, vx: 1.5, ttl: 7 });
      expect((await world.tick()).rows[1]).toMatchObject({ x: 4.5, vx: -1.125, ttl: 6 });
      for (let tick = 0; tick < 6; tick++) await world.tick();
      expect(world.read().rows[1]).toMatchObject({ id: 1, active: false, ttl: 0, generation: 0 });
      expect((await world.tick({ action: "spawn" })).rows[1]).toMatchObject({
        id: 1, active: true, generation: 1, x: 2, vx: 0,
      });
    } finally {
      world.dispose();
    }
  });

  it.each([
    [{ separation: true, alignment: false, cohesion: false }, 0.26, -0.045],
    [{ separation: false, alignment: true, cohesion: false }, 0.25, 0.05],
    [{ separation: false, alignment: false, cohesion: true }, 0.38, 0.015],
    [{ separation: false, alignment: false, cohesion: false }, 0.35, 0],
  ] as const)("tracks food, energy, birth, and independent Boids steering with %j", async (input, vx, vy) => {
    const world = createWorld("boids", 4, strategy);
    try {
      const { rows } = await world.tick(input);
      expect(rows[0]).toMatchObject({ id: 0, active: false, ttl: 10 });
      expect(rows[1]).toMatchObject({ id: 1, energy: 5.75 });
      expect(rows[1].vx).toBeCloseTo(vx, 12);
      expect(rows[1].vy).toBeCloseTo(vy, 12);
      expect(rows[1].x).toBeCloseTo(1 + vx, 12);
      expect(rows[2]).toMatchObject({ id: 2, energy: 1.75 });
      expect(rows[3]).toMatchObject({ id: 3, active: true, generation: 1, energy: 4 });
      for (let tick = 0; tick < 7; tick++) await world.tick(input);
      expect(world.read().rows[2]).toMatchObject({ id: 2, active: false, energy: 0 });
    } finally {
      world.dispose();
    }
  });

  it("applies Boids system order and pauses a boid until its movement component is attached", async () => {
    const first = createWorld("boids", 4, strategy);
    const second = createWorld("boids", 4, strategy);
    try {
      const one = await first.tick({ systemOrder: ["separation", "alignment"] });
      const alternate = await second.tick({ systemOrder: ["alignment", "separation"] });
      expect(one.rows[1].vx).toBeCloseTo(0.178, 12);
      expect(alternate.rows[1].vx).toBeCloseTo(0.16, 12);
      const detached = await first.tick({ action: "detach" });
      expect(detached.rows[1].rotating).toBeUndefined();
      expect(detached.rows[1].x).toBe(one.rows[1].x);
      const reattached = await first.tick({ action: "attach" });
      expect(reattached.rows[1].rotating).toBe(true);
      expect(reattached.rows[1].x).not.toBe(detached.rows[1].x);
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it("holds cars at a red stop line and lets the first cars through on green", async () => {
    const world = createWorld("traffic", 5, strategy);
    try {
      const positions = () => world.read().rows.slice(1).map((row) => row.x);
      await world.tick();
      expect(positions()).toEqual([5, 5, 4, 4]);
      await world.tick();
      await world.tick();
      expect(world.read().rows[0].active).toBe(false);
      expect(positions()).toEqual([5, 5, 4, 4]);
      await world.tick();
      expect(world.read().rows[0].active).toBe(true);
      expect(positions()).toEqual([6, 6, 5, 5]);
      await world.tick();
      expect(positions()).toEqual([7, 7, 6, 6]);
    } finally {
      world.dispose();
    }
  });

  it("conserves factory output and drains a stalled shipment when the bottleneck opens", async () => {
    const world = createWorld("factory", 4, strategy);
    try {
      for (let tick = 1; tick <= 8; tick++) {
        const { rows } = await world.tick(tick <= 6 ? { action: "bottleneck" } : undefined);
        expect(rows.reduce((count, row) => count + (row.count ?? 0), 0)).toBe(tick);
      }
      expect(world.read().rows[0].count).toBe(5);
      expect(world.read().rows[3].count).toBe(2);
      expect(world.read().rows[1]).toMatchObject({ x: 1, generation: 2, active: true });
      expect(world.read().rows[2].active).toBe(false);
    } finally {
      world.dispose();
    }
  });

  it("moves four burst particles, expires them and increments each reused slot's generation", async () => {
    const world = createWorld("particles", 5, strategy);
    const active = (frame: Frame) => frame.rows.filter((row) => row.active);
    try {
      const one = await world.tick({ action: "burst" });
      expect(active(one).map((row) => [row.id, row.generation, row.ttl])).toEqual([
        [0, 1, 3], [1, 1, 3], [2, 1, 3], [3, 1, 3],
      ]);
      const two = await world.tick();
      expect(two.rows[0].x).toBeCloseTo(5 + Math.SQRT1_2, 12);
      expect(two.rows[0].y).toBeCloseTo(5 + Math.SQRT1_2, 12);
      expect(two.rows[0].ttl).toBe(2);
      expect(active(await world.tick())).toHaveLength(4);
      expect(active(await world.tick())).toHaveLength(0);
      const five = await world.tick({ action: "burst" });
      expect(active(five).map((row) => [row.id, row.generation, row.ttl])).toEqual([
        [0, 2, 3], [1, 2, 3], [2, 2, 3], [3, 2, 3],
      ]);
    } finally {
      world.dispose();
    }
  });

  it("preserves the Conway block while the blinker returns after two generations", async () => {
    const world = createWorld("life", 36, strategy);
    const cells = (frame: Frame) => frame.rows.filter((row) => row.active).map((row) => row.id);
    try {
      expect(cells(world.read())).toEqual([0, 1, 6, 7, 27, 28, 29]);
      expect(cells(await world.tick())).toEqual([0, 1, 6, 7, 22, 28, 34]);
      expect(cells(await world.tick())).toEqual([0, 1, 6, 7, 27, 28, 29]);
    } finally {
      world.dispose();
    }
  });

  it("passes one pedestrian per tick through the exit and accounts for all arrivals once", async () => {
    const world = createWorld("crowd", 7, strategy);
    const crossed = new Set<number>();
    const arrived = new Set<number>();
    try {
      for (let tick = 0; tick < 15; tick++) {
        const frame = await world.tick();
        const newlyCrossed = frame.rows.filter((row) => row.x >= 5 && !crossed.has(row.id));
        expect(newlyCrossed.length).toBeLessThanOrEqual(1);
        for (const row of newlyCrossed) {
          expect([row.x, row.y]).toEqual([5, 5]);
          crossed.add(row.id);
        }
        for (const row of frame.rows) {
          if (arrived.has(row.id)) expect(row).toMatchObject({ x: 10, active: false, kind: "arrived" });
          if (row.kind === "arrived") arrived.add(row.id);
        }
      }
      expect(arrived).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    } finally {
      world.dispose();
    }
  });
});

const replayInputs: Record<(typeof scenes)[number], readonly (Input | undefined)[]> = {
  state: [region, undefined, region, last],
  kick: [{ action: "kick" }, undefined, { action: "spawn" }, undefined],
  boids: [undefined, { action: "spawn" }, { action: "despawn" }, undefined],
  traffic: [undefined, undefined, undefined, undefined],
  factory: [undefined, undefined, undefined, undefined],
  particles: [{ action: "burst" }, undefined, undefined, undefined],
  life: [undefined, undefined, undefined, undefined],
  crowd: [undefined, undefined, undefined, undefined],
};

it.each(scenes)("replays %s across strategies, including future ticks after restoration", async (scene) => {
  const worlds = strategies.map((strategy) => createWorld(scene, 36, strategy));
  const inputs = replayInputs[scene];
  try {
    for (const input of inputs) {
      const [reference, ...others] = await Promise.all(worlds.map((world) => world.tick(input)));
      for (const frame of others) expect(frame).toEqual(reference);
    }

    const checkpoint: Frame = JSON.parse(JSON.stringify(worlds[0].read()));
    const restoredBatch = createWorld(scene, 36, "batch", checkpoint);
    const restoredEcs = createWorld(scene, 36, "ecs", checkpoint);
    try {
      expect(restoredBatch.read()).toEqual(worlds[0].read());
      expect(restoredEcs.read()).toEqual(worlds[0].read());
      for (const input of inputs) {
        const expected = await worlds[0].tick(input);
        expect(await restoredBatch.tick(input)).toEqual(expected);
        expect(await restoredEcs.tick(input)).toEqual(expected);
      }
    } finally {
      restoredBatch.dispose();
      restoredEcs.dispose();
    }
  } finally {
    for (const world of worlds) world.dispose();
  }
});

it.each(["detach", "attach"] as const)("gives the same frame in every strategy when a boid runs out of energy on a %s tick", async (action) => {
  const rows = init("boids", 4);
  rows[0] = { ...rows[0], active: false, ttl: 5 };
  rows[1] = { ...rows[1], energy: 0.25 };
  if (action === "attach") delete rows[1].rotating;
  const worlds = strategies.map((strategy) => createWorld("boids", 4, strategy, { tick: 0, rows }));
  try {
    const [reference, ...others] = await Promise.all(worlds.map((world) => world.tick({ action })));
    for (const frame of others) expect(frame).toEqual(reference);
  } finally {
    for (const world of worlds) world.dispose();
  }
});
