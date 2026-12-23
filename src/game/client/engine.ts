import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  BTN, FLAG, GUNGAME_ORDER, INTERP_DELAY, MODES, PHYSICS, STEP, TEAM_COLORS, WEAPONS,
} from "@/game/shared/config";
import { getMap, type MapDef } from "@/game/shared/maps";
import {
  angleDiff, anglesTo, cloneSim, lookDir, raycastPlayer, raycastWorld, shotDirections, stepPlayer, worldFor, type World,
} from "@/game/shared/sim";
import type {
  Command, GameEvent, MatchResults, MatchState, MeState, PlayerInfo, PlayerRow, RoomSettings, ServerMsg,
  SimState, SnapshotMsg, Vec3, WelcomeMsg,
} from "@/game/shared/types";
import { Sfx } from "./audio";
import { Character, NameTag } from "./character";
import { Effects } from "./effects";
import type { Connection, NetStatus } from "./net";
import { QUALITY, type QualityPreset, type Settings } from "./settings";
import { Stage, verticalFov } from "./stage";
import { toonRamp } from "./textures";
import { buildWeapon, type WeaponModel } from "./weapons";
import { buildWorld, type WorldView } from "./world";

export interface FeedEntry {
  id: number; killer: string; victim: string; killerColor: string; victimColor: string;
  weapon: number; headshot: boolean; mine: boolean; at: number;
}
export interface Line { id: number; text: string; name?: string; at: number }
export interface Banner { id: number; title: string; sub: string; color: string; at: number }

export interface Hud {
  status: NetStatus;
  offline: boolean;
  code: string;
  settings: RoomSettings | null;
  myId: number;
  hp: number;
  alive: boolean;
  respawn: number;
  protected: boolean;
  boost: number;
  weapon: number;
  ammo: number;
  reload: number;
  weaponLocked: boolean;
  match: MatchState | null;
  players: PlayerInfo[];
  feed: FeedEntry[];
  notices: Line[];
  chat: Line[];
  banner: Banner | null;
  hitAt: number;
  hitHead: boolean;
  hurt: Array<{ id: number; angle: number; at: number }>;
  results: MatchResults | null;
  deathBy: { name: string; weapon: number } | null;
  scoped: boolean;
  spread: number;
  paused: boolean;
  freeLook: boolean;
  chatOpen: boolean;
  scoreboard: boolean;
  view: "fps" | "tps";
  ping: number;
  fps: number;
  now: number;
}

interface Remote {
  char: Character;
  tag: NameTag;
  key: string;
  x: number;
  y: number;
  z: number;
  speed: number;
  alive: boolean;
  lastShot: number;
  stepPhase: number;
}

const BANNER_MULTI = ["", "", "DOUBLE KILL!", "TRIPLE KILL!", "MEGA KILL!", "MONSTER KILL!"];
const round4 = (v: number) => Math.round(v * 10000) / 10000;

export class GameClient {
  private readonly stage: Stage;
  private readonly preset: QualityPreset;
  private readonly vmScene = new THREE.Scene();
  private readonly vmCamera = new THREE.PerspectiveCamera(58, 1, 0.02, 10);
  private readonly vmHolder = new THREE.Group();
  private readonly vmModels = new Map<number, WeaponModel>();
  private readonly vmMaterials: THREE.Material[] = [];
  private readonly vmFlash: THREE.Mesh;
  private vmWeapon = -1;
  private vmRecoil = 0;
  private vmAim = 0;
  private sway = new THREE.Vector2();

  private world: WorldView | null = null;
  private map: MapDef | null = null;
  private simWorld: World | null = null;
  private readonly effects: Effects;
  private readonly sfx: Sfx;
  private readonly conn: Connection;

  private myId = 0;
  private me: MeState | null = null;
  private predicted: SimState | null = null;
  private pending: Command[] = [];
  private seq = 0;
  private accumulator = 0;
  private readonly prev = new THREE.Vector3();
  private readonly error = new THREE.Vector3();
  private readonly renderPos = new THREE.Vector3();
  private smoothY = 0;
  private yaw = 0;
  private pitch = 0;
  private selected = 1;
  private lastSelected = 0;
  private keys = new Set<string>();
  private firing = false;
  private aiming = false;
  private freeLook = false;
  private lockedOnce = false;
  /** Free look only: turn while the cursor rests against a screen edge. */
  private edge = 0;

  private roster = new Map<number, PlayerInfo>();
  private remotes = new Map<number, Remote>();
  private self: Character | null = null;
  private selfKey = "";
  private snapshots: Array<{ t: number; rows: Map<number, PlayerRow> }> = [];
  private clock: number | null = null;

  private raf = 0;
  private lastFrame = performance.now();
  private time = 0;
  private shake = 0;
  private bob = 0;
  private stepCounter = 0;
  private deathAngle = 0;
  private readonly deathSpot = new THREE.Vector3();
  private hudTimer = 0;
  private mapTimer = 0;
  private frames = 0;
  private fpsTimer = 0;
  private eventId = 1;
  private minimap: HTMLCanvasElement | null = null;
  private minimapBase: HTMLCanvasElement | null = null;
  private readonly hud: Hud;

  constructor(
    host: HTMLElement,
    connect: (onMessage: (msg: ServerMsg) => void, onStatus: (status: NetStatus) => void) => Connection,
    private settings: Settings,
    private readonly onHud: (hud: Hud) => void,
  ) {
    this.preset = QUALITY[settings.quality];
    this.stage = new Stage(host, this.preset, { scene: this.vmScene, camera: this.vmCamera });
    this.effects = new Effects(this.stage.scene, this.preset.particles);
    this.sfx = new Sfx(settings.volume, settings.announcer);
    this.sfx.resume();
    this.hud = {
      status: "connecting", offline: false, code: "", settings: null, myId: 0, hp: 100, alive: false, respawn: 0,
      protected: false, boost: 0, weapon: 1, ammo: 30, reload: 0, weaponLocked: false, match: null,
      players: [], feed: [], notices: [], chat: [], banner: null, hitAt: 0, hitHead: false, hurt: [],
      results: null, deathBy: null, scoped: false, spread: 0, paused: true, freeLook: false,
      chatOpen: false, scoreboard: false, view: settings.view, ping: 0, fps: 0, now: 0,
    };

    this.vmScene.add(new THREE.HemisphereLight("#ffffff", "#8a7a6a", 1.7));
    const sun = new THREE.DirectionalLight("#fff3da", 1.6);
    sun.position.set(0.6, 1, 0.4);
    this.vmScene.add(sun, this.vmHolder);
    const flashMat = new THREE.MeshBasicMaterial({
      color: "#fff2b0", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.vmMaterials.push(flashMat);
    this.vmFlash = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), flashMat);
    this.vmFlash.visible = false;
    this.vmHolder.add(this.vmFlash);

    this.bindInput();
    this.conn = connect(
      (msg) => this.onMessage(msg),
      (status) => {
        this.hud.status = status;
        this.pushHud();
      },
    );
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- public API

  setMinimap(canvas: HTMLCanvasElement | null) {
    this.minimap = canvas;
  }

  updateSettings(settings: Settings) {
    this.settings = settings;
    this.sfx.setVolume(settings.volume);
    this.sfx.announcer = settings.announcer;
    this.hud.view = settings.view;
    this.pushHud();
  }

  resume() {
    this.sfx.resume();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (this.freeLook) {
      this.setPaused(false);
      return;
    }
    const canvas = this.stage.renderer.domElement;
    const fallback = () => {
      // Embedded previews may forbid pointer lock: fall back to free mouse look.
      // (A lock that worked before can fail briefly right after Esc, so ignore that.)
      if (!this.lockedOnce && window.self !== window.top) this.enableFreeLook();
    };
    try {
      const request = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      request?.catch?.(fallback);
    } catch {
      fallback();
    }
  }

  sendChat(text: string) {
    if (text.trim()) this.conn.chat(text);
    this.setChatOpen(false);
  }

  setChatOpen(open: boolean) {
    this.hud.chatOpen = open;
    this.releaseControls();
    this.pushHud();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.unbindInput();
    if (document.pointerLockElement) document.exitPointerLock();
    this.conn.close();
    this.clearActors();
    this.effects.dispose();
    this.world?.dispose();
    this.sfx.dispose();
    this.vmScene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.vmMaterials.forEach((m) => m.dispose());
    this.stage.dispose();
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const canvas = this.stage.renderer.domElement;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("blur", this.onBlur);
    canvas.addEventListener("mousedown", this.onMouseDown);
    canvas.addEventListener("wheel", this.onWheel, { passive: true });
    canvas.addEventListener("contextmenu", this.onContext);
    document.addEventListener("pointerlockchange", this.onLockChange);
  }

  private unbindInput() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("pointerlockchange", this.onLockChange);
  }

  private releaseControls() {
    this.keys.clear();
    this.firing = false;
    this.aiming = false;
  }

  private setPaused(paused: boolean) {
    this.hud.paused = paused;
    if (paused) this.releaseControls();
    this.pushHud();
  }

  private enableFreeLook() {
    this.freeLook = true;
    this.hud.freeLook = true;
    this.setPaused(false);
  }

  private onLockChange = () => {
    const locked = document.pointerLockElement === this.stage.renderer.domElement;
    this.lockedOnce ||= locked;
    this.setPaused(!locked);
  };
  private onBlur = () => this.releaseControls();
  private onContext = (e: Event) => e.preventDefault();

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.hud.chatOpen || e.target instanceof HTMLInputElement) return;
    if (e.code === "Tab") {
      e.preventDefault();
      this.hud.scoreboard = true;
      this.pushHud();
      return;
    }
    if (e.code === "Escape" && this.freeLook) {
      this.setPaused(!this.hud.paused);
      return;
    }
    if (this.hud.paused) return;
    if (e.code === "Enter" || e.code === "KeyT") {
      e.preventDefault();
      this.setChatOpen(true);
      return;
    }
    if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
    if (e.code === "KeyV" && !e.repeat) {
      this.settings = { ...this.settings, view: this.settings.view === "fps" ? "tps" : "fps" };
      this.hud.view = this.settings.view;
    }
    if (e.code === "KeyQ") this.select(this.lastSelected);
    const digit = /^Digit([1-5])$/.exec(e.code);
    if (digit) this.select(Number(digit[1]) - 1);
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Tab") {
      this.hud.scoreboard = false;
      this.pushHud();
    }
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent) => {
    e.preventDefault();
    if (this.hud.paused) {
      this.resume();
      return;
    }
    if (e.button === 0) this.firing = true;
    if (e.button === 2) this.aiming = true;
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.firing = false;
    if (e.button === 2) this.aiming = false;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.hud.paused) return;
    const locked = document.pointerLockElement === this.stage.renderer.domElement;
    if (this.freeLook && !locked) {
      const at = e.clientX / window.innerWidth;
      this.edge = at < 0.06 ? 1 : at > 0.94 ? -1 : 0;
    }
    if (!locked && !(this.freeLook && e.target === this.stage.renderer.domElement)) return;
    // Ignore the occasional huge jump some browsers report.
    if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
    const zoom = this.stage.camera.fov / verticalFov(this.settings.fov);
    const s = 0.0023 * this.settings.sensitivity * Math.min(1, zoom);
    this.yaw -= e.movementX * s;
    this.pitch -= e.movementY * s * (this.settings.invertY ? -1 : 1);
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
    this.sway.x += e.movementX;
    this.sway.y += e.movementY;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.hud.paused || !e.deltaY) return;
    this.select((this.selected + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length);
  };

  private select(weapon: number) {
    if (this.predicted?.locked || weapon === this.selected) return;
    this.lastSelected = this.selected;
    this.selected = weapon;
  }

  private readButtons() {
    if (this.hud.paused || this.hud.chatOpen) return 0;
    const k = this.keys;
    let b = 0;
    if (k.has("KeyW")) b |= BTN.fwd;
    if (k.has("KeyS")) b |= BTN.back;
    if (k.has("KeyA")) b |= BTN.left;
    if (k.has("KeyD")) b |= BTN.right;
    if (k.has("Space")) b |= BTN.jump;
    if (k.has("ShiftLeft") || k.has("ShiftRight")) b |= BTN.sprint;
    if (k.has("KeyR")) b |= BTN.reload;
    if (this.firing) b |= BTN.fire;
    if (this.aiming) b |= BTN.aim;
    return b;
  }

  // ---------------------------------------------------------------- network

  private onMessage(msg: ServerMsg) {
    if (msg.k === "w") this.onWelcome(msg);
    else if (msg.k === "r") {
      this.roster = new Map(msg.players.map((p) => [p.id, p]));
      this.hud.players = msg.players;
    } else this.onSnapshot(msg);
  }

  private onWelcome(msg: WelcomeMsg) {
    this.myId = msg.id;
    this.hud.offline = this.conn.offline === true;
    if (this.map?.id !== msg.settings.map) {
      this.world?.dispose();
      this.map = getMap(msg.settings.map);
      this.simWorld = worldFor(this.map);
      this.world = buildWorld(this.stage.scene, this.map, this.preset);
      this.minimapBase = this.paintMinimap(this.map);
    }
    this.clearActors();
    this.effects.clear();
    this.predicted = null;
    this.pending = [];
    this.snapshots = [];
    Object.assign(this.hud, { myId: msg.id, code: msg.code, settings: msg.settings, results: null, deathBy: null });
    this.pushHud();
  }

  private onSnapshot(msg: SnapshotMsg) {
    if (!this.world) return;
    const sample = msg.t - performance.now();
    if (this.clock === null || sample > this.clock) this.clock = sample;
    else this.clock += (sample - this.clock) * 0.01;

    this.snapshots.push({ t: msg.t, rows: new Map(msg.p.map((r) => [r[0], r])) });
    if (this.snapshots.length > 40) this.snapshots.shift();

    this.hud.match = msg.m;
    this.me = msg.me;
    this.reconcile(msg.me);
    this.world.setPickups(msg.pk);
    this.world.setHill(this.hud.settings?.mode === "koth", msg.m.hill);
    for (const ev of msg.ev) this.onEvent(ev);
  }

  /** Re-applies unacknowledged inputs on top of the authoritative state. */
  private reconcile(me: MeState) {
    while (this.pending.length && this.pending[0][0] <= me.ack) this.pending.shift();
    const state = cloneSim(me);
    if (me.alive && this.hud.match?.phase === "playing") {
      for (const cmd of this.pending) stepPlayer(state, cmd, this.simWorld!);
    } else {
      this.pending.length = 0;
    }
    const old = this.predicted;
    const delta = old ? new THREE.Vector3(old.x - state.x, old.y - state.y, old.z - state.z) : null;
    if (delta && me.alive && delta.lengthSq() < 9) {
      this.error.add(delta);
      this.prev.sub(delta);
    } else {
      this.error.set(0, 0, 0);
      this.prev.set(state.x, state.y, state.z);
      this.smoothY = state.y;
    }
    this.predicted = state;
    if (state.locked) this.selected = state.weapon;
  }

  private renderTime() {
    return performance.now() + (this.clock ?? 0) - INTERP_DELAY;
  }

  // ---------------------------------------------------------------- simulation

  private viewMode(): "fps" | "tps" {
    const scoping = this.aiming && this.predicted?.weapon === 3;
    return scoping ? "fps" : this.settings.view;
  }

  /** In third person, aim from the eye towards whatever is under the crosshair. */
  private aimAngles(): [number, number] {
    const s = this.predicted!;
    if (this.viewMode() === "fps") return [this.yaw, this.pitch];
    const cam = this.stage.camera.position;
    const d = lookDir(this.yaw, this.pitch);
    const eye: Vec3 = [s.x, s.y + PHYSICS.eye, s.z];
    const skip = Math.max(0, (eye[0] - cam.x) * d[0] + (eye[1] - cam.y) * d[1] + (eye[2] - cam.z) * d[2]);
    const start: Vec3 = [cam.x + d[0] * skip, cam.y + d[1] * skip, cam.z + d[2] * skip];
    let t = raycastWorld(start, d, 150, this.simWorld!);
    for (const r of this.remotes.values()) {
      if (r.alive) t = raycastPlayer(start, d, r.x, r.y, r.z, t)?.t ?? t;
    }
    const v: Vec3 = [start[0] + d[0] * t - eye[0], start[1] + d[1] * t - eye[1], start[2] + d[2] * t - eye[2]];
    return Math.hypot(...v) < 1.5 ? [this.yaw, this.pitch] : anglesTo(...v);
  }

  private fixedStep() {
    const s = this.predicted!;
    const playing = !!this.me?.alive && this.hud.match?.phase === "playing";
    const [aimYaw, aimPitch] = this.aimAngles();
    const cmd: Command = [
      ++this.seq, playing ? this.readButtons() : 0, round4(this.yaw), round4(aimYaw), round4(aimPitch),
      this.selected, Math.round(this.renderTime()),
    ];
    this.conn.send(cmd);
    this.prev.set(s.x, s.y, s.z);
    if (!playing) return;
    this.pending.push(cmd);
    if (this.pending.length > 120) this.pending.shift();
    const result = stepPlayer(s, cmd, this.simWorld!);
    if (result.fired) {
      this.localShot(cmd);
      void this.conn.flush();
    }
    if (result.jumped) this.sfx.jump();
    if (result.landed) {
      this.sfx.land();
      this.shake = Math.max(this.shake, 0.12);
    }
    if (result.padded) {
      this.sfx.pad();
      this.effects.ring(new THREE.Vector3(s.x, s.y, s.z), "#66f6ff", 2.4);
    }
    if (result.reloaded) this.sfx.reload();
    if (result.swapped) this.sfx.switchWeapon();
    const speed = Math.hypot(s.vx, s.vz);
    if (s.ground && speed > 3) {
      this.stepCounter += speed * STEP;
      if (this.stepCounter > 2.3) {
        this.stepCounter = 0;
        this.sfx.step();
      }
    }
  }

  private muzzlePosition() {
    if (this.viewMode() === "tps" && this.self) return this.self.muzzleWorld();
    const cam = this.stage.camera;
    cam.updateMatrixWorld();
    const offset = this.aiming ? new THREE.Vector3(0, -0.14, -0.9) : new THREE.Vector3(0.24, -0.17, -0.85);
    return offset.applyMatrix4(cam.matrixWorld);
  }

  /** Immediate, predicted feedback for our own shots. */
  private localShot(cmd: Command) {
    const s = this.predicted!;
    const weapon = s.weapon;
    const def = WEAPONS[weapon];
    this.sfx.shot(weapon);
    this.vmRecoil = weapon === 1 ? 0.6 : 1;
    this.self?.fire();
    this.shake = Math.max(this.shake, [0.08, 0.05, 0.28, 0.3, 0.25][weapon]);
    const muzzle = this.muzzlePosition();
    this.effects.muzzleFlash(muzzle, def.color);
    const eye: Vec3 = [s.x, s.y + PHYSICS.eye, s.z];
    if (def.projectile) {
      const d = lookDir(cmd[3], cmd[4]);
      this.effects.spawnRocket(
        `${this.myId}:${cmd[0]}`, new THREE.Vector3(...eye),
        new THREE.Vector3(...d).multiplyScalar(def.projectile.speed),
      );
      return;
    }
    const teams = !!this.hud.settings && MODES[this.hud.settings.mode].teams;
    const myTeam = this.roster.get(this.myId)?.team;
    for (const dir of shotDirections(weapon, cmd[3], cmd[4], cmd[0], (cmd[1] & BTN.aim) !== 0)) {
      let t = raycastWorld(eye, dir, def.range, this.simWorld!);
      let onPlayer = false;
      for (const [id, r] of this.remotes) {
        if (!r.alive || (teams && this.roster.get(id)?.team === myTeam)) continue;
        const hit = raycastPlayer(eye, dir, r.x, r.y, r.z, t);
        if (hit) {
          t = hit.t;
          onPlayer = true;
        }
      }
      const end = new THREE.Vector3(eye[0] + dir[0] * t, eye[1] + dir[1] * t, eye[2] + dir[2] * t);
      this.effects.tracer(muzzle, end, def.color, weapon === 3 ? 0.05 : 0.018, weapon === 3 ? 0.3 : 0.09);
      if (t < def.range) this.effects.impact(end, onPlayer, def.color);
    }
  }

  // ---------------------------------------------------------------- events

  private spatial(x: number, y: number, z: number): [number, number] {
    const cam = this.stage.camera.position;
    const dx = x - cam.x;
    const dz = z - cam.z;
    const dist = Math.hypot(dx, y - cam.y, dz);
    const pan = dist > 0.5 ? (dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / dist : 0;
    return [Math.min(1, 6 / (6 + dist)) * 0.9, pan];
  }

  private banner(title: string, sub: string, color = "#ffd23f") {
    this.hud.banner = { id: this.eventId++, title, sub, color, at: performance.now() };
  }

  private onEvent(ev: GameEvent) {
    const now = performance.now();
    // A hidden tab does not run the render loop, so skip effects that would pile up.
    if (document.hidden && (ev.e === "shot" || ev.e === "proj" || ev.e === "boom" || ev.e === "dmg" || ev.e === "pickup")) {
      return;
    }
    switch (ev.e) {
      case "shot": {
        if (ev.id === this.myId) return;
        const r = this.remotes.get(ev.id);
        const from = r ? r.char.muzzleWorld() : new THREE.Vector3(...ev.o);
        if (r) {
          r.char.fire();
          r.lastShot = now;
        }
        const def = WEAPONS[ev.w];
        this.effects.muzzleFlash(from, def.color);
        for (const [x, y, z, kind] of ev.h) {
          const end = new THREE.Vector3(x, y, z);
          this.effects.tracer(from, end, def.color, ev.w === 3 ? 0.06 : 0.022, ev.w === 3 ? 0.35 : 0.1);
          if (kind !== 2) this.effects.impact(end, kind === 1, def.color);
        }
        this.sfx.shot(ev.w, ...this.spatial(...ev.o));
        break;
      }
      case "proj": {
        // Our own rocket was already spawned by prediction; the key de-duplicates it.
        this.effects.spawnRocket(`${ev.id}:${ev.seq}`, new THREE.Vector3(...ev.o), new THREE.Vector3(...ev.v));
        if (ev.id !== this.myId) {
          this.remotes.get(ev.id)?.char.fire();
          this.sfx.shot(4, ...this.spatial(...ev.o));
        }
        break;
      }
      case "boom": {
        this.effects.removeRocket(`${ev.id}:${ev.seq}`);
        const at = new THREE.Vector3(...ev.p);
        this.effects.explosion(at);
        const [gain, pan] = this.spatial(...ev.p);
        this.sfx.explosion(Math.min(1, gain * 1.6), pan);
        this.shake = Math.max(this.shake, Math.max(0, 1 - at.distanceTo(this.stage.camera.position) / 14) * 0.8);
        break;
      }
      case "dmg": {
        if (ev.a === this.myId && ev.v !== this.myId) {
          this.hud.hitAt = now;
          this.hud.hitHead = ev.hs;
          this.effects.damageNumber(new THREE.Vector3(...ev.p), ev.d, ev.hs);
          this.sfx.hit(ev.hs);
          this.remotes.get(ev.v)?.char.flash();
        }
        if (ev.v === this.myId) {
          this.sfx.hurt();
          this.shake = Math.max(this.shake, Math.min(0.5, ev.d / 70));
          this.self?.flash();
          const src = this.remotes.get(ev.a);
          const s = this.predicted;
          if (src && s) {
            const [toward] = anglesTo(src.x - s.x, 0, src.z - s.z);
            this.hud.hurt.push({ id: this.eventId++, angle: angleDiff(this.yaw, toward), at: now });
          }
        }
        break;
      }
      case "kill":
        this.onKill(ev);
        break;
      case "spawn": {
        const at = new THREE.Vector3(...ev.p);
        if (ev.id === this.myId) {
          this.yaw = ev.yaw;
          this.pitch = 0;
          this.hud.deathBy = null;
          this.smoothY = ev.p[1];
          this.sfx.respawn();
        }
        if (!document.hidden) this.effects.ring(at, "#8fe9ff", 1.6, 0.6);
        break;
      }
      case "pickup": {
        const p = this.map?.pickups[ev.i];
        if (p) {
          this.effects.burst(new THREE.Vector3(p.x, p.y + 0.9, p.z), {
            color: ev.type === "health" ? ["#ff5c74", "#ffffff"] : ["#ffd23f", "#ffffff"],
            count: 26, speed: 3.5, life: 0.6, size: 0.18, up: 2,
          });
        }
        if (ev.id === this.myId) {
          this.sfx.pickup(ev.type === "boost");
          if (ev.type === "boost") this.banner("POWER UP!", "Extra damage and speed for 10 seconds", "#ffb627");
        }
        break;
      }
      case "chat":
        this.hud.chat = [...this.hud.chat, { id: this.eventId++, name: ev.name, text: ev.text, at: now }].slice(-6);
        break;
      case "feed":
        this.hud.notices = [...this.hud.notices, { id: this.eventId++, text: ev.text, at: now }].slice(-4);
        break;
      case "tier":
        if (ev.id === this.myId) {
          this.banner("WEAPON UP!", WEAPONS[GUNGAME_ORDER[ev.tier]].name, "#5ee27a");
          this.sfx.multi(2);
        }
        break;
      case "end":
        this.hud.results = ev.results;
        this.sfx.multi(4);
        this.sfx.say(ev.results.winnerTeam < 0 && ev.results.winnerId === 0 ? "Draw game" : `${ev.results.winner} wins`);
        break;
      case "start":
        this.hud.results = null;
        this.hud.feed = [];
        this.banner("FIGHT!", "A new match has started");
        this.sfx.say("Fight");
        break;
    }
  }

  private onKill(ev: Extract<GameEvent, { e: "kill" }>) {
    const killer = this.roster.get(ev.k);
    const victim = this.roster.get(ev.v);
    const teams = !!this.hud.settings && MODES[this.hud.settings.mode].teams;
    const color = (p?: PlayerInfo) =>
      teams && p ? TEAM_COLORS[p.team] : p?.id === this.myId ? "#ffd23f" : "#ffffff";
    const suicide = ev.k === ev.v;
    this.hud.feed = [
      ...this.hud.feed,
      {
        id: this.eventId++, killer: suicide ? "" : (killer?.name ?? "?"), victim: victim?.name ?? "?",
        killerColor: color(killer), victimColor: color(victim), weapon: ev.w, headshot: ev.hs,
        mine: ev.k === this.myId || ev.v === this.myId, at: performance.now(),
      },
    ].slice(-5);

    const r = this.remotes.get(ev.v);
    if (r) this.effects.confetti(new THREE.Vector3(r.x, r.y + 1.1, r.z));

    if (ev.v === this.myId) {
      this.hud.deathBy = { name: suicide ? "yourself" : (killer?.name ?? "?"), weapon: ev.w };
      this.deathSpot.copy(this.renderPos);
      this.deathAngle = this.yaw + Math.PI / 2;
      this.effects.confetti(this.renderPos.clone().setY(this.renderPos.y + 1.1));
      this.sfx.death();
    }
    if (ev.k !== this.myId || suicide) return;

    this.sfx.kill();
    let title = "";
    let announce = true;
    if (ev.multi >= 2) title = BANNER_MULTI[Math.min(ev.multi, 5)];
    else if (ev.first) title = "FIRST BLOOD!";
    else if (ev.streak === 3) title = "KILLING SPREE!";
    else if (ev.streak === 5) title = "RAMPAGE!";
    else if (ev.streak === 7) title = "UNSTOPPABLE!";
    else if (ev.streak >= 10 && ev.streak % 5 === 0) title = "GODLIKE!";
    else if (ev.revenge) title = "REVENGE!";
    else {
      title = ev.hs ? "HEADSHOT!" : "ELIMINATED";
      announce = ev.hs;
    }
    if (ev.multi >= 2) this.sfx.multi(ev.multi);
    if (announce) this.sfx.say(title.replace("!", "").toLowerCase());
    const streak = ev.streak > 1 ? ` · streak ${ev.streak}` : "";
    this.banner(title, `You knocked out ${victim?.name ?? "an opponent"}${streak}`, ev.multi >= 2 ? "#ff7a3d" : "#ffd23f");
  }

  // ---------------------------------------------------------------- actors

  private clearActors() {
    for (const r of this.remotes.values()) {
      r.tag.dispose();
      r.char.dispose();
    }
    this.remotes.clear();
    this.self?.dispose();
    this.self = null;
    this.selfKey = "";
  }

  private characterFor(info: PlayerInfo) {
    const teams = !!this.hud.settings && MODES[this.hud.settings.mode].teams;
    const key = `${teams ? info.team : "-"}|${Object.values(info.app).join()}`;
    return { key, make: () => new Character(info.app, { team: teams ? info.team : null, outline: this.preset.outlines }) };
  }

  private updateRemotes(dt: number) {
    const snaps = this.snapshots;
    if (!snaps.length) return;
    const t = this.renderTime();
    let i = snaps.length - 1;
    while (i > 0 && snaps[i - 1].t > t) i--;
    const b = snaps[i];
    const a = snaps[i - 1] ?? b;
    const k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
    const teams = !!this.hud.settings && MODES[this.hud.settings.mode].teams;
    const myTeam = this.roster.get(this.myId)?.team;
    const seen = new Set<number>();

    for (const [id, to] of b.rows) {
      const info = this.roster.get(id);
      if (id === this.myId || !info) continue;
      seen.add(id);
      const { key, make } = this.characterFor(info);
      let r = this.remotes.get(id);
      if (r && r.key !== key) {
        r.tag.dispose();
        r.char.dispose();
        r = undefined;
      }
      if (!r) {
        r = { char: make(), tag: new NameTag(), key, x: to[1], y: to[2], z: to[3], speed: 0, alive: true, lastShot: 0, stepPhase: 0 };
        r.char.group.add(r.tag.sprite);
        this.stage.scene.add(r.char.group);
        this.remotes.set(id, r);
      }
      const from = a.rows.get(id) ?? to;
      const teleported = Math.hypot(to[1] - from[1], to[3] - from[3]) > 4;
      const m = teleported ? 1 : k;
      const x = from[1] + (to[1] - from[1]) * m;
      const y = from[2] + (to[2] - from[2]) * m;
      const z = from[3] + (to[3] - from[3]) * m;
      const moved = teleported ? 0 : Math.hypot(x - r.x, z - r.z) / Math.max(dt, 0.001);
      r.speed += (Math.min(moved, 14) - r.speed) * Math.min(1, dt * 12);
      r.x = x;
      r.y = y;
      r.z = z;
      const flags = to[8];
      r.alive = (flags & FLAG.alive) !== 0;
      r.char.group.position.set(x, y, z);
      r.char.group.rotation.y = from[4] + angleDiff(to[4], from[4]) * m;
      const ground = (flags & FLAG.ground) !== 0;
      r.char.update(dt, {
        speed: r.speed, ground, pitch: from[5] + (to[5] - from[5]) * m, alive: r.alive,
        protected: (flags & FLAG.protected) !== 0, boosted: (flags & FLAG.boosted) !== 0, weapon: to[7],
      });
      const ally = teams && info.team === myTeam;
      const distance = this.stage.camera.position.distanceTo(r.char.group.position);
      r.tag.sprite.visible = r.alive && (ally || distance < 32);
      r.tag.set(info.name, teams ? TEAM_COLORS[info.team] : "#ffffff", ally ? to[6] : null);
      if (r.alive && ground && r.speed > 4 && distance < 16) {
        r.stepPhase += r.speed * dt;
        if (r.stepPhase > 2.3) {
          r.stepPhase = 0;
          this.sfx.step(Math.max(0, 1 - distance / 16));
        }
      }
    }
    for (const [id, r] of this.remotes) {
      if (seen.has(id)) continue;
      r.tag.dispose();
      r.char.dispose();
      this.remotes.delete(id);
    }
  }

  private updateSelf(dt: number) {
    const info = this.roster.get(this.myId);
    const s = this.predicted;
    if (!info || !s) return;
    const { key, make } = this.characterFor(info);
    if (!this.self || this.selfKey !== key) {
      this.self?.dispose();
      this.self = make();
      this.selfKey = key;
      this.stage.scene.add(this.self.group);
    }
    const alive = !!this.me?.alive;
    if (alive) {
      this.self.group.position.set(this.renderPos.x, this.smoothY, this.renderPos.z);
      this.self.group.rotation.y = this.yaw;
    }
    this.self.update(dt, {
      speed: Math.hypot(s.vx, s.vz), ground: s.ground, pitch: this.pitch, alive,
      protected: !!this.me?.prot && this.viewMode() === "tps", boosted: s.boost > 0, weapon: s.weapon,
    });
    this.self.group.visible = this.viewMode() === "tps" || !alive;
  }

  private updateCamera(dt: number) {
    const camera = this.stage.camera;
    const s = this.predicted;
    let fov = verticalFov(this.settings.fov);
    if (!s || !this.simWorld) {
      camera.position.set(Math.cos(this.time * 0.12) * 34, 17, Math.sin(this.time * 0.12) * 34);
      camera.lookAt(0, 1, 0);
    } else {
      const alpha = Math.min(1, this.accumulator / STEP);
      this.renderPos.set(s.x, s.y, s.z).sub(this.prev).multiplyScalar(alpha).add(this.prev).add(this.error);
      this.error.multiplyScalar(Math.exp(-dt * 10));
      // Smooth out stair steps.
      const dy = this.renderPos.y - this.smoothY;
      this.smoothY = s.ground && Math.abs(dy) < 0.8 ? this.smoothY + dy * Math.min(1, dt * 18) : this.renderPos.y;

      if (this.me?.alive) {
        const speed = Math.hypot(s.vx, s.vz);
        if (s.ground && speed > 1) this.bob += speed * dt * 1.7;
        const view = this.viewMode();
        if (view === "fps") {
          const bob = s.ground ? Math.sin(this.bob * 2) * 0.022 * Math.min(1, speed / 7) : 0;
          camera.position.set(this.renderPos.x, this.smoothY + PHYSICS.eye + bob, this.renderPos.z);
        } else {
          const pivot: Vec3 = [this.renderPos.x, this.smoothY + 1.7, this.renderPos.z];
          const f = lookDir(this.yaw, this.pitch);
          const back = this.aiming ? 2.1 : 3.6;
          const side = this.aiming ? 0.65 : 0.8;
          const offset = new THREE.Vector3(
            Math.cos(this.yaw) * side - f[0] * back, 0.25 - f[1] * back, -Math.sin(this.yaw) * side - f[2] * back,
          );
          const length = offset.length();
          offset.divideScalar(length);
          const hit = raycastWorld(pivot, [offset.x, offset.y, offset.z], length + 0.3, this.simWorld);
          camera.position.set(...pivot).addScaledVector(offset, Math.max(0.3, Math.min(length, hit - 0.3)));
        }
        const jolt = () => (Math.random() - 0.5) * this.shake * 0.05;
        camera.rotation.set(this.pitch + jolt(), this.yaw + jolt(), jolt(), "YXZ");
        const def = WEAPONS[s.weapon];
        if (this.aiming) fov = verticalFov(Math.min(this.settings.fov, def.zoomFov));
        else if (this.readButtons() & BTN.sprint && speed > 7.5) fov += 6;
      } else {
        this.deathAngle += dt * 0.35;
        const target = this.deathSpot;
        const pivot: Vec3 = [target.x, target.y + 1.2, target.z];
        const dir = new THREE.Vector3(Math.cos(this.deathAngle) * 4, 2.6, Math.sin(this.deathAngle) * 4);
        const length = dir.length();
        dir.divideScalar(length);
        const hit = raycastWorld(pivot, [dir.x, dir.y, dir.z], length, this.simWorld);
        camera.position.set(...pivot).addScaledVector(dir, Math.max(0.6, hit - 0.3));
        camera.lookAt(target.x, target.y + 0.6, target.z);
      }
    }
    this.shake *= Math.exp(-dt * 9);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 14);
      camera.updateProjectionMatrix();
    }
  }

  private viewmodel(id: number): WeaponModel {
    let model = this.vmModels.get(id);
    if (model) return model;
    const cache = new Map<string, THREE.Material>();
    const mat = (color: string, emissive = 0) => {
      let m = cache.get(color + emissive);
      if (!m) {
        m = new THREE.MeshToonMaterial({
          color, gradientMap: toonRamp(), emissive: emissive ? color : "#000000", emissiveIntensity: emissive,
        });
        cache.set(color + emissive, m);
        this.vmMaterials.push(m);
      }
      return m;
    };
    const app = this.roster.get(this.myId)?.app;
    model = buildWeapon(id, mat, app?.gunSkin);
    model.group.scale.setScalar(id === 4 ? 0.66 : 0.82);
    // The launcher's rear flare would fill the screen in first person.
    model.group.getObjectByName("rear")?.removeFromParent();
    // Cartoon gloves and sleeves.
    const hand = (x: number, y: number, z: number, ax: number, ay: number, az: number) => {
      const glove = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.095, 0.11, 3, 0.04), mat(app?.skin ?? "#ffd9b8"));
      glove.position.set(x, y, z);
      const from = new THREE.Vector3(x, y, z);
      const to = new THREE.Vector3(ax, ay, az);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, from.distanceTo(to), 4, 10), mat(app?.suit ?? "#3aa7ff"));
      sleeve.position.copy(from).lerp(to, 0.56);
      sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
      model!.group.add(glove, sleeve);
    };
    hand(0.015, -0.085, 0.07, 0.13, -0.21, 0.23);
    hand(-0.05, -0.06, id === 0 ? -0.01 : -0.27, -0.28, -0.26, 0.1);
    this.vmModels.set(id, model);
    return model;
  }

  private updateViewmodel(dt: number) {
    const s = this.predicted;
    const scoped = !!s && this.aiming && s.weapon === 3 && !!this.me?.alive && s.reload === 0;
    this.hud.scoped = scoped;
    this.vmHolder.visible = !!s && !!this.me?.alive && this.viewMode() === "fps" && !scoped;
    if (!s) return;
    if (this.vmWeapon !== s.weapon && this.roster.has(this.myId)) {
      const old = this.vmModels.get(this.vmWeapon);
      if (old) this.vmHolder.remove(old.group);
      this.vmWeapon = s.weapon;
      this.vmHolder.add(this.viewmodel(s.weapon).group);
    }
    const def = WEAPONS[s.weapon];
    this.vmRecoil *= Math.exp(-dt * 13);
    this.vmAim += ((this.aiming ? 1 : 0) - this.vmAim) * Math.min(1, dt * 14);
    this.sway.multiplyScalar(Math.exp(-dt * 11));
    const speed = Math.min(1, Math.hypot(s.vx, s.vz) / 8) * (s.ground ? 1 : 0.15) * (1 - this.vmAim * 0.85);
    const bobX = Math.cos(this.bob) * 0.016 * speed;
    const bobY = Math.abs(Math.sin(this.bob)) * 0.018 * speed + Math.sin(this.time * 1.8) * 0.002;
    const dip = s.reload > 0 ? Math.sin(Math.min(1, 1 - s.reload / def.reload) * Math.PI) : 0;
    const swap = s.swap / 0.32;
    const swayX = Math.max(-0.05, Math.min(0.05, this.sway.x * 0.0004));
    const swayY = Math.max(-0.05, Math.min(0.05, this.sway.y * 0.0004));
    const lerp = THREE.MathUtils.lerp;
    this.vmHolder.position.set(
      lerp(0.27, 0, this.vmAim) + bobX - swayX,
      lerp(-0.24, -0.18, this.vmAim) - bobY - dip * 0.1 - swap * 0.22 + swayY,
      lerp(-0.66, -0.56, this.vmAim) + this.vmRecoil * 0.08,
    );
    this.vmHolder.rotation.set(this.vmRecoil * 0.14 - dip * 0.65 - swap * 0.8, swayX * 1.4 + lerp(0.03, 0, this.vmAim), dip * 0.55);
    const model = this.vmModels.get(this.vmWeapon);
    this.vmFlash.visible = this.vmRecoil > (s.weapon === 1 ? 0.3 : 0.6);
    if (model) this.vmFlash.position.copy(model.muzzle).multiply(model.group.scale);
    this.vmFlash.rotation.set(this.time * 31, this.time * 47, 0);
  }

  // ---------------------------------------------------------------- HUD

  private paintMinimap(map: MapDef) {
    const canvas = document.createElement("canvas");
    const size = map.half * 2 * 8;
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    g.fillStyle = { grass: "#4d8a3d", sand: "#c2965c", snow: "#b9cbe6" }[map.theme.ground];
    g.fillRect(0, 0, size, size);
    const at = (v: number) => (v + map.half) * 8;
    g.fillStyle = "rgba(255,255,255,0.18)";
    for (const [x, z, w, d] of map.paths) g.fillRect(at(x - w / 2), at(z - d / 2), w * 8, d * 8);
    for (const b of [...map.blocks].sort((p, q) => p.y + p.h - q.y - q.h)) {
      if (b.hidden || b.y > 3.6) continue;
      const top = Math.min(1, (b.y + b.h) / 4);
      g.fillStyle = `rgb(${55 + top * 150},${48 + top * 130},${60 + top * 110})`;
      g.fillRect(at(b.x - b.w / 2), at(b.z - b.d / 2), b.w * 8, b.d * 8);
    }
    return canvas;
  }

  private drawMinimap() {
    const canvas = this.minimap;
    const s = this.predicted;
    const map = this.map;
    if (!canvas || !s || !map || !this.minimapBase) return;
    const g = canvas.getContext("2d")!;
    const size = canvas.width;
    const scale = size / 2 / 24;
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = "#1b2147";
    g.fillRect(0, 0, size, size);
    g.translate(size / 2, size / 2);
    g.rotate(this.yaw);
    g.translate(-this.renderPos.x * scale, -this.renderPos.z * scale);
    g.drawImage(this.minimapBase, -map.half * scale, -map.half * scale, map.half * 2 * scale, map.half * 2 * scale);
    const dot = (x: number, z: number, color: string, r: number) => {
      g.fillStyle = color;
      g.strokeStyle = "#14112b";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x * scale, z * scale, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    };
    if (this.hud.settings?.mode === "koth") {
      g.strokeStyle = "#ffffff";
      g.lineWidth = 3;
      g.beginPath();
      g.arc(map.hill.x * scale, map.hill.z * scale, map.hill.r * scale, 0, Math.PI * 2);
      g.stroke();
    }
    const teams = !!this.hud.settings && MODES[this.hud.settings.mode].teams;
    const myTeam = this.roster.get(this.myId)?.team;
    const now = performance.now();
    for (const [id, r] of this.remotes) {
      if (!r.alive) continue;
      const team = this.roster.get(id)?.team ?? 0;
      // Enemies only show up on radar while shooting.
      if (teams && team === myTeam) dot(r.x, r.z, TEAM_COLORS[team], 5);
      else if (now - r.lastShot < 1600) dot(r.x, r.z, "#ff4d5e", 5.5);
    }
    g.restore();
    g.fillStyle = "#ffd23f";
    g.strokeStyle = "#14112b";
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(size / 2, size / 2 - 10);
    g.lineTo(size / 2 + 7, size / 2 + 8);
    g.lineTo(size / 2, size / 2 + 4);
    g.lineTo(size / 2 - 7, size / 2 + 8);
    g.closePath();
    g.fill();
    g.stroke();
  }

  private pushHud() {
    const now = performance.now();
    const h = this.hud;
    const s = this.predicted;
    const me = this.me;
    h.feed = h.feed.filter((f) => now - f.at < 6000);
    h.notices = h.notices.filter((f) => now - f.at < 4000);
    h.hurt = h.hurt.filter((f) => now - f.at < 1100);
    if (h.banner && now - h.banner.at > 2400) h.banner = null;
    if (s && me) {
      const def = WEAPONS[s.weapon];
      Object.assign(h, {
        hp: me.hp, alive: me.alive, respawn: me.respawn, protected: me.prot, boost: s.boost, weapon: s.weapon,
        ammo: s.ammo[s.weapon], reload: s.reload > 0 ? 1 - s.reload / def.reload : 0, weaponLocked: s.locked,
        spread: (this.aiming ? def.aimSpread : def.spread) * 420 + Math.hypot(s.vx, s.vz) * 0.6 + this.vmRecoil * 8,
      });
    }
    h.ping = Math.round(this.conn?.ping ?? 0);
    h.now = now;
    this.onHud({ ...h });
  }

  // ---------------------------------------------------------------- loop

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    this.time += dt;

    if (!this.hud.paused && !this.hud.chatOpen) {
      // Arrow keys also look around.
      const turn = (this.keys.has("ArrowLeft") ? 1 : 0) - (this.keys.has("ArrowRight") ? 1 : 0) + this.edge;
      const look = (this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("ArrowDown") ? 1 : 0);
      this.yaw += turn * dt * 2.6;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + look * dt * 1.8));
    }
    if (this.predicted) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= STEP && steps++ < 8) {
        this.fixedStep();
        this.accumulator -= STEP;
      }
      if (this.accumulator >= STEP) this.accumulator = 0;
    }
    this.updateRemotes(dt);
    this.updateCamera(dt);
    this.updateSelf(dt);
    this.updateViewmodel(dt);
    this.effects.setViewport(this.stage.height * this.stage.renderer.getPixelRatio(), this.stage.camera.fov);
    this.effects.update(dt, (from, velocity, step) => {
      const speed = velocity.length();
      const dir: Vec3 = [velocity.x / speed, velocity.y / speed, velocity.z / speed];
      return !!this.simWorld && raycastWorld([from.x, from.y, from.z], dir, speed * step, this.simWorld) < speed * step;
    });
    this.world?.update(dt, this.time);
    this.stage.render();

    this.frames++;
    if ((this.fpsTimer += dt) >= 0.5) {
      this.hud.fps = Math.round(this.frames / this.fpsTimer);
      this.frames = 0;
      this.fpsTimer = 0;
    }
    if ((this.mapTimer += dt) >= 1 / 30) {
      this.mapTimer = 0;
      this.drawMinimap();
    }
    if ((this.hudTimer += dt) >= 0.05) {
      this.hudTimer = 0;
      this.pushHud();
    }
  };
}
