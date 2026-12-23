import { BTN, MODES, PHYSICS } from "@/game/shared/config";
import { getMap, type MapDef } from "@/game/shared/maps";
import { angleDiff, anglesTo, raycastWorld, worldFor } from "@/game/shared/sim";
import type { Command, Difficulty, MapId, Vec3 } from "@/game/shared/types";
import type { Member, Room } from "./room";

type Point = [number, number];

const CELL = 1;

/** Ground level walkability grid with A* path finding. */
class NavGrid {
  readonly n: number;
  private readonly open: Uint8Array;

  constructor(private readonly map: MapDef) {
    this.n = Math.floor((map.half * 2) / CELL);
    this.open = new Uint8Array(this.n * this.n);
    const boxes = worldFor(map).boxes.filter((b) => b.y1 > PHYSICS.step && b.y0 < PHYSICS.height);
    for (let j = 0; j < this.n; j++) {
      for (let i = 0; i < this.n; i++) {
        const [x, z] = this.center(j * this.n + i);
        const blocked = boxes.some((b) => x + 0.45 > b.x0 && x - 0.45 < b.x1 && z + 0.45 > b.z0 && z - 0.45 < b.z1);
        this.open[j * this.n + i] = blocked ? 0 : 1;
      }
    }
  }

  center(index: number): Point {
    return [
      -this.map.half + (index % this.n + 0.5) * CELL,
      -this.map.half + (Math.floor(index / this.n) + 0.5) * CELL,
    ];
  }

  private nearestOpen(x: number, z: number): number {
    const clamp = (v: number) => Math.max(0, Math.min(this.n - 1, Math.floor((v + this.map.half) / CELL)));
    const ci = clamp(x);
    const cj = clamp(z);
    for (let r = 0; r < 8; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          const i = ci + di;
          const j = cj + dj;
          if (i >= 0 && j >= 0 && i < this.n && j < this.n && this.open[j * this.n + i]) return j * this.n + i;
        }
      }
    }
    return cj * this.n + ci;
  }

  randomPoint(): Point {
    for (let k = 0; k < 40; k++) {
      const index = Math.floor(Math.random() * this.open.length);
      if (this.open[index]) return this.center(index);
    }
    return [0, 0];
  }

  findPath(from: Point, to: Point): Point[] {
    const n = this.n;
    const start = this.nearestOpen(from[0], from[1]);
    const goal = this.nearestOpen(to[0], to[1]);
    const cost = new Float32Array(n * n).fill(Infinity);
    const parent = new Int32Array(n * n).fill(-1);
    const heap: Array<[number, number]> = [];
    const push = (f: number, v: number) => {
      heap.push([f, v]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          let s = i;
          const l = i * 2 + 1;
          if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
          if (l + 1 < heap.length && heap[l + 1][0] < heap[s][0]) s = l + 1;
          if (s === i) break;
          [heap[s], heap[i]] = [heap[i], heap[s]];
          i = s;
        }
      }
      return top[1];
    };
    const gx = goal % n;
    const gz = Math.floor(goal / n);
    cost[start] = 0;
    push(0, start);
    while (heap.length) {
      const cur = pop();
      if (cur === goal) break;
      const ci = cur % n;
      const cj = Math.floor(cur / n);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const i = ci + di;
          const j = cj + dj;
          if (i < 0 || j < 0 || i >= n || j >= n || !this.open[j * n + i]) continue;
          if (di && dj && (!this.open[cj * n + i] || !this.open[j * n + ci])) continue;
          const next = j * n + i;
          const c = cost[cur] + (di && dj ? 1.414 : 1);
          if (c < cost[next]) {
            cost[next] = c;
            parent[next] = cur;
            push(c + Math.hypot(i - gx, j - gz), next);
          }
        }
      }
    }
    const path: Point[] = [];
    for (let v = goal; v !== -1 && v !== start; v = parent[v]) path.push(this.center(v));
    return path.reverse();
  }
}

const grids = new Map<MapId, NavGrid>();
export function navFor(id: MapId) {
  let grid = grids.get(id);
  if (!grid) {
    grid = new NavGrid(getMap(id));
    grids.set(id, grid);
  }
  return grid;
}

const SKILL: Record<Difficulty, { reaction: number; error: number; turn: number; trigger: number }> = {
  easy: { reaction: 700, error: 0.11, turn: 3.5, trigger: 0.45 },
  normal: { reaction: 420, error: 0.06, turn: 6.5, trigger: 0.75 },
  hard: { reaction: 220, error: 0.028, turn: 11, trigger: 1 },
};

export interface BotBrain {
  seq: number;
  yaw: number;
  pitch: number;
  target: number;
  reactAt: number;
  nextSense: number;
  path: Point[];
  repathAt: number;
  strafe: number;
  strafeUntil: number;
  errYaw: number;
  errPitch: number;
  errUntil: number;
  weapon: number;
  weaponUntil: number;
  checkAt: number;
  checkX: number;
  checkZ: number;
  jumpUntil: number;
}

export function createBrain(): BotBrain {
  return {
    seq: 0, yaw: Math.random() * 6, pitch: 0, target: 0, reactAt: 0, nextSense: 0, path: [], repathAt: 0,
    strafe: 1, strafeUntil: 0, errYaw: 0, errPitch: 0, errUntil: 0, weapon: 1, weaponUntil: 0,
    checkAt: 0, checkX: 0, checkZ: 0, jumpUntil: 0,
  };
}

function canSee(room: Room, from: Member, to: Member) {
  const o: Vec3 = [from.sim.x, from.sim.y + PHYSICS.eye, from.sim.z];
  const d: Vec3 = [to.sim.x - o[0], to.sim.y + 1.2 - o[1], to.sim.z - o[2]];
  const dist = Math.hypot(d[0], d[1], d[2]);
  if (dist < 0.01) return true;
  const dir: Vec3 = [d[0] / dist, d[1] / dist, d[2] / dist];
  return raycastWorld(o, dir, dist, room.world) >= dist - 0.05;
}

/** Produces one input command for a bot; it goes through the same simulation as human input. */
export function botCommand(room: Room, me: Member, now: number): Command {
  const brain = me.bot!;
  const skill = SKILL[room.settings.difficulty];
  const teams = MODES[room.settings.mode].teams;
  const s = me.sim;

  if (now >= brain.nextSense) {
    brain.nextSense = now + 150;
    let best = 0;
    let bestDist = 55;
    for (const other of room.members.values()) {
      if (other === me || !other.alive || (teams && other.team === me.team)) continue;
      const dist = Math.hypot(other.sim.x - s.x, other.sim.z - s.z);
      const [yaw] = anglesTo(other.sim.x - s.x, 0, other.sim.z - s.z);
      const inView = Math.abs(angleDiff(yaw, brain.yaw)) < 1.9 || dist < 9 || me.damagers.has(other.id);
      if (inView && dist < bestDist && canSee(room, me, other)) {
        best = other.id;
        bestDist = dist;
      }
    }
    if (best && best !== brain.target) brain.reactAt = now + skill.reaction * (0.7 + Math.random() * 0.6);
    brain.target = best;
  }

  let buttons = 0;
  let wantYaw = brain.yaw;
  let wantPitch = 0;
  let moveYaw: number | null = null;
  const enemy = brain.target ? room.members.get(brain.target) : undefined;

  if (now > brain.errUntil) {
    brain.errYaw = (Math.random() - 0.5) * 2 * skill.error;
    brain.errPitch = (Math.random() - 0.5) * 1.4 * skill.error;
    brain.errUntil = now + 250 + Math.random() * 350;
  }

  if (enemy && enemy.alive) {
    const dx = enemy.sim.x - s.x;
    const dz = enemy.sim.z - s.z;
    const dist = Math.hypot(dx, dz);
    if (now > brain.weaponUntil) {
      brain.weaponUntil = now + 2500 + Math.random() * 3000;
      const roll = Math.random();
      if (dist < 8) brain.weapon = roll < 0.75 ? 2 : 1;
      else if (dist > 24) brain.weapon = roll < 0.55 ? 3 : 1;
      else brain.weapon = roll < 0.68 ? 1 : roll < 0.82 ? 4 : roll < 0.92 ? 0 : 2;
    }
    const aimY = s.weapon === 4 && enemy.sim.ground ? enemy.sim.y + 0.3 : enemy.sim.y + 1.1;
    const lead = s.weapon === 4 ? dist / 30 : 0;
    const [yaw, pitch] = anglesTo(dx + enemy.sim.vx * lead, aimY - (s.y + PHYSICS.eye), dz + enemy.sim.vz * lead);
    wantYaw = yaw + brain.errYaw;
    wantPitch = pitch + brain.errPitch;
    const aligned = Math.abs(angleDiff(wantYaw, brain.yaw)) < 0.1 + 0.8 / Math.max(dist, 1);
    const inRange = s.weapon !== 2 || dist < 18;
    if (aligned && inRange && now > brain.reactAt && Math.random() < skill.trigger) buttons |= BTN.fire;
    if (s.weapon === 3) buttons |= BTN.aim;

    const preferred = s.weapon === 2 ? 4 : s.weapon === 3 ? 26 : 12;
    if (dist > preferred + 3) buttons |= BTN.fwd;
    else if (dist < preferred - 3) buttons |= BTN.back;
    if (now > brain.strafeUntil) {
      brain.strafe = Math.random() < 0.5 ? -1 : 1;
      brain.strafeUntil = now + 400 + Math.random() * 1100;
    }
    buttons |= brain.strafe > 0 ? BTN.right : BTN.left;
    if (Math.random() < 0.006) buttons |= BTN.jump;
    brain.path = [];
  } else {
    if (!brain.path.length || now > brain.repathAt) {
      brain.repathAt = now + 5000 + Math.random() * 4000;
      const nav = navFor(room.settings.map);
      const map = getMap(room.settings.map);
      let goal: Point = nav.randomPoint();
      const health = map.pickups.findIndex((p, i) => p.type === "health" && p.y < 0.5 && room.pickupReady(i));
      if (me.hp < 55 && health >= 0) {
        goal = [map.pickups[health].x, map.pickups[health].z];
      } else if (room.settings.mode === "koth") {
        const a = Math.random() * 6.28;
        goal = [map.hill.x + Math.cos(a) * map.hill.r * 0.7, map.hill.z + Math.sin(a) * map.hill.r * 0.7];
      } else if (Math.random() < 0.6) {
        const foes = [...room.members.values()].filter((o) => o !== me && o.alive && (!teams || o.team !== me.team));
        const foe = foes[Math.floor(Math.random() * foes.length)];
        if (foe) goal = [foe.sim.x, foe.sim.z];
      }
      brain.path = nav.findPath([s.x, s.z], goal);
    }
    while (brain.path.length && Math.hypot(brain.path[0][0] - s.x, brain.path[0][1] - s.z) < 0.8) brain.path.shift();
    const next = brain.path[Math.min(1, brain.path.length - 1)];
    if (next) {
      [wantYaw] = anglesTo(next[0] - s.x, 0, next[1] - s.z);
      moveYaw = wantYaw;
      buttons |= BTN.fwd;
      if (brain.path.length > 9) buttons |= BTN.sprint;
    }
    if (s.ammo[s.weapon] < 3) buttons |= BTN.reload;
  }

  if (now > brain.checkAt) {
    const moved = Math.hypot(s.x - brain.checkX, s.z - brain.checkZ);
    if (brain.checkAt && moved < 0.5 && buttons & (BTN.fwd | BTN.back)) {
      brain.jumpUntil = now + 250;
      brain.path = [];
      brain.strafe *= -1;
    }
    brain.checkAt = now + 900;
    brain.checkX = s.x;
    brain.checkZ = s.z;
  }
  if (now < brain.jumpUntil) buttons |= BTN.jump;

  const maxTurn = skill.turn / 60;
  brain.yaw += Math.max(-maxTurn, Math.min(maxTurn, angleDiff(wantYaw, brain.yaw)));
  brain.pitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - brain.pitch));
  brain.seq += 1;
  return [brain.seq, buttons, moveYaw ?? brain.yaw, brain.yaw, brain.pitch, brain.weapon, now];
}
