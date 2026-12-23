export type Vec3 = [number, number, number];

export type ModeId = "ffa" | "tdm" | "koth" | "gungame";
export type MapId = "meadows" | "outpost" | "frost";
export type Difficulty = "easy" | "normal" | "hard";
export type PickupType = "health" | "boost";

export type HatId =
  | "none"
  | "cap"
  | "helmet"
  | "crown"
  | "beanie"
  | "horns"
  | "headphones"
  | "cowboy"
  | "propeller"
  | "halo";
export type FaceId = "happy" | "cool" | "angry" | "goggles" | "visor" | "cyclops";
export type BackId = "none" | "pack" | "jetpack" | "wings" | "cape";

export type GunSkinId = "classic" | "gold" | "shadow" | "neon" | "lava" | "ice" | "candy";

export interface Appearance {
  suit: string;
  accent: string;
  skin: string;
  hat: HatId;
  face: FaceId;
  back: BackId;
  gunSkin: GunSkinId;
}

export interface RoomSettings {
  name: string;
  mode: ModeId;
  map: MapId;
  maxPlayers: number;
  isPrivate: boolean;
  /** Bots fill the room up to this many total players. */
  botFill: number;
  difficulty: Difficulty;
}

export interface RoomSummary {
  code: string;
  name: string;
  mode: ModeId;
  map: MapId;
  humans: number;
  bots: number;
  maxPlayers: number;
}

export interface SimState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ground: boolean;
  weapon: number;
  ammo: number[];
  cooldown: number;
  reload: number;
  swap: number;
  boost: number;
  /** Weapon switching disabled (Gun Game). */
  locked: boolean;
}

export type Command = [
  seq: number,
  buttons: number,
  yaw: number,
  aimYaw: number,
  aimPitch: number,
  weapon: number,
  renderTime: number,
];

export type PlayerRow = [
  id: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  hp: number,
  weapon: number,
  flags: number,
];

export interface PlayerInfo {
  id: number;
  name: string;
  team: number;
  bot: boolean;
  app: Appearance;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  ping: number;
  tier: number;
}

export interface MatchResults {
  winner: string;
  winnerTeam: number;
  winnerId: number;
  rows: Array<{ id: number; name: string; team: number; kills: number; deaths: number; score: number }>;
}

export type GameEvent =
  | { e: "shot"; id: number; w: number; o: Vec3; h: Array<[number, number, number, number]> }
  | { e: "proj"; pid: number; id: number; seq: number; o: Vec3; v: Vec3 }
  | { e: "boom"; pid: number; id: number; seq: number; p: Vec3 }
  | { e: "dmg"; a: number; v: number; d: number; hs: boolean; p: Vec3 }
  | {
      e: "kill";
      k: number;
      v: number;
      w: number;
      hs: boolean;
      multi: number;
      streak: number;
      first: boolean;
      revenge: boolean;
    }
  | { e: "spawn"; id: number; p: Vec3; yaw: number }
  | { e: "pickup"; i: number; id: number; type: PickupType }
  | { e: "chat"; id: number; name: string; text: string }
  | { e: "feed"; text: string }
  | { e: "tier"; id: number; tier: number }
  | { e: "end"; results: MatchResults }
  | { e: "start" };

export interface MatchState {
  phase: "playing" | "ended";
  left: number;
  scores: [number, number];
  limit: number;
  /** -1 empty, -2 contested, 0/1 owning team */
  hill: number;
}

export interface MeState extends SimState {
  ack: number;
  hp: number;
  alive: boolean;
  respawn: number;
  prot: boolean;
}

export interface WelcomeMsg {
  k: "w";
  id: number;
  code: string;
  settings: RoomSettings;
  t: number;
}
export interface RosterMsg {
  k: "r";
  players: PlayerInfo[];
}
export interface SnapshotMsg {
  k: "s";
  t: number;
  p: PlayerRow[];
  me: MeState;
  ev: GameEvent[];
  pk: number;
  m: MatchState;
}
export type ServerMsg = WelcomeMsg | RosterMsg | SnapshotMsg;
