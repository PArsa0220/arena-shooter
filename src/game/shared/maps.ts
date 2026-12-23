import type { MapId, PickupType } from "./types";

export type Material =
  | "crate" | "wood" | "log" | "plaster" | "brick" | "stone" | "sandstone"
  | "metal" | "snow" | "ice" | "hedge" | "hay" | "fence";

/** Axis aligned box. x/z are the centre, y is the bottom. */
export interface Block {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  m: Material;
  c?: string;
  /** Collision only, never drawn. */
  hidden?: boolean;
}

export type PropKind =
  | "tree" | "pine" | "palm" | "cactus" | "rock" | "barrel" | "bush" | "flowers"
  | "lamp" | "gable" | "pyramid" | "crystal" | "flag";

export interface Prop {
  k: PropKind;
  x: number;
  y: number;
  z: number;
  s?: number;
  w?: number;
  h?: number;
  d?: number;
  c?: string;
}

export interface Spawn { x: number; y: number; z: number; yaw: number; team: 0 | 1 }
export interface Pickup { x: number; y: number; z: number; type: PickupType }
export interface JumpPad { x: number; y: number; z: number; power: number }

export interface MapTheme {
  ground: "grass" | "sand" | "snow";
  skyTop: string;
  skyHorizon: string;
  sunColor: string;
  sunDir: [number, number, number];
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fog: string;
  fogNear: number;
  fogFar: number;
  grassDensity: number;
  grassColors: [string, string];
  snowfall: boolean;
  path: string;
  hills: string;
}

export interface MapDef {
  id: MapId;
  name: string;
  tagline: string;
  half: number;
  theme: MapTheme;
  blocks: Block[];
  props: Prop[];
  spawns: Spawn[];
  pickups: Pickup[];
  pads: JumpPad[];
  hill: { x: number; y: number; z: number; r: number };
  /** Decorative paths: [x, z, width, depth] */
  paths: Array<[number, number, number, number]>;
}

type Side = "n" | "s" | "e" | "w";

interface HouseOptions {
  m: Material;
  c?: string;
  roof: "gable" | "flat";
  roofColor: string;
  doors: Side[];
  windows: Side[];
  stairs?: "n" | "s";
}

const WALL_H = 3.2;
const WALL_T = 0.4;

class Builder {
  blocks: Block[] = [];
  props: Prop[] = [];

  box(x: number, y: number, z: number, w: number, h: number, d: number, m: Material, c?: string) {
    this.blocks.push({ x, y, z, w, h, d, m, c });
  }

  collider(x: number, y: number, z: number, w: number, h: number, d: number) {
    this.blocks.push({ x, y, z, w, h, d, m: "wood", hidden: true });
  }

  crate(x: number, z: number, y = 0, s = 1.2) {
    this.box(x, y, z, s, s, s, "crate");
  }

  /** A small pile of wooden crates. */
  cluster(x: number, z: number, flip = 1) {
    this.crate(x, z);
    this.crate(x + 1.22 * flip, z);
    this.crate(x + 0.55 * flip, z, 1.2);
    this.crate(x, z + 1.22);
  }

  stairs(
    x: number, z: number, dx: number, dz: number, width: number,
    steps: number, rise: number, run: number, m: Material, c?: string,
  ) {
    for (let i = 0; i < steps; i++) {
      const off = i * run + run / 2;
      this.box(
        x + dx * off, 0, z + dz * off,
        dx !== 0 ? run : width, (i + 1) * rise, dz !== 0 ? run : width, m, c,
      );
    }
  }

  private wallSide(cx: number, cz: number, w: number, d: number, side: Side, o: HouseOptions) {
    const alongX = side === "n" || side === "s";
    const len = alongX ? w : d - WALL_T * 2;
    const fx = side === "w" ? cx - w / 2 + WALL_T / 2 : side === "e" ? cx + w / 2 - WALL_T / 2 : cx;
    const fz = side === "n" ? cz - d / 2 + WALL_T / 2 : side === "s" ? cz + d / 2 - WALL_T / 2 : cz;
    const seg = (offset: number, length: number, y: number, h: number) => {
      this.box(
        fx + (alongX ? offset : 0), y, fz + (alongX ? 0 : offset),
        alongX ? length : WALL_T, h, alongX ? WALL_T : length, o.m, o.c,
      );
    };
    const door = o.doors.includes(side);
    const window = o.windows.includes(side);
    if (!door && !window) {
      seg(0, len, 0, WALL_H);
      return;
    }
    const gap = door ? 2.2 : 2;
    const sideLen = (len - gap) / 2;
    seg(-(gap + sideLen) / 2, sideLen, 0, WALL_H);
    seg((gap + sideLen) / 2, sideLen, 0, WALL_H);
    if (door) {
      seg(0, gap, 2.5, WALL_H - 2.5);
    } else {
      seg(0, gap, 0, 1.1);
      seg(0, gap, 2.35, WALL_H - 2.35);
    }
  }

  house(cx: number, cz: number, w: number, d: number, o: HouseOptions) {
    (["n", "s", "e", "w"] as Side[]).forEach((side) => this.wallSide(cx, cz, w, d, side, o));
    if (o.roof === "gable") {
      this.props.push({ k: "gable", x: cx, y: WALL_H, z: cz, w: w + 0.8, h: 2, d: d + 0.8, c: o.roofColor });
      // Stepped colliders that approximate the slope, so the roof can be climbed.
      for (let i = 0; i < 4; i++) {
        this.collider(cx, WALL_H + i * 0.45, cz, w + 0.8, 0.45, (d + 0.8) * (1 - i / 4.4));
      }
      return;
    }
    this.box(cx, WALL_H, cz, w, 0.3, d, "wood", o.roofColor);
    const top = WALL_H + 0.3;
    const stairSide = o.stairs;
    const dir = cx > 0 ? -1 : 1;
    const start = cx - (dir * w) / 2 + dir * 0.2;
    const parapet = (x: number, z: number, pw: number, pd: number) =>
      this.box(x, top, z, pw, 0.55, pd, o.m, o.c);
    (["n", "s"] as const).forEach((side) => {
      const z = side === "n" ? cz - d / 2 + 0.15 : cz + d / 2 - 0.15;
      if (stairSide !== side) {
        parapet(cx, z, w, 0.3);
        return;
      }
      const gapA = start + dir * 2.4;
      const gapB = start + dir * 5.4;
      const lo = Math.min(gapA, gapB);
      const hi = Math.max(gapA, gapB);
      const left = cx - w / 2;
      const right = cx + w / 2;
      if (lo - left > 0.2) parapet((left + lo) / 2, z, lo - left, 0.3);
      if (right - hi > 0.2) parapet((hi + right) / 2, z, right - hi, 0.3);
    });
    parapet(cx - w / 2 + 0.15, cz, 0.3, d - 0.6);
    parapet(cx + w / 2 - 0.15, cz, 0.3, d - 0.6);
    if (stairSide) {
      const z = stairSide === "n" ? cz - d / 2 - 0.8 : cz + d / 2 + 0.8;
      this.stairs(start, z, dir, 0, 1.6, 7, 0.5, 0.6, "wood");
    }
  }

  tree(x: number, z: number, s = 1) {
    this.props.push({ k: "tree", x, y: 0, z, s });
    this.collider(x, 0, z, 0.7 * s, 3.2 * s, 0.7 * s);
  }
  pine(x: number, z: number, s = 1) {
    this.props.push({ k: "pine", x, y: 0, z, s });
    this.collider(x, 0, z, 0.8 * s, 3 * s, 0.8 * s);
  }
  palm(x: number, z: number, s = 1) {
    this.props.push({ k: "palm", x, y: 0, z, s });
    this.collider(x, 0, z, 0.6 * s, 4 * s, 0.6 * s);
  }
  cactus(x: number, z: number, s = 1) {
    this.props.push({ k: "cactus", x, y: 0, z, s });
    this.collider(x, 0, z, 0.8 * s, 2.6 * s, 0.8 * s);
  }
  rock(x: number, z: number, s = 1, c?: string) {
    this.props.push({ k: "rock", x, y: 0, z, s, c });
    this.collider(x, 0, z, 1.7 * s, 1.05 * s, 1.7 * s);
  }
  barrel(x: number, z: number, c = "#d9534f") {
    this.props.push({ k: "barrel", x, y: 0, z, c });
    this.collider(x, 0, z, 0.9, 1.2, 0.9);
  }
  lamp(x: number, z: number) {
    this.props.push({ k: "lamp", x, y: 0, z });
    this.collider(x, 0, z, 0.3, 3, 0.3);
  }
  bush(x: number, z: number, s = 1, c?: string) {
    this.props.push({ k: "bush", x, y: 0, z, s, c });
  }
  flowers(x: number, z: number, c: string) {
    this.props.push({ k: "flowers", x, y: 0, z, c });
  }

  boundary(half: number, m: Material, c: string | undefined, h: number) {
    const len = half * 2 + 2.4;
    const at = half + 0.6;
    this.box(0, 0, -at, len, h, 1.2, m, c);
    this.box(0, 0, at, len, h, 1.2, m, c);
    this.box(-at, 0, 0, 1.2, h, len - 2.4, m, c);
    this.box(at, 0, 0, 1.2, h, len - 2.4, m, c);
    this.collider(0, h, -at, len, 30, 1.2);
    this.collider(0, h, at, len, 30, 1.2);
    this.collider(-at, h, 0, 1.2, 30, len - 2.4);
    this.collider(at, h, 0, 1.2, 30, len - 2.4);
  }
}

/** Team spawns mirrored across the x axis, facing the middle. */
function mirroredSpawns(west: Array<[number, number]>): Spawn[] {
  return west.flatMap(([x, z]) => [
    { x, y: 0, z, yaw: Math.atan2(x, z), team: 0 as const },
    { x: -x, y: 0, z: -z, yaw: Math.atan2(-x, -z), team: 1 as const },
  ]);
}

function meadows(): MapDef {
  const b = new Builder();
  b.boundary(30, "hedge", undefined, 2.4);

  // Central watchtower
  b.box(0, 2.7, 0, 8, 0.3, 8, "wood");
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(sx * 3.6, 0, sz * 3.6, 0.5, 2.7, 0.5, "log");
      b.box(sx * 3.7, 3, sz * 3.7, 0.3, 2.3, 0.3, "log");
    }
    b.box(sx * 3.9, 3, 0, 0.2, 0.7, 7.1, "fence");
    b.box(sx * 2.6, 3, -3.9, 2.4, 0.7, 0.2, "fence");
    b.box(sx * 2.6, 3, 3.9, 2.4, 0.7, 0.2, "fence");
  }
  b.box(0, 5.3, 0, 8, 0.15, 8, "wood");
  b.props.push({ k: "pyramid", x: 0, y: 5.45, z: 0, w: 9.4, h: 2.4, c: "#e4573d" });
  b.props.push({ k: "flag", x: 0, y: 7.7, z: 0, c: "#ffd23f" });
  b.stairs(0, -7.6, 0, 1, 2.4, 6, 0.5, 0.6, "wood");
  b.stairs(0, 7.6, 0, -1, 2.4, 6, 0.5, 0.6, "wood");

  b.house(-18.5, -17, 8, 7, {
    m: "plaster", c: "#fff1d6", roof: "gable", roofColor: "#e4573d", doors: ["e", "s"], windows: ["n", "w"],
  });
  b.house(18.5, -17, 8, 7, {
    m: "brick", roof: "flat", roofColor: "#c58a52", doors: ["w", "s"], windows: ["e"], stairs: "n",
  });
  b.house(-18.5, 17, 8, 7, {
    m: "brick", roof: "flat", roofColor: "#c58a52", doors: ["e", "n"], windows: ["w"], stairs: "s",
  });
  b.house(18.5, 17, 8, 7, {
    m: "plaster", c: "#e2f1ff", roof: "gable", roofColor: "#3f7fd9", doors: ["w", "n"], windows: ["s", "e"],
  });

  // Crate stacks double as parkour routes onto the roofs
  for (const s of [1, -1]) {
    b.crate(s * -13.1, s * -20.4);
    b.crate(s * -13.1, s * -20.4, 1.2);
    b.crate(s * -11.85, s * -20.4);
    b.cluster(s * -11, s * 1.2, s);
    b.cluster(s * 3, s * -20, s);
    b.cluster(s * -24, s * -6, s);
    b.box(s * -14, 0, s * -7.5, 6, 1.1, 0.3, "fence");
    b.box(s * -7.5, 0, s * 14.5, 0.3, 1.1, 6, "fence");
    b.box(s * -3.5, 0, s * -15, 6, 2.2, 0.8, "stone");
    b.box(s * -22, 0, s * 5, 0.8, 2.2, 5, "stone");
    b.box(s * 12, 0, s * -7, 1.8, 1.1, 1.1, "hay");
    b.box(s * 13.9, 0, s * -7, 1.8, 1.1, 1.1, "hay");
    b.box(s * 13, 1.1, s * -7, 1.8, 1.1, 1.1, "hay");
    b.rock(s * -20, s * 2.5, 1.1);
    b.barrel(s * -5.5, s * 22, "#3fa7d6");
    b.barrel(s * -4.4, s * 22.5);
    b.lamp(s * -5.5, s * -11);
    b.lamp(s * 5.5, s * -11);
  }

  const trees: Array<[number, number, number]> = [
    [-27, -27, 1.3], [27, -27, 1.2], [-27, 27, 1.2], [27, 27, 1.3], [-27.5, -9, 1], [27.5, 9, 1],
    [-9, -27, 1.1], [9, 27, 1.1], [13, -26.5, 0.9], [-13, 26.5, 0.9], [-27, 11, 1], [27, -11, 1],
  ];
  trees.forEach(([x, z, s]) => b.tree(x, z, s));

  const flowerColors = ["#ff6b8a", "#ffd23f", "#ffffff", "#b388ff", "#ff9f43"];
  for (let i = 0; i < 70; i++) {
    const a = i * 2.39996;
    const r = 6 + ((i * 7.31) % 23);
    b.flowers(Math.cos(a) * r, Math.sin(a) * r, flowerColors[i % flowerColors.length]);
  }
  for (let i = -26; i <= 26; i += 6.5) {
    b.bush(i, -28.8, 1.1);
    b.bush(i + 2, 28.8, 1.1);
    b.bush(-28.8, i + 1, 1);
    b.bush(28.8, i - 1, 1);
  }

  return {
    id: "meadows",
    name: "Sunny Meadows",
    tagline: "Cottages, crates and a watchtower in the tall grass.",
    half: 30,
    theme: {
      ground: "grass", skyTop: "#2b76e5", skyHorizon: "#c4eaff", sunColor: "#fff0cf",
      sunDir: [0.45, 0.75, 0.4], sunIntensity: 2.5, hemiSky: "#cfe8ff", hemiGround: "#7d9b52",
      hemiIntensity: 1.25, fog: "#c4e6ff", fogNear: 60, fogFar: 190, grassDensity: 1,
      grassColors: ["#3f9a2e", "#b4e85c"], snowfall: false, path: "#d8b57c", hills: "#63b847",
    },
    blocks: b.blocks,
    props: b.props,
    spawns: mirroredSpawns([
      [-26, -3], [-26, 4], [-24, -13], [-24.5, 13], [-13, -25], [-13, 23], [-18, 0], [-26, 21], [-22, -24],
    ]),
    pickups: [
      { x: 0, y: 0, z: 0, type: "health" },
      { x: -26, y: 0, z: 0, type: "health" },
      { x: 26, y: 0, z: 0, type: "health" },
      { x: 0, y: 0, z: -25, type: "health" },
      { x: 0, y: 0, z: 25, type: "health" },
      { x: 0, y: 3, z: 0, type: "boost" },
    ],
    pads: [
      { x: -10, y: 0, z: -11, power: 14.5 },
      { x: 10, y: 0, z: 11, power: 14.5 },
      { x: 11, y: 0, z: -12, power: 14.5 },
      { x: -11, y: 0, z: 12, power: 14.5 },
    ],
    hill: { x: 0, y: 0, z: 0, r: 6.5 },
    paths: [
      [0, -19, 3, 22], [0, 19, 3, 22], [-19, 0, 22, 3], [19, 0, 22, 3], [0, 0, 16, 16],
    ],
  };
}

function outpost(): MapDef {
  const b = new Builder();
  b.boundary(30, "sandstone", "#f0c584", 4);

  // Raised central plaza with an arched colonnade
  b.box(0, 0, 0, 16, 0.5, 16, "stone", "#e8c9a0");
  b.box(0, 0, 0, 14, 1, 14, "sandstone");
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) b.box(s * 5.5, 1, t * 5.5, 1.1, 3.6, 1.1, "sandstone", "#eab877");
    b.box(0, 4.6, s * 5.5, 12.1, 0.6, 1.1, "sandstone", "#d69c5c");
    b.box(s * 5.5, 4.6, 0, 1.1, 0.6, 9.9, "sandstone", "#d69c5c");
  }
  b.crate(-3, 3.2, 1);
  b.crate(3, -3.2, 1);

  b.house(-21, 0, 9, 11, {
    m: "sandstone", c: "#f5cd8f", roof: "flat", roofColor: "#b9774a", doors: ["e", "n"], windows: ["w"], stairs: "s",
  });
  b.house(21, 0, 9, 11, {
    m: "sandstone", c: "#f5cd8f", roof: "flat", roofColor: "#b9774a", doors: ["w", "n"], windows: ["e"], stairs: "s",
  });
  b.props.push({ k: "flag", x: -24.5, y: 3.5, z: -4, c: "#ff5252" });
  b.props.push({ k: "flag", x: 24.5, y: 3.5, z: -4, c: "#3d8bff" });

  b.box(-7, 0, -19, 6, 2.6, 2.4, "metal", "#e2574c");
  b.box(7, 0, 19, 6, 2.6, 2.4, "metal", "#3f8fd6");
  b.box(10, 0, -17, 2.4, 2.6, 6, "metal", "#45b36b");
  b.box(-10, 0, 17, 2.4, 2.6, 6, "metal", "#f2a93b");

  for (const s of [1, -1]) {
    b.crate(s * -3.3, s * -19);
    b.cluster(s * -14, s * -10, s);
    b.cluster(s * -2, s * -25, s);
    b.cluster(s * -16, s * 14, s);
    b.box(s * -1, 0, s * -12.5, 6, 1.1, 0.7, "sandstone", "#dca765");
    b.box(s * -12, 0, s * 2, 0.7, 1.1, 5, "sandstone", "#dca765");
    b.barrel(s * -24, s * -20);
    b.barrel(s * -22.9, s * -20.4, "#3fa7d6");
    b.barrel(s * -23.5, s * -19, "#f2a93b");
    b.barrel(s * 12, s * -24);
    b.rock(s * -20, s * -15, 1.3, "#c99462");
    b.rock(s * -19, s * 22, 1.5, "#c99462");
    b.cactus(s * -27, s * -13, 1.1);
    b.cactus(s * -18, s * -26, 0.9);
    b.cactus(s * -27.5, s * 22, 1.2);
    b.cactus(s * 10, s * -27.5, 1);
    b.palm(s * -26.5, s * -26.5, 1.1);
    b.palm(s * 26.5, s * -26.5, 1);
  }
  for (let i = 0; i < 46; i++) {
    const a = i * 2.39996;
    const r = 10 + ((i * 5.77) % 19);
    b.bush(Math.cos(a) * r, Math.sin(a) * r, 0.45, "#b39a55");
  }

  return {
    id: "outpost",
    name: "Dusty Outpost",
    tagline: "Sunset ruins with rooftop sightlines and shipping containers.",
    half: 30,
    theme: {
      ground: "sand", skyTop: "#4763c9", skyHorizon: "#ffb677", sunColor: "#ffc580",
      sunDir: [-0.65, 0.5, 0.35], sunIntensity: 2.6, hemiSky: "#ffdcb8", hemiGround: "#a9744c",
      hemiIntensity: 1.15, fog: "#f3bb8a", fogNear: 65, fogFar: 200, grassDensity: 0.07,
      grassColors: ["#a3823f", "#e6cf7c"], snowfall: false, path: "#e2ab69", hills: "#d9985a",
    },
    blocks: b.blocks,
    props: b.props,
    spawns: mirroredSpawns([
      [-27.5, -6], [-27.5, 6], [-24, -13], [-24, 14], [-15, -23], [-14, 23], [-28, -20], [-18, 10], [-9, -24],
    ]),
    pickups: [
      { x: -21, y: 0, z: 0, type: "health" },
      { x: 21, y: 0, z: 0, type: "health" },
      { x: 0, y: 0, z: -22, type: "health" },
      { x: 0, y: 0, z: 22, type: "health" },
      { x: 0, y: 1, z: 0, type: "boost" },
    ],
    pads: [
      { x: -13, y: 0, z: -15, power: 14.5 },
      { x: 13, y: 0, z: 15, power: 14.5 },
      { x: -14, y: 0, z: 9.5, power: 14.5 },
      { x: 14, y: 0, z: -9.5, power: 14.5 },
    ],
    hill: { x: 0, y: 1, z: 0, r: 6 },
    paths: [[0, 0, 24, 24], [-13, 0, 8, 4], [13, 0, 8, 4]],
  };
}

function frost(): MapDef {
  const b = new Builder();
  b.boundary(30, "snow", "#eef5ff", 2.4);

  // Frozen fountain under a pavilion
  for (const s of [-1, 1]) {
    b.box(0, 0, s * 4, 3.2, 0.5, 0.6, "stone", "#c9d6ea");
    b.box(s * 4, 0, 0, 0.6, 0.5, 3.2, "stone", "#c9d6ea");
    for (const t of [-1, 1]) {
      b.box(s * 2.9, 0, t * 2.9, 1.3, 0.5, 1.3, "stone", "#c9d6ea");
      b.box(s * 5.6, 0, t * 5.6, 0.5, 4, 0.5, "log");
    }
    b.box(0, 4, s * 5.6, 11.7, 0.3, 0.5, "wood");
    b.box(s * 5.6, 4, 0, 0.5, 0.3, 10.7, "wood");
  }
  b.box(0, 0, 0, 1.7, 1.4, 1.7, "stone", "#b7c6de");
  b.props.push({ k: "crystal", x: 0, y: 1.4, z: 0, s: 1.6, c: "#6fe3ff" });
  b.collider(0, 1.4, 0, 1, 2.4, 1);

  const cabin = (x: number, z: number, w: number, d: number, doors: Side[], windows: Side[]) =>
    b.house(x, z, w, d, { m: "log", roof: "gable", roofColor: "#f2f7ff", doors, windows });
  cabin(-18, -16, 8, 7, ["e", "s"], ["n", "w"]);
  cabin(18, -16, 8, 7, ["w", "s"], ["n", "e"]);
  cabin(-18, 16, 8, 7, ["e", "n"], ["s", "w"]);
  cabin(18, 16, 8, 7, ["w", "n"], ["s", "e"]);
  cabin(0, -22, 7, 6, ["w", "e"], ["s"]);
  cabin(0, 22, 7, 6, ["w", "e"], ["n"]);

  for (const s of [1, -1]) {
    b.box(s * -10, 0, s * -3, 2.2, 1.9, 2.2, "ice");
    b.box(s * -3, 0, s * 11, 2.6, 1.9, 1.4, "ice");
    b.box(s * -12.5, 0, s * 8, 5, 1.1, 0.8, "snow");
    b.box(s * -9, 0, s * -12, 0.8, 1.1, 5, "snow");
    b.box(s * -23, 0, s * -2, 0.8, 2.1, 6, "stone", "#aebcd4");
    b.crate(s * -12.6, s * -18.5);
    b.crate(s * -12.6, s * -18.5, 1.2);
    b.crate(s * -11.35, s * -18.5);
    b.cluster(s * -16, s * 4, s);
    b.cluster(s * 6, s * -14, s);
    b.barrel(s * -24, s * 9, "#3fa7d6");
    b.barrel(s * -23, s * 9.6, "#d9534f");
    b.lamp(s * -8, s * -8);
    b.lamp(s * 8, s * -8);
  }

  const pines: Array<[number, number, number]> = [
    [-27, -27, 1.4], [27, -27, 1.2], [-27, 27, 1.2], [27, 27, 1.4], [-27.5, -10, 1], [27.5, 10, 1],
    [-10, -27.5, 1.1], [10, 27.5, 1.1], [11, -27, 0.9], [-11, 27, 0.9], [-27.5, 14, 1.2], [27.5, -14, 1.2],
    [-18, -26, 1], [18, 26, 1], [-22, 24, 0.8], [22, -24, 0.8],
  ];
  pines.forEach(([x, z, s]) => b.pine(x, z, s));
  for (let i = -26; i <= 26; i += 7) {
    b.bush(i, -28.9, 1.1, "#e8f2ff");
    b.bush(i + 3, 28.9, 1.1, "#e8f2ff");
    b.bush(-28.9, i + 1, 1, "#e8f2ff");
    b.bush(28.9, i - 1, 1, "#e8f2ff");
  }

  return {
    id: "frost",
    name: "Frostbite Village",
    tagline: "Snowy cabins, ice cover and a glowing frozen fountain.",
    half: 30,
    theme: {
      ground: "snow", skyTop: "#1f3f73", skyHorizon: "#b9d3f2", sunColor: "#fff1e0",
      sunDir: [0.35, 0.55, -0.6], sunIntensity: 2, hemiSky: "#d8e8ff", hemiGround: "#a2b4d2",
      hemiIntensity: 1.5, fog: "#bdd2ee", fogNear: 50, fogFar: 170, grassDensity: 0.05,
      grassColors: ["#8c9c86", "#dfe9dd"], snowfall: true, path: "#d3e0f4", hills: "#dbe8fa",
    },
    blocks: b.blocks,
    props: b.props,
    spawns: mirroredSpawns([
      [-26, -5], [-26, 5], [-25, -22], [-25, 21], [-10, -24], [-10, 24], [-26, -16], [-19, -3], [-9, 16],
    ]),
    pickups: [
      { x: 0, y: 0, z: -13, type: "health" },
      { x: 0, y: 0, z: 13, type: "health" },
      { x: -26.5, y: 0, z: 0, type: "health" },
      { x: 26.5, y: 0, z: 0, type: "health" },
      { x: 0, y: 0, z: 2.4, type: "boost" },
    ],
    pads: [
      { x: -13, y: 0, z: 0, power: 14.5 },
      { x: 13, y: 0, z: 0, power: 14.5 },
    ],
    hill: { x: 0, y: 0, z: 0, r: 6 },
    paths: [[0, 0, 40, 3], [0, -12, 3, 14], [0, 12, 3, 14], [0, 0, 14, 14]],
  };
}

const builders: Record<MapId, () => MapDef> = { meadows, outpost, frost };
const cache = new Map<MapId, MapDef>();

export function getMap(id: MapId): MapDef {
  let map = cache.get(id);
  if (!map) {
    map = builders[id]();
    cache.set(id, map);
  }
  return map;
}
