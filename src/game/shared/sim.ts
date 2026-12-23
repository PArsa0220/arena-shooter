import { BTN, PHYSICS, STEP, WEAPONS } from "./config";
import type { JumpPad, MapDef } from "./maps";
import type { Command, SimState, Vec3 } from "./types";

export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
export interface World { boxes: Box[]; pads: JumpPad[] }

const worlds = new WeakMap<MapDef, World>();

export function worldFor(map: MapDef): World {
  let world = worlds.get(map);
  if (!world) {
    world = {
      boxes: map.blocks.map((b) => ({
        x0: b.x - b.w / 2, x1: b.x + b.w / 2,
        y0: b.y, y1: b.y + b.h,
        z0: b.z - b.d / 2, z1: b.z + b.d / 2,
      })),
      pads: map.pads,
    };
    worlds.set(map, world);
  }
  return world;
}

export function createSim(x: number, y: number, z: number, weapon = 1, locked = false): SimState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, ground: true, weapon,
    ammo: WEAPONS.map((w) => w.mag), cooldown: 0, reload: 0, swap: 0, boost: 0, locked,
  };
}

export function cloneSim(s: SimState): SimState {
  return {
    x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, ground: s.ground, weapon: s.weapon,
    ammo: s.ammo.slice(), cooldown: s.cooldown, reload: s.reload, swap: s.swap, boost: s.boost,
    locked: s.locked,
  };
}

function overlaps(b: Box, x: number, y: number, z: number) {
  const r = PHYSICS.radius;
  return (
    x + r > b.x0 && x - r < b.x1 &&
    y + PHYSICS.height > b.y0 && y < b.y1 &&
    z + r > b.z0 && z - r < b.z1
  );
}

export function fits(world: World, x: number, y: number, z: number) {
  for (const b of world.boxes) if (overlaps(b, x, y, z)) return false;
  return true;
}

function moveHorizontal(s: SimState, axis: "x" | "z", delta: number, world: World, grounded: boolean) {
  if (delta === 0) return;
  let next = s[axis] + delta;
  for (const b of world.boxes) {
    const x = axis === "x" ? next : s.x;
    const z = axis === "z" ? next : s.z;
    if (!overlaps(b, x, s.y, z)) continue;
    const rise = b.y1 - s.y;
    if (grounded && rise > 0 && rise <= PHYSICS.step && fits(world, x, b.y1, z)) {
      s.y = b.y1;
      continue;
    }
    const lo = axis === "x" ? b.x0 : b.z0;
    const hi = axis === "x" ? b.x1 : b.z1;
    next = delta > 0 ? lo - PHYSICS.radius - 0.001 : hi + PHYSICS.radius + 0.001;
    if (axis === "x") s.vx = 0;
    else s.vz = 0;
  }
  s[axis] = next;
}

export interface StepResult {
  fired: boolean;
  jumped: boolean;
  landed: boolean;
  padded: boolean;
  reloaded: boolean;
  swapped: boolean;
}

/** Advances one fixed step. Runs identically on the server and in client prediction. */
export function stepPlayer(s: SimState, cmd: Command, world: World): StepResult {
  const buttons = cmd[1];
  const yaw = cmd[2];
  const weapon = cmd[5];
  const result: StepResult = {
    fired: false, jumped: false, landed: false, padded: false, reloaded: false, swapped: false,
  };

  s.cooldown = Math.max(0, s.cooldown - STEP);
  s.swap = Math.max(0, s.swap - STEP);
  s.boost = Math.max(0, s.boost - STEP);
  if (!s.locked && weapon !== s.weapon && WEAPONS[weapon]) {
    s.weapon = weapon;
    s.swap = 0.32;
    s.reload = 0;
    result.swapped = true;
  }
  const def = WEAPONS[s.weapon];
  if (s.reload > 0) {
    s.reload -= STEP;
    if (s.reload <= 0) {
      s.reload = 0;
      s.ammo[s.weapon] = def.mag;
    }
  }
  if (buttons & BTN.reload && s.reload === 0 && s.ammo[s.weapon] < def.mag) {
    s.reload = def.reload;
    result.reloaded = true;
  }
  if (buttons & BTN.fire && s.cooldown < 1e-6 && s.swap === 0 && s.reload === 0 && s.ammo[s.weapon] > 0) {
    s.ammo[s.weapon] -= 1;
    s.cooldown = def.interval;
    result.fired = true;
  }
  if (s.ammo[s.weapon] <= 0 && s.reload === 0 && s.swap === 0) {
    s.reload = def.reload;
    result.reloaded = true;
  }

  const forward = (buttons & BTN.fwd ? 1 : 0) - (buttons & BTN.back ? 1 : 0);
  const strafe = (buttons & BTN.right ? 1 : 0) - (buttons & BTN.left ? 1 : 0);
  const aiming = (buttons & BTN.aim) !== 0;
  let speed = PHYSICS.walk;
  if (buttons & BTN.sprint && forward > 0 && !aiming) speed = PHYSICS.sprint;
  if (aiming) speed *= 0.6;
  if (s.boost > 0) speed *= 1.3;

  let wx = -Math.sin(yaw) * forward + Math.cos(yaw) * strafe;
  let wz = -Math.cos(yaw) * forward - Math.sin(yaw) * strafe;
  const len = Math.hypot(wx, wz);
  if (len > 0) {
    wx /= len;
    wz /= len;
  }
  // Snappy on the ground, momentum preserving in the air.
  const accel = s.ground ? 16 : len > 0 ? 3.5 : 0.5;
  const k = Math.min(1, accel * STEP);
  s.vx += (wx * speed - s.vx) * k;
  s.vz += (wz * speed - s.vz) * k;

  const wasGround = s.ground;
  if (buttons & BTN.jump && s.ground) {
    s.vy = PHYSICS.jump;
    s.ground = false;
    result.jumped = true;
  }
  s.vy = Math.max(-40, s.vy - PHYSICS.gravity * STEP);

  const grounded = wasGround && s.vy <= 0;
  moveHorizontal(s, "x", s.vx * STEP, world, grounded);
  moveHorizontal(s, "z", s.vz * STEP, world, grounded);

  const falling = s.vy <= 0;
  const fallSpeed = -s.vy;
  let ny = s.y + s.vy * STEP;
  s.ground = false;
  for (const b of world.boxes) {
    if (!overlaps(b, s.x, ny, s.z)) continue;
    if (falling) {
      ny = b.y1;
      s.ground = true;
    } else {
      ny = b.y0 - PHYSICS.height - 0.001;
    }
    s.vy = 0;
  }
  if (ny <= 0) {
    ny = 0;
    s.vy = 0;
    s.ground = true;
  }
  s.y = ny;

  // Stick to stairs when walking down them.
  if (grounded && !s.ground) {
    const r = PHYSICS.radius;
    let top = s.y <= PHYSICS.step ? 0 : -Infinity;
    for (const b of world.boxes) {
      if (s.x + r > b.x0 && s.x - r < b.x1 && s.z + r > b.z0 && s.z - r < b.z1) {
        if (b.y1 <= s.y + 0.001 && b.y1 >= s.y - PHYSICS.step) top = Math.max(top, b.y1);
      }
    }
    if (top > -Infinity) {
      s.y = top;
      s.vy = 0;
      s.ground = true;
    }
  }
  result.landed = !wasGround && s.ground && fallSpeed > 6;

  if (s.ground) {
    for (const pad of world.pads) {
      if (Math.abs(s.x - pad.x) < 1.1 && Math.abs(s.z - pad.z) < 1.1 && Math.abs(s.y - pad.y) < 0.2) {
        s.vy = pad.power;
        s.ground = false;
        result.padded = true;
      }
    }
  }
  return result;
}

export function lookDir(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

export function anglesTo(dx: number, dy: number, dz: number): [number, number] {
  return [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))];
}

export function angleDiff(a: number, b: number) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded pellet spread so predicted tracers match the server's hit test. */
export function shotDirections(
  weapon: number, yaw: number, pitch: number, seq: number, aiming: boolean,
): Vec3[] {
  const def = WEAPONS[weapon];
  const rand = mulberry32(seq * 7919 + weapon * 131);
  const spread = aiming ? def.aimSpread : def.spread;
  const f = lookDir(yaw, pitch);
  const r: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const u: Vec3 = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  return Array.from({ length: def.pellets }, (_, i) => {
    const a = rand() * Math.PI * 2;
    const m = i === 0 && def.pellets > 1 ? 0 : Math.sqrt(rand()) * spread;
    const d: Vec3 = [0, 1, 2].map((n) => f[n] + r[n] * Math.cos(a) * m + u[n] * Math.sin(a) * m) as Vec3;
    const l = Math.hypot(d[0], d[1], d[2]);
    return [d[0] / l, d[1] / l, d[2] / l];
  });
}

export function rayBox(o: Vec3, d: Vec3, b: Box, maxT: number): number | null {
  let tmin = 0;
  let tmax = maxT;
  const mins = [b.x0, b.y0, b.z0];
  const maxs = [b.x1, b.y1, b.z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return null;
      continue;
    }
    let t1 = (mins[i] - o[i]) / d[i];
    let t2 = (maxs[i] - o[i]) / d[i];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}

export function raycastWorld(o: Vec3, d: Vec3, maxT: number, world: World): number {
  let best = maxT;
  if (d[1] < -1e-6) best = Math.min(best, Math.max(0, -o[1] / d[1]));
  for (const b of world.boxes) {
    const t = rayBox(o, d, b, best);
    if (t !== null && t < best) best = t;
  }
  return best;
}

export function raycastPlayer(
  o: Vec3, d: Vec3, px: number, py: number, pz: number, maxT: number,
): { t: number; head: boolean } | null {
  const cx = px - o[0];
  const cy = py + 1.55 - o[1];
  const cz = pz - o[2];
  const proj = cx * d[0] + cy * d[1] + cz * d[2];
  const distSq = cx * cx + cy * cy + cz * cz - proj * proj;
  const headR = 0.33;
  let head: number | null = null;
  if (proj > 0 && distSq < headR * headR) {
    const t = proj - Math.sqrt(headR * headR - distSq);
    if (t < maxT) head = t;
  }
  const body = rayBox(o, d, { x0: px - 0.44, x1: px + 0.44, y0: py, y1: py + 1.32, z0: pz - 0.44, z1: pz + 0.44 }, maxT);
  if (head !== null && (body === null || head <= body + 0.15)) return { t: head, head: true };
  if (body !== null) return { t: body, head: false };
  return null;
}
