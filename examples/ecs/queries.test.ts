import { describe, expect, it } from "vitest";
import { createWorld, hasMaterializedRows, strategies } from "./world";

describe.each(strategies)("%s world entity lookup", (strategy) => {
  it("distinguishes inactive entities from retired slots and rejects old references after reuse", async () => {
    const world = createWorld("kick", 2, strategy);
    const stationary = createWorld("state", 3, strategy);
    try {
      const ball = world.ref(1)!;
      const inactive = stationary.ref(1)!;
      expect(world.resolve(ball)).toMatchObject({ id: 1, kind: "ball", generation: 0 });
      expect(stationary.resolve(inactive)).toMatchObject({ id: 1, active: false });
      expect(stationary.resolve(ball)).toBeUndefined();
      expect(world.ref(-1)).toBeUndefined();

      await world.tick({ action: "kick" });
      for (let elapsed = 0; elapsed < 7; elapsed += 1) await world.tick();
      expect(world.ref(1)).toBeUndefined();
      expect(world.resolve(ball)).toBeUndefined();

      await world.tick({ action: "spawn" });
      const reused = world.ref(1)!;
      expect(reused.generation).toBe(1);
      expect(world.resolve(reused)).toMatchObject({ id: 1, active: true });
      expect(world.resolve(ball)).toBeUndefined();
      if (strategy === "ecs") {
        expect(hasMaterializedRows(world.read())).toBe(false);
        expect(hasMaterializedRows(stationary.read())).toBe(false);
      }

      world.dispose();
      expect(world.resolve(reused)).toBeUndefined();
      expect(world.ref(1)).toBeUndefined();
    } finally {
      world.dispose();
      stationary.dispose();
    }
  });

  it("queries flock members using component presence and enabled flags", async () => {
    const world = createWorld("boids", 4, strategy);
    try {
      const flock = { all: ["vx", "vy"], none: ["ttl"], any: ["rotating"] } as const;
      expect(Array.from(world.query(flock), (row) => row.id)).toEqual([1, 2]);
      expect(Array.from(world.query({ all: ["ttl"] }), (row) => row.id)).toEqual([0]);
      expect(Array.from(world.query({ any: ["ttl", "energy"] }), (row) => row.id)).toEqual([0, 1, 2]);

      await world.tick({ action: "detach" });
      expect(Array.from(world.query(flock), (row) => row.id)).not.toContain(1);
      expect(Array.from(world.query({ all: ["energy"], none: ["rotating"] }), (row) => row.id)).toContain(1);
      const detached = world.resolve(world.ref(1)!);
      expect(detached?.active).toBe(true);
      expect(detached?.rotating).toBeUndefined();
      if (strategy === "ecs") {
        expect(hasMaterializedRows(world.read())).toBe(false);
      }
    } finally {
      world.dispose();
    }
  });
});
