import type { Appearance, BackId, Difficulty, FaceId, GunSkinId, HatId, MapId, ModeId } from "./types";

export const GAME_NAME = "Crate Clash";

/** Fixed simulation step for player input (client prediction and server). */
export const STEP = 1 / 60;
export const TICK_RATE = 30;
/** How far in the past remote players are rendered (ms). */
export const INTERP_DELAY = 100;

export const PHYSICS = {
  gravity: 24,
  walk: 6.4,
  sprint: 9.4,
  jump: 8.8,
  radius: 0.4,
  height: 1.8,
  eye: 1.55,
  step: 0.55,
};

export const MAX_HP = 100;
export const RESPAWN_MS = 3000;
export const PROTECT_MS = 1800;
export const MULTIKILL_MS = 4000;
export const RESULTS_MS = 12000;

export const BTN = {
  fwd: 1,
  back: 2,
  left: 4,
  right: 8,
  jump: 16,
  sprint: 32,
  fire: 64,
  reload: 128,
  aim: 256,
} as const;

export const FLAG = { alive: 1, ground: 2, sprint: 4, protected: 8, boosted: 16 } as const;

export interface WeaponDef {
  name: string;
  short: string;
  damage: number;
  pellets: number;
  spread: number;
  aimSpread: number;
  interval: number;
  mag: number;
  reload: number;
  range: number;
  headshot: number;
  falloffStart: number;
  falloffMin: number;
  zoomFov: number;
  color: string;
  projectile?: { speed: number; splash: number };
}

export const WEAPONS: WeaponDef[] = [
  {
    name: "Popper Pistol", short: "PISTOL", damage: 22, pellets: 1, spread: 0.012, aimSpread: 0.005,
    interval: 0.26, mag: 14, reload: 1.1, range: 90, headshot: 1.7, falloffStart: 40, falloffMin: 0.7,
    zoomFov: 60, color: "#ffc933",
  },
  {
    name: "Zap Rifle", short: "RIFLE", damage: 12, pellets: 1, spread: 0.022, aimSpread: 0.009,
    interval: 0.1, mag: 30, reload: 1.5, range: 100, headshot: 1.5, falloffStart: 35, falloffMin: 0.7,
    zoomFov: 52, color: "#35b6ff",
  },
  {
    name: "Boom Scatter", short: "SCATTER", damage: 11, pellets: 9, spread: 0.085, aimSpread: 0.062,
    interval: 0.8, mag: 6, reload: 1.9, range: 45, headshot: 1.3, falloffStart: 8, falloffMin: 0.3,
    zoomFov: 65, color: "#ff8a3d",
  },
  {
    name: "Longshot", short: "SNIPER", damage: 80, pellets: 1, spread: 0.045, aimSpread: 0,
    interval: 1.2, mag: 5, reload: 2.2, range: 200, headshot: 1.8, falloffStart: 200, falloffMin: 1,
    zoomFov: 26, color: "#5ee27a",
  },
  {
    name: "Rocket Pop", short: "ROCKET", damage: 95, pellets: 1, spread: 0, aimSpread: 0,
    interval: 0.95, mag: 4, reload: 2.3, range: 120, headshot: 1, falloffStart: 120, falloffMin: 1,
    zoomFov: 60, color: "#ff4f6d", projectile: { speed: 30, splash: 4.2 },
  },
];

export const GUNGAME_ORDER = [1, 2, 0, 4, 3];
export const GUNGAME_KILLS_PER_TIER = 2;

export const MODES: Record<
  ModeId,
  { name: string; short: string; desc: string; teams: boolean; limit: number; time: number; icon: string }
> = {
  ffa: {
    name: "Free For All", short: "FFA", icon: "💥", teams: false, limit: 25, time: 480,
    desc: "Everyone for themselves. First to 25 kills wins.",
  },
  tdm: {
    name: "Team Deathmatch", short: "TDM", icon: "🛡️", teams: true, limit: 40, time: 600,
    desc: "Red vs Blue. First team to 40 kills wins.",
  },
  koth: {
    name: "King of the Hill", short: "KOTH", icon: "👑", teams: true, limit: 100, time: 600,
    desc: "Hold the glowing zone to earn points for your team.",
  },
  gungame: {
    name: "Gun Game", short: "GUN", icon: "🔫", teams: false,
    limit: GUNGAME_ORDER.length * GUNGAME_KILLS_PER_TIER, time: 600,
    desc: "Every 2 kills upgrades your weapon. Clear all 5 to win.",
  },
};

export const MODE_IDS = Object.keys(MODES) as ModeId[];
export const MAP_IDS: MapId[] = ["meadows", "outpost", "frost"];
export const DIFFICULTIES: Difficulty[] = ["easy", "normal", "hard"];

export const TEAM_COLORS = ["#ff5252", "#3d8bff"];
export const TEAM_NAMES = ["Red", "Blue"];

export const SUIT_COLORS = [
  "#ff5a5f", "#ff9f1c", "#ffd23f", "#3ddc84", "#2ec4b6", "#3aa7ff",
  "#7b61ff", "#ff70c0", "#f4f4f8", "#3b3f58",
];
export const SKIN_COLORS = ["#ffd9b8", "#f1c27d", "#d29560", "#a5673f", "#6f4228", "#9ee37d", "#9fd4ff"];
export const HATS: HatId[] = [
  "none", "cap", "helmet", "crown", "beanie", "horns", "headphones", "cowboy", "propeller", "halo",
];
export const FACES: FaceId[] = ["happy", "cool", "angry", "goggles", "visor", "cyclops"];
export const BACKS: BackId[] = ["none", "pack", "jetpack", "wings", "cape"];

/** Blaster paint jobs. `null` colors keep each weapon's original look. */
export const GUN_SKINS: Record<
  GunSkinId,
  { name: string; colors: null | { body: string; trim: string; metal: string; grip: string; glow: string } }
> = {
  classic: { name: "Classic", colors: null },
  gold: { name: "Gold", colors: { body: "#ffc21a", trim: "#fff0a8", metal: "#9a6a12", grip: "#5a3b0c", glow: "#fff6c2" } },
  shadow: { name: "Shadow", colors: { body: "#2b2d3f", trim: "#e5383b", metal: "#14151f", grip: "#0c0c12", glow: "#ff4d50" } },
  neon: { name: "Neon", colors: { body: "#2a1b5e", trim: "#ff2fd0", metal: "#171038", grip: "#3b2a7a", glow: "#2fffe0" } },
  lava: { name: "Lava", colors: { body: "#c92a12", trim: "#ff9f1c", metal: "#2e1712", grip: "#4a2018", glow: "#ffd23f" } },
  ice: { name: "Ice", colors: { body: "#a8e6ff", trim: "#ffffff", metal: "#3f78a8", grip: "#2c5578", glow: "#d9fbff" } },
  candy: { name: "Candy", colors: { body: "#ff8fc7", trim: "#7ff0c8", metal: "#8a4f9e", grip: "#fff1f7", glow: "#fff27a" } },
};
export const GUN_SKIN_IDS = Object.keys(GUN_SKINS) as GunSkinId[];

export const DEFAULT_APPEARANCE: Appearance = {
  suit: "#3aa7ff",
  accent: "#ffd23f",
  skin: "#ffd9b8",
  hat: "cap",
  face: "happy",
  back: "pack",
  gunSkin: "classic",
};

export function sanitizeAppearance(input: unknown): Appearance {
  const a = (input ?? {}) as Partial<Appearance>;
  const pick = <T extends string>(value: unknown, list: readonly T[], fallback: T): T =>
    list.includes(value as T) ? (value as T) : fallback;
  return {
    suit: pick(a.suit, SUIT_COLORS, DEFAULT_APPEARANCE.suit),
    accent: pick(a.accent, SUIT_COLORS, DEFAULT_APPEARANCE.accent),
    skin: pick(a.skin, SKIN_COLORS, DEFAULT_APPEARANCE.skin),
    hat: pick(a.hat, HATS, DEFAULT_APPEARANCE.hat),
    face: pick(a.face, FACES, DEFAULT_APPEARANCE.face),
    back: pick(a.back, BACKS, DEFAULT_APPEARANCE.back),
    gunSkin: pick(a.gunSkin, GUN_SKIN_IDS, DEFAULT_APPEARANCE.gunSkin),
  };
}

export function randomAppearance(rand: () => number = Math.random): Appearance {
  const any = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  return {
    suit: any(SUIT_COLORS),
    accent: any(SUIT_COLORS),
    skin: any(SKIN_COLORS),
    hat: any(HATS),
    face: any(FACES),
    back: any(BACKS),
    gunSkin: any(GUN_SKIN_IDS),
  };
}
