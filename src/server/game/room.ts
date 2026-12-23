import {
  BTN, FLAG, GUNGAME_KILLS_PER_TIER, GUNGAME_ORDER, MAP_IDS, MAX_HP, MODES, MULTIKILL_MS, PHYSICS,
  PROTECT_MS, RESPAWN_MS, RESULTS_MS, STEP, TEAM_NAMES, TICK_RATE, WEAPONS, randomAppearance,
} from "@/game/shared/config";
import { getMap, type MapDef } from "@/game/shared/maps";
import {
  createSim, raycastPlayer, raycastWorld, rayBox, shotDirections, lookDir, stepPlayer, worldFor, type World,
} from "@/game/shared/sim";
import type {
  Appearance, Command, GameEvent, MatchResults, MatchState, MeState, PlayerInfo, PlayerRow,
  RoomSettings, RoomSummary, SimState, Vec3,
} from "@/game/shared/types";
import { botCommand, createBrain, type BotBrain } from "./bots";

export interface StatLine {
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  doubleKills: number;
  tripleKills: number;
  bestStreak: number;
  score: number;
}

export const emptyStats = (): StatLine => ({
  kills: 0, deaths: 0, assists: 0, headshots: 0, doubleKills: 0, tripleKills: 0, bestStreak: 0, score: 0,
});

/**
 * Where finished matches are reported. The dedicated server writes them to the database;
 * offline matches run this same room code in the browser and report nowhere.
 */
export interface RoomReporter {
  playerStats(dbId: string, stats: StatLine, won: boolean, finished: boolean): void;
  matchResult(code: string, mode: string, map: string, durationSec: number, results: MatchResults): void;
}

export const silentReporter: RoomReporter = {
  playerStats() {},
  matchResult() {},
};

export interface Listener {
  send(data: string): void;
  close(): void;
}

export interface Member {
  id: number;
  dbId: string | null;
  name: string;
  app: Appearance;
  team: number;
  bot: BotBrain | null;
  sim: SimState;
  yaw: number;
  aimYaw: number;
  pitch: number;
  sprinting: boolean;
  hp: number;
  alive: boolean;
  respawnAt: number;
  protectUntil: number;
  stats: StatLine;
  saved: boolean;
  streak: number;
  multi: number;
  lastKillAt: number;
  nemesis: number;
  tier: number;
  tierKills: number;
  damagers: Map<number, number>;
  ack: number;
  budget: number;
  budgetAt: number;
  lastInputAt: number;
  lastCmdAt: number;
  lastChatAt: number;
  ping: number;
  history: Array<[number, number, number, number]>;
  listener: Listener | null;
  detachedAt: number;
  inbox: GameEvent[];
}

interface Projectile {
  id: number;
  owner: number;
  seq: number;
  pos: Vec3;
  vel: Vec3;
  boost: boolean;
  life: number;
}

const BOT_NAMES = [
  "Biscuit", "Noodle", "Pixel", "Waffles", "Turbo", "Mango", "Sprocket", "Pickle", "Ziggy", "Mochi",
  "Nacho", "Bubbles", "Rusty", "Gizmo", "Pepper", "Domino", "Kiwi", "Banjo", "Tater", "Comet",
];

const round = (v: number) => Math.round(v * 100) / 100;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export class Room {
  readonly members = new Map<number, Member>();
  world!: World;
  private map!: MapDef;
  private nextId = 1;
  private nextProjectile = 1;
  private timer: ReturnType<typeof setInterval>;
  private projectiles: Projectile[] = [];
  private pickups: number[] = [];
  private events: GameEvent[] = [];
  private phase: "playing" | "ended" = "playing";
  private phaseEnds = 0;
  private matchStart = Date.now();
  private scores: [number, number] = [0, 0];
  private hill = -1;
  private hillTime = 0;
  private firstBlood = false;
  private rosterDirty = true;
  private rosterAt = 0;
  emptySince: number | null = Date.now();

  constructor(readonly code: string, public settings: RoomSettings, private readonly reporter: RoomReporter = silentReporter) {
    this.loadMap();
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (error) {
        console.error(`Room ${this.code} tick failed`, error);
      }
    }, 1000 / TICK_RATE);
  }

  private loadMap() {
    this.map = getMap(this.settings.map);
    this.world = worldFor(this.map);
    this.pickups = this.map.pickups.map(() => 0);
  }

  get humans() {
    let n = 0;
    for (const m of this.members.values()) if (!m.bot) n++;
    return n;
  }

  summary(): RoomSummary {
    return {
      code: this.code,
      name: this.settings.name,
      mode: this.settings.mode,
      map: this.settings.map,
      humans: this.humans,
      bots: this.members.size - this.humans,
      maxPlayers: this.settings.maxPlayers,
    };
  }

  pickupReady(i: number) {
    return this.pickups[i] === 0;
  }

  // ---------------------------------------------------------------- membership

  private pickTeam() {
    if (!MODES[this.settings.mode].teams) return 0;
    let red = 0;
    let blue = 0;
    for (const m of this.members.values()) m.team === 0 ? red++ : blue++;
    return red === blue ? (Math.random() < 0.5 ? 0 : 1) : red < blue ? 0 : 1;
  }

  private createMember(dbId: string | null, name: string, app: Appearance, bot: BotBrain | null): Member {
    const now = Date.now();
    const m: Member = {
      id: this.nextId++, dbId, name, app, team: this.pickTeam(), bot, sim: createSim(0, 0, 0),
      yaw: 0, aimYaw: 0, pitch: 0, sprinting: false, hp: MAX_HP, alive: false, respawnAt: now,
      protectUntil: 0, stats: emptyStats(), saved: false, streak: 0, multi: 0, lastKillAt: 0, nemesis: 0,
      tier: 0, tierKills: 0, damagers: new Map(), ack: 0, budget: 0.3, budgetAt: now, lastInputAt: now,
      lastCmdAt: now, lastChatAt: 0, ping: 0, history: [], listener: null, detachedAt: now, inbox: [],
    };
    this.members.set(m.id, m);
    this.spawn(m, now);
    this.rosterDirty = true;
    return m;
  }

  /** `dbId` is null for players without an account, such as offline practice. */
  join(dbId: string | null, name: string, app: Appearance): Member {
    if (this.humans >= this.settings.maxPlayers) throw new Error("That room is full.");
    // Make space by removing a bot first.
    if (this.members.size >= this.settings.maxPlayers) this.removeBot();
    const taken = new Set([...this.members.values()].map((m) => m.name));
    let unique = name;
    for (let i = 2; taken.has(unique); i++) unique = `${name.slice(0, 12)} (${i})`;
    const member = this.createMember(dbId, unique, app, null);
    this.emptySince = null;
    this.balanceBots();
    this.events.push({ e: "feed", text: `${unique} joined the arena` });
    return member;
  }

  private removeBot() {
    const teams = [0, 0];
    for (const m of this.members.values()) teams[m.team]++;
    const bots = [...this.members.values()].filter((m) => m.bot);
    bots.sort((a, b) => teams[b.team] - teams[a.team] || a.stats.score - b.stats.score);
    if (bots[0]) this.members.delete(bots[0].id);
    this.rosterDirty = true;
  }

  balanceBots() {
    const humans = this.humans;
    const target = Math.max(humans, Math.min(this.settings.botFill, this.settings.maxPlayers));
    while (this.members.size > target && this.members.size > humans) this.removeBot();
    while (this.members.size < target) {
      const used = new Set([...this.members.values()].map((m) => m.name));
      const free = BOT_NAMES.filter((n) => !used.has(n));
      const name = free[Math.floor(Math.random() * free.length)] ?? `Bot ${this.nextId}`;
      this.createMember(null, name, randomAppearance(), createBrain());
    }
    // Keep team sizes within one of each other.
    if (MODES[this.settings.mode].teams) {
      for (let guard = 0; guard < 8; guard++) {
        const all = [...this.members.values()];
        const red = all.filter((m) => m.team === 0).length;
        const blue = all.length - red;
        if (Math.abs(red - blue) < 2) break;
        const from = red > blue ? 0 : 1;
        const bot = all.find((m) => m.bot && m.team === from);
        if (!bot) break;
        bot.team = 1 - from;
        this.spawn(bot, Date.now());
      }
    }
  }

  remove(id: number) {
    const m = this.members.get(id);
    if (!m) return;
    this.persist(m, false, false);
    m.listener?.close();
    this.members.delete(id);
    this.rosterDirty = true;
    this.events.push({ e: "feed", text: `${m.name} left` });
    if (this.humans > 0) this.balanceBots();
    else this.emptySince = Date.now();
  }

  destroy() {
    clearInterval(this.timer);
    for (const m of this.members.values()) m.listener?.close();
    this.members.clear();
  }

  attach(m: Member, listener: Listener) {
    m.listener?.close();
    m.listener = listener;
    this.sendWelcome(m);
    listener.send(JSON.stringify({ k: "r", players: this.roster() }));
    m.inbox.push({ e: "spawn", id: m.id, p: [m.sim.x, m.sim.y, m.sim.z], yaw: m.yaw });
  }

  detach(m: Member, listener: Listener) {
    if (m.listener !== listener) return;
    m.listener = null;
    m.detachedAt = Date.now();
  }

  private sendWelcome(m: Member) {
    m.listener?.send(
      JSON.stringify({ k: "w", id: m.id, code: this.code, settings: this.settings, t: Date.now() }),
    );
  }

  // ---------------------------------------------------------------- input

  input(m: Member, cmds: unknown[], ping: unknown) {
    const now = Date.now();
    m.lastInputAt = now;
    if (finite(ping)) m.ping = Math.max(0, Math.min(999, Math.round(ping)));
    // Time budget: clients cannot simulate faster than real time (speed hack protection).
    m.budget = Math.min(0.75, m.budget + ((now - m.budgetAt) / 1000) * 1.03);
    m.budgetAt = now;
    for (const raw of cmds.slice(0, 60)) {
      if (!Array.isArray(raw) || raw.length < 7 || !raw.every(finite)) continue;
      const cmd = raw as Command;
      if (cmd[0] <= m.ack) continue;
      m.ack = cmd[0];
      m.lastCmdAt = now;
      if (m.budget < STEP) continue;
      m.budget -= STEP;
      cmd[4] = Math.max(-1.55, Math.min(1.55, cmd[4]));
      cmd[5] = Math.max(0, Math.min(WEAPONS.length - 1, Math.floor(cmd[5])));
      this.apply(m, cmd, now);
    }
  }

  chat(m: Member, text: unknown) {
    const now = Date.now();
    if (typeof text !== "string" || now - m.lastChatAt < 700) return;
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!clean) return;
    m.lastChatAt = now;
    this.events.push({ e: "chat", id: m.id, name: m.name, text: clean });
  }

  private apply(m: Member, cmd: Command, now: number) {
    m.yaw = cmd[3];
    m.aimYaw = cmd[3];
    m.pitch = cmd[4];
    if (!m.alive || this.phase !== "playing") return;
    m.sprinting = (cmd[1] & BTN.sprint) !== 0;
    if (stepPlayer(m.sim, cmd, this.world).fired) this.fire(m, cmd, now);
  }

  // ---------------------------------------------------------------- combat

  private enemies(a: Member, b: Member) {
    return a !== b && (!MODES[this.settings.mode].teams || a.team !== b.team);
  }

  /** Where a player was at time t, for lag compensation. */
  private positionAt(m: Member, t: number): Vec3 {
    const h = m.history;
    if (!h.length || t >= h[h.length - 1][0]) return [m.sim.x, m.sim.y, m.sim.z];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      const b = h[i];
      if (a[0] <= t) {
        const k = (t - a[0]) / Math.max(1, b[0] - a[0]);
        return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
      }
    }
    return [h[0][1], h[0][2], h[0][3]];
  }

  private fire(m: Member, cmd: Command, now: number) {
    const weapon = m.sim.weapon;
    const def = WEAPONS[weapon];
    const origin: Vec3 = [m.sim.x, m.sim.y + PHYSICS.eye, m.sim.z];
    const boost = m.sim.boost > 0;
    m.protectUntil = 0;

    if (def.projectile) {
      const dir = lookDir(cmd[3], cmd[4]);
      const speed = def.projectile.speed;
      const p: Projectile = {
        id: this.nextProjectile++, owner: m.id, seq: cmd[0], pos: [...origin],
        vel: [dir[0] * speed, dir[1] * speed, dir[2] * speed], boost, life: 4,
      };
      this.projectiles.push(p);
      this.events.push({ e: "proj", pid: p.id, id: m.id, seq: p.seq, o: p.pos.map(round) as Vec3, v: p.vel });
      return;
    }

    const rewind = m.bot ? now : Math.max(now - 450, Math.min(now, cmd[6]));
    const targets = [...this.members.values()]
      .filter((o) => o.alive && this.enemies(m, o))
      .map((o) => ({ o, p: this.positionAt(o, rewind) }));
    const hits: Array<[number, number, number, number]> = [];
    const damage = new Map<Member, { d: number; hs: boolean; p: Vec3 }>();

    for (const dir of shotDirections(weapon, cmd[3], cmd[4], cmd[0], (cmd[1] & BTN.aim) !== 0)) {
      const wall = raycastWorld(origin, dir, def.range, this.world);
      let best: { o: Member; t: number; head: boolean } | null = null;
      for (const { o, p } of targets) {
        const hit = raycastPlayer(origin, dir, p[0], p[1], p[2], best?.t ?? wall);
        if (hit) best = { o, ...hit };
      }
      const t = best?.t ?? wall;
      const point: Vec3 = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
      hits.push([round(point[0]), round(point[1]), round(point[2]), best ? 1 : wall < def.range ? 0 : 2]);
      if (!best) continue;
      const falloff =
        t <= def.falloffStart
          ? 1
          : Math.max(def.falloffMin, 1 - ((t - def.falloffStart) / (def.range - def.falloffStart || 1)) * (1 - def.falloffMin));
      const amount = def.damage * falloff * (best.head ? def.headshot : 1) * (boost ? 1.5 : 1);
      const entry = damage.get(best.o) ?? { d: 0, hs: false, p: point };
      entry.d += amount;
      entry.hs ||= best.head;
      damage.set(best.o, entry);
    }
    this.events.push({ e: "shot", id: m.id, w: weapon, o: origin.map(round) as Vec3, h: hits });
    for (const [victim, info] of damage) this.damage(victim, m, info.d, info.hs, weapon, info.p);
  }

  private updateProjectiles(dt: number) {
    const def = WEAPONS[4];
    this.projectiles = this.projectiles.filter((p) => {
      p.life -= dt;
      const speed = Math.hypot(...p.vel);
      const dir: Vec3 = [p.vel[0] / speed, p.vel[1] / speed, p.vel[2] / speed];
      const travel = speed * dt;
      const owner = this.members.get(p.owner);
      let t = raycastWorld(p.pos, dir, travel, this.world);
      let hit = t < travel;
      let direct: Member | null = null;
      for (const o of this.members.values()) {
        if (!o.alive || o.id === p.owner || (owner && !this.enemies(owner, o))) continue;
        const s = o.sim;
        const d = rayBox(p.pos, dir, { x0: s.x - 0.6, x1: s.x + 0.6, y0: s.y - 0.1, y1: s.y + 1.95, z0: s.z - 0.6, z1: s.z + 0.6 }, t);
        if (d !== null && d <= t) {
          t = d;
          hit = true;
          direct = o;
        }
      }
      for (let i = 0; i < 3; i++) p.pos[i] += dir[i] * t;
      if (!hit && p.life > 0) return true;
      // Step back from the surface so the blast is not inside the wall.
      const at: Vec3 = [p.pos[0] - dir[0] * 0.1, Math.max(0.05, p.pos[1] - dir[1] * 0.1), p.pos[2] - dir[2] * 0.1];
      this.events.push({ e: "boom", pid: p.id, id: p.owner, seq: p.seq, p: at.map(round) as Vec3 });
      const splash = def.projectile!.splash;
      for (const o of [...this.members.values()]) {
        if (!o.alive || (owner && o !== owner && !this.enemies(owner, o))) continue;
        const center: Vec3 = [o.sim.x, o.sim.y + 0.9, o.sim.z];
        const v: Vec3 = [center[0] - at[0], center[1] - at[1], center[2] - at[2]];
        const dist = o === direct ? 0 : Math.hypot(...v);
        if (dist > splash) continue;
        const len = Math.hypot(...v) || 1;
        const n: Vec3 = [v[0] / len, v[1] / len, v[2] / len];
        if (dist > 0.8 && raycastWorld(at, n, len, this.world) < len - 0.5) continue;
        const k = 1 - (dist / splash) * 0.75;
        o.sim.vx += n[0] * 13 * k;
        o.sim.vz += n[2] * 13 * k;
        o.sim.vy += (Math.max(0, n[1]) * 7 + 4) * k;
        o.sim.ground = false;
        const scale = o === owner ? 0.35 : 1;
        this.damage(o, owner ?? null, def.damage * k * scale * (p.boost ? 1.5 : 1), false, 4, center);
      }
      return false;
    });
  }

  private damage(victim: Member, attacker: Member | null, amount: number, hs: boolean, weapon: number, point: Vec3) {
    const now = Date.now();
    if (!victim.alive || this.phase !== "playing" || victim.protectUntil > now) return;
    const dmg = Math.round(amount);
    if (dmg <= 0) return;
    victim.hp -= dmg;
    const event: GameEvent = {
      e: "dmg", a: attacker?.id ?? 0, v: victim.id, d: dmg, hs, p: point.map(round) as Vec3,
    };
    if (!victim.bot) victim.inbox.push(event);
    if (attacker && attacker !== victim) {
      victim.damagers.set(attacker.id, now);
      if (!attacker.bot) attacker.inbox.push(event);
    }
    if (victim.hp <= 0) this.kill(victim, attacker, weapon, hs);
  }

  private kill(victim: Member, attacker: Member | null, weapon: number, hs: boolean) {
    const now = Date.now();
    victim.alive = false;
    victim.hp = 0;
    victim.streak = 0;
    victim.respawnAt = now + RESPAWN_MS;
    victim.stats.deaths++;
    victim.history = [];
    this.rosterDirty = true;

    let killer = attacker && attacker !== victim ? attacker : null;
    if (!killer) {
      const recent = [...victim.damagers].filter(([, t]) => now - t < 5000).sort((a, b) => b[1] - a[1])[0];
      killer = (recent && this.members.get(recent[0])) || null;
    }
    if (!killer) {
      this.events.push({ e: "kill", k: victim.id, v: victim.id, w: weapon, hs: false, multi: 0, streak: 0, first: false, revenge: false });
      victim.damagers.clear();
      return;
    }

    killer.streak++;
    killer.multi = now - killer.lastKillAt < MULTIKILL_MS ? killer.multi + 1 : 1;
    killer.lastKillAt = now;
    const st = killer.stats;
    st.kills++;
    st.score += 100 + (hs ? 25 : 0) + (killer.multi > 1 ? 50 : 0);
    if (hs) st.headshots++;
    if (killer.multi === 2) st.doubleKills++;
    if (killer.multi === 3) st.tripleKills++;
    st.bestStreak = Math.max(st.bestStreak, killer.streak);
    const first = !this.firstBlood;
    this.firstBlood = true;
    const revenge = killer.nemesis === victim.id;
    if (revenge) killer.nemesis = 0;
    victim.nemesis = killer.id;

    for (const [id, t] of victim.damagers) {
      const helper = this.members.get(id);
      if (helper && helper !== killer && now - t < 5000) {
        helper.stats.assists++;
        helper.stats.score += 40;
      }
    }
    victim.damagers.clear();
    this.events.push({
      e: "kill", k: killer.id, v: victim.id, w: weapon, hs, multi: killer.multi, streak: killer.streak, first, revenge,
    });

    const mode = this.settings.mode;
    if (mode === "tdm") {
      this.scores[killer.team]++;
      if (this.scores[killer.team] >= MODES.tdm.limit) this.endMatch();
    } else if (mode === "ffa") {
      if (st.kills >= MODES.ffa.limit) this.endMatch();
    } else if (mode === "gungame") {
      killer.tierKills++;
      if (killer.tierKills >= GUNGAME_KILLS_PER_TIER) {
        killer.tierKills = 0;
        killer.tier++;
        if (killer.tier >= GUNGAME_ORDER.length) {
          this.endMatch(killer);
        } else {
          const next = GUNGAME_ORDER[killer.tier];
          killer.sim.weapon = next;
          killer.sim.ammo[next] = WEAPONS[next].mag;
          killer.sim.reload = 0;
          killer.sim.swap = 0.32;
          this.events.push({ e: "tier", id: killer.id, tier: killer.tier });
        }
      }
    }
  }

  // ---------------------------------------------------------------- world

  private spawn(m: Member, now: number) {
    const teams = MODES[this.settings.mode].teams;
    const options = this.map.spawns.filter((s) => !teams || s.team === m.team);
    const ranked = options
      .map((s) => {
        let nearest = 60;
        for (const o of this.members.values()) {
          if (o === m || !o.alive || (teams && o.team === m.team)) continue;
          nearest = Math.min(nearest, Math.hypot(o.sim.x - s.x, o.sim.z - s.z));
        }
        return { s, score: nearest + Math.random() * 6 };
      })
      .sort((a, b) => b.score - a.score);
    const spot = ranked[Math.floor(Math.random() * Math.min(3, ranked.length))].s;
    const gun = this.settings.mode === "gungame";
    const weapon = gun ? GUNGAME_ORDER[Math.min(m.tier, GUNGAME_ORDER.length - 1)] : m.sim.weapon;
    m.sim = createSim(spot.x, spot.y, spot.z, weapon, gun);
    m.yaw = m.aimYaw = spot.yaw;
    m.pitch = 0;
    m.hp = MAX_HP;
    m.alive = true;
    m.protectUntil = now + PROTECT_MS;
    m.damagers.clear();
    m.history = [];
    if (m.bot) {
      m.bot.yaw = spot.yaw;
      m.bot.path = [];
      m.bot.target = 0;
    }
    this.events.push({ e: "spawn", id: m.id, p: [spot.x, spot.y, spot.z], yaw: spot.yaw });
  }

  private updatePickups(now: number) {
    this.map.pickups.forEach((p, i) => {
      if (this.pickups[i] && now >= this.pickups[i]) this.pickups[i] = 0;
      if (this.pickups[i]) return;
      for (const m of this.members.values()) {
        if (!m.alive || Math.hypot(m.sim.x - p.x, m.sim.z - p.z) > 1.2 || Math.abs(m.sim.y - p.y) > 1.5) continue;
        if (p.type === "health") {
          if (m.hp >= MAX_HP) continue;
          m.hp = Math.min(MAX_HP, m.hp + 50);
          this.pickups[i] = now + 15000;
        } else {
          m.sim.boost = 10;
          this.pickups[i] = now + 35000;
        }
        this.events.push({ e: "pickup", i, id: m.id, type: p.type });
        break;
      }
    });
  }

  private updateHill(dt: number) {
    const { x, y, z, r } = this.map.hill;
    const inside = [...this.members.values()].filter(
      (m) => m.alive && Math.hypot(m.sim.x - x, m.sim.z - z) < r && Math.abs(m.sim.y - y) < 2.5,
    );
    const teams = new Set(inside.map((m) => m.team));
    this.hill = teams.size === 0 ? -1 : teams.size > 1 ? -2 : inside[0].team;
    if (this.hill < 0) return;
    this.hillTime += dt;
    if (this.hillTime < 1) return;
    this.hillTime -= 1;
    this.scores[this.hill]++;
    for (const m of inside) m.stats.score += 10;
    this.rosterDirty = true;
    if (this.scores[this.hill] >= MODES.koth.limit) this.endMatch();
  }

  // ---------------------------------------------------------------- match flow

  private persist(m: Member, won: boolean, finished: boolean) {
    if (!m.dbId || m.saved) return;
    const s = m.stats;
    if (!finished && !s.kills && !s.deaths && !s.assists) return;
    m.saved = true;
    this.reporter.playerStats(m.dbId, { ...s }, won, finished);
  }

  private endMatch(gunWinner?: Member) {
    if (this.phase !== "playing") return;
    const now = Date.now();
    this.phase = "ended";
    this.phaseEnds = now + RESULTS_MS;
    const teams = MODES[this.settings.mode].teams;
    const ranked = [...this.members.values()].sort((a, b) =>
      this.settings.mode === "gungame"
        ? b.tier - a.tier || b.tierKills - a.tierKills || b.stats.kills - a.stats.kills
        : b.stats.score - a.stats.score || b.stats.kills - a.stats.kills,
    );
    if (this.settings.mode === "ffa") ranked.sort((a, b) => b.stats.kills - a.stats.kills || a.stats.deaths - b.stats.deaths);
    const winnerTeam = !teams || this.scores[0] === this.scores[1] ? -1 : this.scores[0] > this.scores[1] ? 0 : 1;
    const top = gunWinner ?? ranked[0];
    const results: MatchResults = {
      winner: teams ? (winnerTeam < 0 ? "Draw" : `${TEAM_NAMES[winnerTeam]} Team`) : (top?.name ?? "Nobody"),
      winnerTeam,
      winnerId: teams ? 0 : (top?.id ?? 0),
      rows: ranked.map((m) => ({
        id: m.id, name: m.name, team: m.team, kills: m.stats.kills, deaths: m.stats.deaths, score: m.stats.score,
      })),
    };
    for (const m of this.members.values()) {
      this.persist(m, teams ? m.team === winnerTeam : m === top, true);
    }
    this.reporter.matchResult(this.code, this.settings.mode, this.settings.map, Math.round((now - this.matchStart) / 1000), results);
    this.projectiles = [];
    this.events.push({ e: "end", results });
    this.rosterDirty = true;
  }

  private newMatch() {
    const now = Date.now();
    // Public rooms rotate through the maps; private rooms keep the host's choice.
    if (!this.settings.isPrivate) {
      const next = MAP_IDS[(MAP_IDS.indexOf(this.settings.map) + 1) % MAP_IDS.length];
      this.settings = { ...this.settings, map: next };
    }
    this.loadMap();
    this.phase = "playing";
    this.matchStart = now;
    this.scores = [0, 0];
    this.hill = -1;
    this.firstBlood = false;
    this.projectiles = [];
    for (const m of this.members.values()) {
      Object.assign(m, { stats: emptyStats(), saved: false, streak: 0, multi: 0, nemesis: 0, tier: 0, tierKills: 0, alive: false });
    }
    for (const m of this.members.values()) {
      this.sendWelcome(m);
      this.spawn(m, now);
    }
    this.events.push({ e: "start" });
    this.rosterDirty = true;
  }

  private tick() {
    if (this.humans === 0) return;
    const now = Date.now();
    const dt = 1 / TICK_RATE;

    if (this.phase === "playing") {
      for (const m of this.members.values()) {
        if (!m.alive) continue;
        if (m.bot) {
          for (let i = 0; i < 2 && m.alive; i++) this.apply(m, botCommand(this, m, now), now);
        } else if (now - m.lastCmdAt > 350) {
          // Stalled clients still obey gravity.
          const idle: Command = [m.ack, 0, m.yaw, m.aimYaw, m.pitch, m.sim.weapon, now];
          stepPlayer(m.sim, idle, this.world);
          stepPlayer(m.sim, idle, this.world);
        }
      }
      this.updateProjectiles(dt);
      this.updatePickups(now);
      if (this.settings.mode === "koth") this.updateHill(dt);
      for (const m of this.members.values()) if (!m.alive && now >= m.respawnAt) this.spawn(m, now);
      if (now - this.matchStart >= MODES[this.settings.mode].time * 1000) this.endMatch();
    } else if (now >= this.phaseEnds) {
      this.newMatch();
    }

    for (const m of this.members.values()) {
      if (!m.alive) continue;
      m.history.push([now, m.sim.x, m.sim.y, m.sim.z]);
      if (m.history.length > TICK_RATE) m.history.shift();
    }
    this.broadcast(now);
  }

  private roster(): PlayerInfo[] {
    return [...this.members.values()].map((m) => ({
      id: m.id, name: m.name, team: m.team, bot: m.bot !== null, app: m.app, kills: m.stats.kills,
      deaths: m.stats.deaths, assists: m.stats.assists, score: m.stats.score, ping: m.ping, tier: m.tier,
    }));
  }

  private broadcast(now: number) {
    if ((this.rosterDirty && now - this.rosterAt > 200) || now - this.rosterAt > 2000) {
      const msg = JSON.stringify({ k: "r", players: this.roster() });
      for (const m of this.members.values()) m.listener?.send(msg);
      this.rosterDirty = false;
      this.rosterAt = now;
    }

    const rows: PlayerRow[] = [...this.members.values()].map((m) => {
      const flags =
        (m.alive ? FLAG.alive : 0) | (m.sim.ground ? FLAG.ground : 0) | (m.sprinting ? FLAG.sprint : 0) |
        (m.protectUntil > now ? FLAG.protected : 0) | (m.sim.boost > 0 ? FLAG.boosted : 0);
      return [m.id, round(m.sim.x), round(m.sim.y), round(m.sim.z), round(m.aimYaw), round(m.pitch), m.hp, m.sim.weapon, flags];
    });
    const match: MatchState = {
      phase: this.phase,
      left: Math.max(
        0,
        this.phase === "playing"
          ? MODES[this.settings.mode].time - (now - this.matchStart) / 1000
          : (this.phaseEnds - now) / 1000,
      ),
      scores: this.scores,
      limit: MODES[this.settings.mode].limit,
      hill: this.hill,
    };
    const mask = this.pickups.reduce((acc, t, i) => (t === 0 ? acc | (1 << i) : acc), 0);
    const head = `{"k":"s","t":${now},"p":${JSON.stringify(rows)},"pk":${mask},"m":${JSON.stringify(match)}`;
    const shared = this.events;
    this.events = [];

    for (const m of this.members.values()) {
      if (!m.listener) {
        if (m.inbox.length > 40) m.inbox.splice(0, m.inbox.length - 40);
        continue;
      }
      const me: MeState = {
        ...m.sim, ack: m.ack, hp: m.hp, alive: m.alive,
        respawn: Math.max(0, (m.respawnAt - now) / 1000), prot: m.protectUntil > now,
      };
      const events = m.inbox.length ? shared.concat(m.inbox) : shared;
      m.inbox = [];
      m.listener.send(`${head},"me":${JSON.stringify(me)},"ev":${JSON.stringify(events)}}`);
    }
  }
}
