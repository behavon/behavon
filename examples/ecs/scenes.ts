export const scenes = [
  "state", "kick", "boids", "traffic", "factory", "particles", "life", "crowd",
] as const;

export type Scene = typeof scenes[number];
export const flockSystems = ["separation", "alignment", "cohesion"] as const;
export type FlockSystem = typeof flockSystems[number];
type StateMode = "activation" | "attachment" | "value";

export interface Entity {
  id: number;
  x: number;
  y: number;
  kind: string;
  active?: boolean;
  angle?: number;
  generation?: number;
  vx?: number;
  vy?: number;
  ttl?: number;
  count?: number;
  energy?: number;
  rotating?: boolean;
  speed?: number;
  stateMode?: StateMode;
}

export interface Input {
  center?: number;
  radius?: number;
  action?: string;
  separation?: boolean;
  alignment?: boolean;
  cohesion?: boolean;
  stateMode?: StateMode;
  systemOrder?: readonly FlockSystem[];
  burstCount?: number;
}

type Write = (index: number, value: Entity) => void;

const bounded = (value: number, max = 10) => Math.min(max, Math.max(0, value));
const generation = (entity: Entity) => (entity.generation ?? 0) + 1;

export function isLiveEntity(entity: Entity): boolean {
  return entity.active !== false
    || (entity.kind !== "ball" && entity.kind !== "boid" && entity.kind !== "cargo"
      && entity.kind !== "particle");
}

export function rowCount(scene: Scene, n: number): number {
  const side = Math.max(6, Math.ceil(Math.sqrt(n)));
  return scene === "life" ? side * side
    : Math.max(scene === "factory" ? 3 : scene === "kick" ? 2 : 0, n);
}

export function init(scene: Scene, n: number): Entity[] {
  const count = rowCount(scene, n);
  const side = Math.sqrt(count);
  return Array.from({ length: count }, (_, id) => {
    switch (scene) {
      case "state":
        return { id, x: id < 2 ? id : id + 1, y: 0, kind: "stationary", active: false, angle: 0 };
      case "kick":
        return { id, x: id === 0 ? 1 : 2, y: 5, kind: id === 0 ? "player" : "ball",
          active: id <= 1, generation: 0, vx: 0, vy: 0, ttl: 0 };
      case "boids": {
        const group = Math.floor(id / 4);
        const member = id % 4;
        const x = 1 + group % 5 * 1.6;
        const y = 1 + group % 7;
        if (member === 0) return { id, x: x + 0.25, y, kind: "food", active: true, ttl: 0 };
        return { id, x: x + (member - 1) * 0.5, y: y + (member - 1) * 0.25,
          kind: "boid", active: member !== 3, generation: 0,
          vx: member === 1 ? 0.35 : -0.15, vy: member === 1 ? 0 : 0.25,
          energy: member === 1 ? 6 : 2, rotating: true, angle: 0 };
      }
      case "traffic":
        if (id === 0) return { id, x: 5, y: 5, kind: "signal", active: false, count: 0 };
        return { id, x: 4 - (Math.ceil(id / 2) - 1), y: id % 2 ? 4 : 6,
          kind: "vehicle", active: true };
      case "factory":
        return { id, x: id === 0 ? 0 : id === count - 1 ? 10 : 1, y: 5,
          active: id === 0 || id === count - 1, count: 0, generation: 0,
          kind: id === 0 ? "producer" : id === count - 1 ? "consumer" : "cargo" };
      case "particles":
        return { id, x: 5, y: 5, kind: "particle", active: false, generation: 0, ttl: 0 };
      case "life": {
        const x = id % side;
        const y = Math.floor(id / side);
        const block = x <= 1 && y <= 1;
        const blinker = x >= 3 && x <= 5 && y === 4;
        return { id, x, y, kind: "cell", active: block || blinker };
      }
      case "crowd":
        return { id, x: 4 - Math.floor(id / 5), y: 3 + id % 5,
          kind: "pedestrian", active: true };
    }
  });
}

export function step(
  scene: Scene,
  rows: readonly Entity[],
  tick: number,
  input: Input | undefined,
  set: Write,
): void {
  switch (scene) {
    case "state": return stateChange(rows, input, set);
    case "kick": return kickball(rows, input, set);
    case "boids": return ecosystem(rows, input, set);
    case "traffic": return traffic(rows, tick, input, set);
    case "factory": return factory(rows, input, set);
    case "particles": return particles(rows, tick, input, set);
    case "life": return life(rows, set);
    case "crowd": return crowd(rows, set);
  }
}

function stateChange(rows: readonly Entity[], input: Input | undefined, set: Write): void {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const toggled = input?.center !== undefined
      && Math.abs(row.x - input.center) <= (input.radius ?? 0);
    const stateMode = input?.stateMode ?? row.stateMode;
    const active = toggled ? !row.active : !!row.active;
    if (!active && !toggled && stateMode === row.stateMode) continue;

    const next = { ...row, active, kind: active ? "rotating" : "stationary" };
    if (stateMode !== undefined) next.stateMode = stateMode;
    if (stateMode === "attachment" && active) next.rotating = true;
    else delete next.rotating;
    if (stateMode === "value") next.speed = Number(active);
    else delete next.speed;

    const rotation = stateMode === "attachment" ? Number("rotating" in next)
      : stateMode === "value" ? next.speed ?? 0 : Number(next.active);
    next.angle = (next.angle ?? 0) + rotation;
    set(i, next);
  }
}

function kickball(rows: readonly Entity[], input: Input | undefined, set: Write): void {
  const player = rows[0];
  if (!player) return;

  const action = input?.action;
  const dx = Number(action === "right") - Number(action === "left");
  const dy = Number(action === "down") - Number(action === "up");
  if (dx || dy) {
    const x = bounded(player.x + dx);
    const y = bounded(player.y + dy);
    if ((x !== player.x || y !== player.y) && (x !== 5 || y < 3 || y > 7)) {
      set(0, { ...player, x, y });
    }
  }

  let spawned = false;
  for (let i = 1; i < rows.length; i++) {
    const ball = rows[i];
    if (!ball.active) {
      if (action !== "spawn" || spawned) continue;
      const right = player.x < 10 && !(player.x === 4 && player.y >= 3 && player.y <= 7);
      set(i, { ...ball, active: true, generation: generation(ball), ttl: 0,
        x: bounded(player.x + (right ? 1 : -1)), y: player.y, vx: 0, vy: 0 });
      spawned = true;
      continue;
    }
    const offsetX = ball.x - player.x;
    const offsetY = ball.y - player.y;
    const distance = Math.hypot(offsetX, offsetY);
    const kicked = action === "kick" && distance <= 1.25;
    const ttl = kicked ? 8 : ball.ttl ?? 0;
    if (ttl <= 0) continue;

    let vx = kicked ? (distance ? 2 * offsetX / distance : 2) : ball.vx ?? 0;
    let vy = kicked ? (distance ? 2 * offsetY / distance : 0) : ball.vy ?? 0;
    let x = ball.x + vx;
    let y = ball.y + vy;
    // The vertical obstacle at x=5 occupies the middle of the field.
    if ((ball.x < 5 && x >= 5) || (ball.x > 5 && x <= 5)) {
      const hitY = ball.y + vy * (5 - ball.x) / vx;
      if (hitY >= 3 && hitY <= 7) {
        x = 10 - x;
        vx = -vx;
      }
    }
    if (x < 0 || x > 10) {
      x = x < 0 ? -x : 20 - x;
      vx = -vx;
    }
    if (y < 0 || y > 10) {
      y = y < 0 ? -y : 20 - y;
      vy = -vy;
    }
    set(i, { ...ball, x, y, vx: vx * 0.75, vy: vy * 0.75, ttl: ttl - 1, active: ttl > 1 });
  }
}

function ecosystem(rows: readonly Entity[], input: Input | undefined, set: Write): void {
  const action = input?.action;
  const order = enabledFlockSystems(input);
  let edited = false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const member = i % 4;
    const food = rows[i - member];
    const forager = rows[i - member + 1];
    const feeding = food.active && forager?.active
      && Math.hypot(food.x - forager.x, food.y - forager.y) <= 0.45;
    if (member === 0) {
      if (feeding) set(i, { ...row, active: false, ttl: 10 });
      else if (!row.active) {
        const ttl = (row.ttl ?? 1) - 1;
        set(i, { ...row, active: ttl === 0, ttl });
      }
      continue;
    }

    const parentEnergy = (forager?.energy ?? 0) + (feeding ? 4 : 0) - 0.25;
    const breeding = !!forager?.active && parentEnergy >= 8 && !rows[i - member + 3]?.active
      && rows[i - member + 3] !== undefined && action !== "despawn";
    if (!row.active) {
      if ((member === 3 && breeding) || (action === "spawn" && !edited)) {
        set(i, { ...row, active: true, rotating: true, generation: generation(row),
          energy: 4, x: bounded((forager?.x ?? row.x) + 0.5), y: forager?.y ?? row.y,
          vx: 0.1, vy: 0, angle: 0 });
        if (action === "spawn") edited = true;
      }
      continue;
    }

    if (!edited && action === "despawn") {
      set(i, { ...row, active: false });
      edited = true;
      continue;
    }
    let rotating = row.rotating;
    if (!edited && ((action === "detach" && rotating) || (action === "attach" && !rotating))) {
      rotating = action === "attach" || undefined;
      edited = true;
    }
    const energy = member === 1 ? parentEnergy - (breeding ? 4 : 0) : (row.energy ?? 0) - 0.25;
    if (energy <= 0) {
      set(i, { ...row, active: false, energy: 0 });
      continue;
    }

    if (!rotating) {
      const next = { ...row, energy };
      delete next.rotating;
      set(i, next);
      continue;
    }
    const velocity = { x: row.vx ?? 0, y: row.vy ?? 0 };
    if (order.length) flockSteering(row, rows, order, velocity);
    const speed = Math.max(1, Math.hypot(velocity.x, velocity.y) / 0.55);
    const vx = velocity.x / speed;
    const vy = velocity.y / speed;
    set(i, { ...row, x: (row.x + vx + 10) % 10, y: (row.y + vy + 10) % 10,
      vx, vy, energy, rotating, angle: Math.atan2(vy, vx) });
  }
}

export function enabledFlockSystems(input?: Input): readonly FlockSystem[] {
  return [...new Set(input?.systemOrder ?? flockSystems)].filter(system =>
    flockSystems.includes(system) && input?.[system] !== false);
}

interface Vector { x: number; y: number }

interface Neighbors {
  separation: Vector;
  alignment: Vector;
  cohesion: Vector;
}

const flockOperators: Record<FlockSystem, (velocity: Vector, neighbors: Neighbors) => void> = {
  separation(velocity, neighbors) {
    velocity.x -= neighbors.separation.x * 0.18;
    velocity.y -= neighbors.separation.y * 0.18;
  },
  alignment(velocity, neighbors) {
    velocity.x += (neighbors.alignment.x - velocity.x) * 0.2;
    velocity.y += (neighbors.alignment.y - velocity.y) * 0.2;
  },
  cohesion(velocity, neighbors) {
    velocity.x += neighbors.cohesion.x * 0.06;
    velocity.y += neighbors.cohesion.y * 0.06;
  },
};

function flockSteering(
  row: Entity, rows: readonly Entity[], order: readonly FlockSystem[], velocity: Vector,
): void {
  const neighbors: Neighbors = {
    separation: { x: 0, y: 0 },
    alignment: { x: 0, y: 0 },
    cohesion: { x: 0, y: 0 },
  };
  let count = 0;
  for (const other of rows) {
    if (other === row || !other.active || other.kind !== "boid") continue;
    const dx = other.x - row.x;
    const dy = other.y - row.y;
    const squaredDistance = dx * dx + dy * dy;
    if (squaredDistance > 4) continue;
    count++;
    if (squaredDistance < 1) {
      neighbors.separation.x += dx;
      neighbors.separation.y += dy;
    }
    neighbors.alignment.x += other.vx ?? 0;
    neighbors.alignment.y += other.vy ?? 0;
    neighbors.cohesion.x += dx;
    neighbors.cohesion.y += dy;
  }
  if (!count) return;
  for (const system of order) {
    neighbors[system].x /= count;
    neighbors[system].y /= count;
    flockOperators[system](velocity, neighbors);
  }
}

function traffic(rows: readonly Entity[], tick: number, input: Input | undefined, set: Write): void {
  const signal = rows[0];
  if (!signal) return;
  const offset = (signal.count ?? 0) + (input?.action === "signal" ? 3 : 0);
  const green = Math.floor((tick - 1 + offset) / 3) % 2 === 1;
  if (green !== signal.active || offset !== signal.count) {
    set(0, { ...signal, active: green, count: offset });
  }
  let upper = Number.POSITIVE_INFINITY;
  let lower = Number.POSITIVE_INFINITY;
  for (let i = 1; i < rows.length; i++) {
    const car = rows[i];
    if (!car.active) continue;
    const leader = car.y === 4 ? upper : lower;
    const limit = car.x <= signal.x && !green ? signal.x : 10;
    const x = Math.min(car.x + 1, limit, leader - 1);
    if (x !== car.x) set(i, { ...car, x, active: x < 10 });
    if (x === 10) continue;
    if (car.y === 4) upper = x;
    else lower = x;
  }
}

function factory(rows: readonly Entity[], input: Input | undefined, set: Write): void {
  if (rows.length < 3) return;
  const producer = rows[0];
  const end = rows.length - 1;
  const consumer = rows[end];
  const capacity = input?.action === "bottleneck" ? 0 : 1;
  let stock = (producer.count ?? 0) + 1;
  let consumed = 0;
  let launched = false;

  for (let i = 1; i < end; i++) {
    const cargo = rows[i];
    if (!cargo.active) {
      if (launched) continue;
      set(i, { ...cargo, x: 1, active: true, generation: generation(cargo), count: 1 });
      stock--;
      launched = true;
    } else if (cargo.x >= 9) {
      if (consumed >= capacity) continue;
      set(i, { ...cargo, x: 10, active: false, count: 0 });
      consumed++;
    } else {
      set(i, { ...cargo, x: cargo.x + 2 });
    }
  }
  if (stock !== producer.count) set(0, { ...producer, count: stock });
  if (consumed) set(end, { ...consumer, count: (consumer.count ?? 0) + consumed });
}

function particles(rows: readonly Entity[], tick: number, input: Input | undefined, set: Write): void {
  let remaining = input?.action === "burst" ? Math.max(0, Math.floor(input.burstCount ?? 4)) : 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.active) {
      const ttl = (row.ttl ?? 1) - 1;
      set(i, { ...row, x: row.x + (row.vx ?? 0), y: row.y + (row.vy ?? 0),
        ttl, active: ttl > 0 });
    } else if (remaining > 0) {
      const angle = ((row.id + tick) % 8) * Math.PI / 4;
      set(i, { ...row, x: 5, y: 5, angle, vx: Math.cos(angle), vy: Math.sin(angle),
        ttl: 3, active: true, generation: generation(row) });
      remaining--;
    }
  }
}

function life(rows: readonly Entity[], set: Write): void {
  const side = Math.sqrt(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const cell = rows[i];
    let neighbors = 0;
    for (let y = Math.max(0, cell.y - 1); y <= Math.min(side - 1, cell.y + 1); y++) {
      for (let x = Math.max(0, cell.x - 1); x <= Math.min(side - 1, cell.x + 1); x++) {
        const neighbor = rows[y * side + x];
        if (neighbor !== cell && neighbor.active) neighbors++;
      }
    }
    const active = neighbors === 3 || (neighbors === 2 && !!cell.active);
    if (active !== cell.active) set(i, { ...cell, active });
  }
}

function crowd(rows: readonly Entity[], set: Write): void {
  let crossed = false;
  for (let i = 0; i < rows.length; i++) {
    const person = rows[i];
    if (!person.active) continue;
    let { x, y } = person;
    if (x >= 5) x++;
    else if (x < 4) x++;
    else if (y !== 5) y += Math.sign(5 - y);
    else if (!crossed) {
      x++;
      crossed = true;
    }
    if (x !== person.x || y !== person.y) {
      set(i, { ...person, x, y, active: x < 10, kind: x === 10 ? "arrived" : person.kind });
    }
  }
}
