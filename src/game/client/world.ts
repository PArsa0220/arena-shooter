import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Block, MapDef, Material, Prop } from "@/game/shared/maps";
import { mulberry32 } from "@/game/shared/sim";
import type { QualityPreset } from "./settings";
import { pathAlpha, texture } from "./textures";

export interface WorldView {
  update(dt: number, time: number): void;
  setPickups(mask: number): void;
  setHill(visible: boolean, owner: number): void;
  dispose(): void;
}

const BLOCK_STYLE: Record<Material, { tex: string; color: string; scale: number; rough?: number }> = {
  crate: { tex: "crate", color: "#ffffff", scale: 0 },
  wood: { tex: "wood", color: "#c98e55", scale: 2 },
  log: { tex: "log", color: "#cf955c", scale: 1.7 },
  plaster: { tex: "plaster", color: "#fff1d6", scale: 3 },
  brick: { tex: "brick", color: "#ffffff", scale: 2.4 },
  stone: { tex: "stone", color: "#b9c0cc", scale: 2.4 },
  sandstone: { tex: "sandstone", color: "#eeba74", scale: 3 },
  metal: { tex: "metal", color: "#cfd8e2", scale: 2, rough: 0.45 },
  snow: { tex: "snow", color: "#f2f7ff", scale: 4 },
  ice: { tex: "ice", color: "#ffffff", scale: 2.2, rough: 0.12 },
  hedge: { tex: "hedge", color: "#ffffff", scale: 2.2 },
  hay: { tex: "hay", color: "#f5cf55", scale: 1.3 },
  fence: { tex: "wood", color: "#e2b47c", scale: 1.4 },
};

/** Box projected UVs so textures keep a constant size in the world. */
function blockGeometry(b: Block, scale: number) {
  const radius = Math.min(0.08, Math.min(b.w, b.h, b.d) * 0.2);
  const rounded = new RoundedBoxGeometry(b.w, b.h, b.d, 1, radius);
  const geo = rounded.index ? rounded.toNonIndexed() : rounded;
  const pos = geo.getAttribute("position");
  const normal = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const face = ny >= nx && ny >= nz ? "y" : nx >= nz ? "x" : "z";
    let u = face === "x" ? z : x;
    let v = face === "y" ? z : y;
    if (scale === 0) {
      // Crates show one full panel per face.
      u = u / (face === "x" ? b.d : b.w) + 0.5;
      v = v / (face === "y" ? b.d : b.h) + 0.5;
    } else {
      u = (u + (face === "x" ? b.z : b.x)) / scale;
      v = (v + (face === "y" ? b.z : b.y + b.h / 2)) / scale;
    }
    uv.setXY(i, u, v);
  }
  geo.translate(b.x, b.y + b.h / 2, b.z);
  return geo;
}

interface Bucket {
  material: THREE.Material;
  geos: THREE.BufferGeometry[];
  cast: boolean;
}

class Batcher {
  private buckets = new Map<string, Bucket>();
  constructor(private readonly own: <T extends { dispose(): void }>(x: T) => T) {}

  add(key: string, make: () => THREE.Material, geo: THREE.BufferGeometry, cast = true) {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { material: this.own(make()), geos: [], cast };
      this.buckets.set(key, bucket);
    }
    bucket.geos.push(geo.index ? geo.toNonIndexed() : geo);
  }

  /** Flat coloured, low poly prop material. */
  color(color: string, geo: THREE.BufferGeometry, cast = true, emissive = 0) {
    this.add(
      `c:${color}:${emissive}:${cast}`,
      () =>
        new THREE.MeshStandardMaterial({
          color, roughness: 0.85, flatShading: true,
          emissive: emissive ? color : "#000000", emissiveIntensity: emissive,
        }),
      geo,
      cast,
    );
  }

  flush(group: THREE.Group) {
    for (const bucket of this.buckets.values()) {
      const merged = mergeGeometries(bucket.geos);
      bucket.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(this.own(merged), bucket.material);
      mesh.castShadow = bucket.cast;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.buckets.clear();
  }
}

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler();

function place(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  quat.setFromEuler(euler.set(rx, ry, rz));
  matrix.compose(new THREE.Vector3(x, y, z), quat, new THREE.Vector3(sx, sy, sz));
  geo.applyMatrix4(matrix);
  return geo;
}

/** Nudges vertices to make foliage and rocks look hand made. */
function jitter(geo: THREE.BufferGeometry, amount: number) {
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = 1 + amount * Math.sin(x * 12.9 + y * 78.2 + z * 37.7);
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

function gableGeometry(w: number, h: number, d: number) {
  const x = w / 2;
  const z = d / 2;
  const a = [-x, 0, -z], b = [x, 0, -z], c = [x, 0, z], e = [-x, 0, z], r = [-x, h, 0], s = [x, h, 0];
  const faces = [a, r, s, a, s, b, e, c, s, e, s, r, a, e, r, b, s, c, a, b, c, a, c, e];
  const uvs = faces.flatMap(([px, py, pz]) => [px / 3, (py + Math.abs(pz)) / 3]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(faces.flat(), 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function addProp(batch: Batcher, p: Prop, snowy: boolean, rand: () => number) {
  const s = p.s ?? 1;
  const { x, y, z } = p;
  const ico = (r: number) => jitter(new THREE.IcosahedronGeometry(r, 1), 0.09);
  switch (p.k) {
    case "tree": {
      batch.color("#8b5a34", place(new THREE.CylinderGeometry(0.22 * s, 0.38 * s, 2.6 * s, 7), x, y + 1.3 * s, z));
      const blobs: Array<[number, number, number, number, string]> = [
        [0, 3.2, 0, 1.45, "#4fae38"], [0.85, 2.8, 0.3, 0.95, "#66c742"], [-0.8, 2.9, -0.35, 1, "#3f9a35"],
        [0.1, 4.2, -0.1, 0.95, "#72d049"], [-0.2, 2.8, 0.85, 0.85, "#58b93d"],
      ];
      for (const [ox, oy, oz, r, c] of blobs) batch.color(c, place(ico(r * s), x + ox * s, y + oy * s, z + oz * s));
      break;
    }
    case "pine": {
      batch.color("#6f4a30", place(new THREE.CylinderGeometry(0.2 * s, 0.34 * s, 1.6 * s, 7), x, y + 0.8 * s, z));
      [[1.7, 1.9, 1.7], [1.35, 1.7, 2.8], [0.95, 1.6, 3.85]].forEach(([r, h, at], i) => {
        batch.color(i % 2 ? "#2f7a55" : "#276a4c", place(new THREE.ConeGeometry(r * s, h * s, 8), x, y + at * s, z, 0, i));
        if (snowy) {
          batch.color("#f4f9ff", place(new THREE.ConeGeometry(r * 0.62 * s, h * 0.6 * s, 8), x, y + (at + h * 0.23) * s, z, 0, i));
        }
      });
      break;
    }
    case "palm": {
      for (let i = 0; i < 7; i++) {
        const lean = (i / 7) ** 2 * 0.9 * s;
        batch.color(i % 2 ? "#a77a48" : "#96693c", place(new THREE.CylinderGeometry(0.2 * s, 0.26 * s, 0.66 * s, 7), x + lean, y + (0.3 + i * 0.62) * s, z, 0, 0, -i * 0.04));
      }
      const tx = x + 0.75 * s;
      const ty = y + 4.45 * s;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const leaf = new THREE.ConeGeometry(0.42 * s, 2.4 * s, 4);
        leaf.scale(1, 1, 0.18);
        leaf.translate(0, 1.2 * s, 0);
        leaf.rotateZ(-1.75);
        leaf.rotateY(a);
        batch.color(i % 2 ? "#3f9d4a" : "#54b552", place(leaf, tx, ty, z));
      }
      for (let i = 0; i < 3; i++) {
        batch.color("#6b4327", place(new THREE.SphereGeometry(0.18 * s, 7, 5), tx + Math.cos(i * 2.1) * 0.22, ty - 0.2, z + Math.sin(i * 2.1) * 0.22));
      }
      break;
    }
    case "cactus": {
      const green = "#3f9b5d";
      const limb = (ox: number, oy: number, r: number, h: number) => {
        batch.color(green, place(new THREE.CylinderGeometry(r * s, r * s, h * s, 9), x + ox * s, y + oy * s, z));
        batch.color(green, place(new THREE.SphereGeometry(r * s, 9, 6), x + ox * s, y + (oy + h / 2) * s, z));
      };
      limb(0, 1.25, 0.34, 2.5);
      for (const side of [-1, 1]) {
        const at = side < 0 ? 1.3 : 1.65;
        batch.color(green, place(new THREE.CylinderGeometry(0.17 * s, 0.17 * s, 0.6 * s, 8), x + side * 0.55 * s, y + at * s, z, 0, 0, Math.PI / 2));
        limb(side * 0.82, at + 0.38, 0.18, 0.8);
      }
      batch.color("#ff6f9c", place(new THREE.SphereGeometry(0.14 * s, 7, 5), x, y + 2.86 * s, z));
      break;
    }
    case "rock": {
      const rock = jitter(new THREE.DodecahedronGeometry(1.05 * s, 0), 0.12);
      batch.color(p.c ?? "#8e96a3", place(rock, x, y + 0.45 * s, z, 0, rand() * 6, 0, 1, 0.75, 1));
      if (snowy) batch.color("#f4f9ff", place(ico(0.55 * s), x, y + 1.02 * s, z, 0, 0, 0, 1.3, 0.35, 1.2));
      break;
    }
    case "barrel": {
      batch.color(p.c!, place(new THREE.CylinderGeometry(0.46, 0.46, 1.2, 14), x, y + 0.6, z));
      for (const at of [0.2, 0.6, 1.02]) batch.color("#4b4f5e", place(new THREE.TorusGeometry(0.47, 0.035, 5, 16), x, y + at, z, Math.PI / 2));
      batch.color("#3c3f4c", place(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 14), x, y + 1.22, z));
      break;
    }
    case "bush": {
      const c = p.c ?? "#4aa83a";
      for (const [ox, oz, r] of [[0, 0, 0.6], [0.55, 0.15, 0.42], [-0.5, -0.1, 0.46]]) {
        batch.color(c, place(ico(r * s), x + ox * s, y + r * s * 0.6, z + oz * s), false);
      }
      break;
    }
    case "flowers": {
      for (let i = 0; i < 6; i++) {
        const fx = x + (rand() - 0.5) * 1.6;
        const fz = z + (rand() - 0.5) * 1.6;
        const h = 0.22 + rand() * 0.2;
        batch.color("#3f8f34", place(new THREE.CylinderGeometry(0.012, 0.012, h, 4), fx, h / 2, fz), false);
        batch.color(p.c!, place(new THREE.IcosahedronGeometry(0.075, 0), fx, h, fz, 0, 0, 0, 1, 0.55, 1), false);
        batch.color("#ffcf33", place(new THREE.IcosahedronGeometry(0.03, 0), fx, h + 0.045, fz), false);
      }
      break;
    }
    case "lamp": {
      batch.color("#3a3f55", place(new THREE.CylinderGeometry(0.07, 0.11, 2.8, 8), x, y + 1.4, z));
      batch.color("#3a3f55", place(new THREE.ConeGeometry(0.36, 0.26, 8), x, y + 3.27, z));
      batch.color("#ffd27a", place(new THREE.SphereGeometry(0.22, 10, 8), x, y + 2.98, z), false, 2.6);
      break;
    }
    case "gable": {
      const roof = gableGeometry(p.w!, p.h!, p.d!);
      place(roof, x, y + 0.12, z);
      batch.add(
        `roof:${p.c}`,
        () => new THREE.MeshStandardMaterial({ map: texture("shingle"), color: p.c, roughness: 0.8 }),
        roof,
      );
      batch.color("#7a4f30", place(new THREE.BoxGeometry(p.w! + 0.1, 0.18, 0.22), x, y + p.h! + 0.14, z));
      // Chimney
      batch.color("#b9624c", place(new THREE.BoxGeometry(0.55, 1.4, 0.55), x + p.w! * 0.25, y + p.h! * 0.75, z - p.d! * 0.18));
      break;
    }
    case "pyramid": {
      const cone = new THREE.ConeGeometry(p.w! / Math.SQRT2, p.h!, 4);
      cone.rotateY(Math.PI / 4);
      batch.color(p.c!, place(cone, x, y + p.h! / 2, z));
      break;
    }
    default:
      break;
  }
}

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = `
uniform vec3 top, horizon, sunColor, sunDir;
uniform float time;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.07; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = mix(horizon, top, pow(clamp(d.y, 0.0, 1.0), 0.6));
  float s = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(s, 900.0) * 4.0 + pow(s, 14.0) * 0.2);
  if (d.y > 0.02) {
    vec2 uv = d.xz / (d.y + 0.22) * 1.7 + vec2(time * 0.008, 0.0);
    float cloud = smoothstep(0.5, 0.74, fbm(uv));
    float shade = smoothstep(0.55, 0.9, fbm(uv + 0.12));
    col = mix(col, mix(vec3(1.0), horizon, shade * 0.45), cloud * smoothstep(0.02, 0.22, d.y) * 0.92);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function grassClump(bottom: THREE.Color, tip: THREE.Color) {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const mid = bottom.clone().lerp(tip, 0.55);
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4;
    const ox = Math.cos(a) * 0.11 * (i ? 1 : 0);
    const oz = Math.sin(a) * 0.11 * (i ? 1 : 0);
    const h = 0.3 + (i % 3) * 0.09;
    const dx = Math.cos(a + 1.2) * 0.035;
    const dz = Math.sin(a + 1.2) * 0.035;
    const lx = Math.cos(a) * 0.08;
    const lz = Math.sin(a) * 0.08;
    const v = [
      [ox - dx, 0, oz - dz, 0], [ox + dx, 0, oz + dz, 0], [ox + lx * 0.4 + dx * 0.6, h * 0.6, oz + lz * 0.4 + dz * 0.6, 0.6],
      [ox - dx, 0, oz - dz, 0], [ox + lx * 0.4 + dx * 0.6, h * 0.6, oz + lz * 0.4 + dz * 0.6, 0.6], [ox + lx * 0.4 - dx * 0.6, h * 0.6, oz + lz * 0.4 - dz * 0.6, 0.6],
      [ox + lx * 0.4 - dx * 0.6, h * 0.6, oz + lz * 0.4 - dz * 0.6, 0.6], [ox + lx * 0.4 + dx * 0.6, h * 0.6, oz + lz * 0.4 + dz * 0.6, 0.6], [ox + lx, h, oz + lz, 1],
    ];
    for (const [x, y, z, t] of v) {
      positions.push(x, y, z);
      uvs.push(0, t);
      normals.push(0, 1, 0);
      const c = t === 0 ? bottom : t === 1 ? tip : mid;
      colors.push(c.r, c.g, c.b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

export function buildWorld(scene: THREE.Scene, map: MapDef, preset: QualityPreset): WorldView {
  const root = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const theme = map.theme;
  const rand = mulberry32(1234 + map.id.length);
  const time = { value: 0 };
  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();

  // Lighting
  scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar);
  root.add(new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemiIntensity));
  const sun = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
  sun.position.copy(sunDir).multiplyScalar(70);
  sun.castShadow = preset.shadows > 0;
  if (sun.castShadow) {
    sun.shadow.mapSize.set(preset.shadows, preset.shadows);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -44;
    cam.right = cam.top = 44;
    cam.near = 10;
    cam.far = 150;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 2;
  }
  root.add(sun);
  own({ dispose: () => sun.dispose() });

  // Sky
  const sky = new THREE.Mesh(
    own(new THREE.SphereGeometry(320, 32, 20)),
    own(new THREE.ShaderMaterial({
      uniforms: {
        top: { value: new THREE.Color(theme.skyTop) },
        horizon: { value: new THREE.Color(theme.skyHorizon) },
        sunColor: { value: new THREE.Color(theme.sunColor) },
        sunDir: { value: sunDir },
        time,
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })),
  );
  root.add(sky);

  // Ground
  const groundName = { grass: "groundGrass", sand: "groundSand", snow: "groundSnow" }[theme.ground];
  const groundTex = own(texture(groundName).clone());
  groundTex.repeat.set(48, 48);
  const ground = new THREE.Mesh(
    own(new THREE.PlaneGeometry(400, 400)),
    own(new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);

  map.paths.forEach(([x, z, w, d], i) => {
    const mesh = new THREE.Mesh(
      own(new THREE.PlaneGeometry(w * 1.25, d * 1.1)),
      own(new THREE.MeshStandardMaterial({
        color: theme.path, map: texture("plaster"), alphaMap: pathAlpha(), transparent: true, depthWrite: false,
        roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 - i, polygonOffsetUnits: -2,
      })),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.012 + i * 0.002, z);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    root.add(mesh);
  });

  // Level geometry
  const batch = new Batcher(own);
  for (const block of map.blocks) {
    if (block.hidden) continue;
    const style = BLOCK_STYLE[block.m];
    const color = block.c ?? style.color;
    batch.add(
      `b:${block.m}:${color}`,
      () => new THREE.MeshStandardMaterial({ map: texture(style.tex), color, roughness: style.rough ?? 0.88 }),
      blockGeometry(block, style.scale),
    );
  }
  // Trim along the top of building walls
  for (const block of map.blocks) {
    if (!block.hidden && block.h === 3.2 && (block.w === 0.4 || block.d === 0.4)) {
      batch.color("#8a5b39", place(new THREE.BoxGeometry(block.w + 0.08, 0.16, block.d + 0.08), block.x, block.y + 3.12, block.z), false);
      batch.color("#8d8f99", place(new THREE.BoxGeometry(block.w + 0.1, 0.22, block.d + 0.1), block.x, block.y + 0.11, block.z), false);
    }
  }
  const snowy = theme.ground === "snow";
  for (const prop of map.props) addProp(batch, prop, snowy, rand);

  // Scenery beyond the arena walls
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.2;
    const dist = 90 + rand() * 50;
    const hill = new THREE.IcosahedronGeometry(18 + rand() * 20, 2);
    batch.color(theme.hills, place(hill, Math.cos(a) * dist, -6, Math.sin(a) * dist, 0, rand() * 6, 0, 1, 0.45 + rand() * 0.45, 1), false);
  }
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rand() * 0.15;
    const dist = 38 + rand() * 22;
    const x = Math.cos(a) * dist * 1.1;
    const z = Math.sin(a) * dist * 1.1;
    if (Math.max(Math.abs(x), Math.abs(z)) < 34) continue;
    const kind = map.id === "frost" ? "pine" : map.id === "outpost" ? (i % 3 ? "rock" : "cactus") : i % 4 ? "tree" : "pine";
    addProp(batch, { k: kind, x, y: 0, z, s: kind === "rock" ? 2 + rand() * 3 : 1 + rand() * 0.9, c: "#c58d60" }, snowy, rand);
  }
  batch.flush(root);

  // Animated grass
  const count = Math.floor(preset.grass * theme.grassDensity);
  if (count > 0) {
    const material = own(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 at = instanceMatrix[3].xyz;
        float sway = sin(uTime * 1.7 + at.x * 0.31 + at.z * 0.23) * 0.11 + sin(uTime * 3.3 + at.x * 1.1 + at.z) * 0.03;
        transformed.x += sway * uv.y * uv.y;
        transformed.z += sway * 0.6 * uv.y * uv.y;`,
      );
    };
    const geo = own(grassClump(new THREE.Color(theme.grassColors[0]), new THREE.Color(theme.grassColors[1])));
    const grass = new THREE.InstancedMesh(geo, material, count);
    const solid = map.blocks.filter((b) => b.y < 0.3);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const half = map.half - 0.3;
    let placed = 0;
    for (let i = 0; i < count * 2 && placed < count; i++) {
      const x = (rand() * 2 - 1) * half;
      const z = (rand() * 2 - 1) * half;
      if (solid.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.15 && Math.abs(z - b.z) < b.d / 2 + 0.15)) continue;
      if (map.paths.some(([px, pz, w, d]) => Math.abs(x - px) < w / 2 && Math.abs(z - pz) < d / 2) && rand() < 0.93) continue;
      dummy.position.set(x, 0, z);
      dummy.rotation.y = rand() * 6.28;
      const patch = 0.75 + 0.35 * Math.sin(x * 0.45) * Math.cos(z * 0.38) + rand() * 0.35;
      dummy.scale.set(1, patch, 1);
      dummy.updateMatrix();
      grass.setMatrixAt(placed, dummy.matrix);
      grass.setColorAt(placed, tint.setScalar(0.88 + rand() * 0.24));
      placed++;
    }
    grass.count = placed;
    grass.receiveShadow = true;
    grass.frustumCulled = false;
    root.add(grass);
    own({ dispose: () => grass.dispose() });
  }

  // Animated set pieces
  const animated: Array<(t: number, dt: number) => void> = [];
  const glow = (color: string, opacity: number) =>
    own(new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
  const lit = (color: string, emissive = 0) =>
    own(new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: emissive }));

  for (const prop of map.props) {
    if (prop.k === "crystal") {
      const crystal = new THREE.Mesh(own(new THREE.OctahedronGeometry(0.6 * prop.s!)), lit(prop.c!, 1.6));
      crystal.scale.y = 1.8;
      root.add(crystal);
      animated.push((t) => {
        crystal.position.set(prop.x, prop.y + 1.3 + Math.sin(t * 1.4) * 0.15, prop.z);
        crystal.rotation.y = t * 0.7;
      });
    } else if (prop.k === "flag") {
      const pole = new THREE.Mesh(own(new THREE.CylinderGeometry(0.05, 0.05, 2, 6)), lit("#d8dbe6"));
      pole.position.set(prop.x, prop.y + 1, prop.z);
      const geo = own(new THREE.PlaneGeometry(1.4, 0.8, 12, 4));
      geo.translate(0.7, 0, 0);
      const cloth = new THREE.Mesh(
        geo,
        own(new THREE.MeshStandardMaterial({ color: prop.c, side: THREE.DoubleSide, roughness: 0.9 })),
      );
      cloth.position.set(prop.x, prop.y + 1.55, prop.z);
      cloth.castShadow = true;
      root.add(pole, cloth);
      const pos = geo.getAttribute("position") as THREE.BufferAttribute;
      animated.push((t) => {
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          pos.setZ(i, Math.sin(x * 4 - t * 6) * 0.14 * x);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
      });
    }
  }

  const pickups = map.pickups.map((p) => {
    const group = new THREE.Group();
    group.position.set(p.x, p.y, p.z);
    const item = new THREE.Group();
    if (p.type === "health") {
      const box = new THREE.Mesh(own(new RoundedBoxGeometry(0.62, 0.62, 0.62, 2, 0.12)), lit("#ffffff", 0.15));
      const red = lit("#ff3b55", 0.9);
      const barA = new THREE.Mesh(own(new THREE.BoxGeometry(0.4, 0.14, 0.66)), red);
      const barB = new THREE.Mesh(own(new THREE.BoxGeometry(0.14, 0.4, 0.66)), red);
      const barC = barA.clone();
      const barD = barB.clone();
      barC.rotation.y = barD.rotation.y = Math.PI / 2;
      item.add(box, barA, barB, barC, barD);
    } else {
      const gem = new THREE.Mesh(own(new THREE.OctahedronGeometry(0.45)), lit("#ffc629", 1.8));
      gem.scale.y = 1.4;
      item.add(gem);
    }
    const color = p.type === "health" ? "#ff5c74" : "#ffd23f";
    const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.6, 0.85, 32)), glow(color, 0.7));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    const beam = new THREE.Mesh(own(new THREE.CylinderGeometry(0.55, 0.7, 1.8, 20, 1, true)), glow(color, 0.12));
    beam.position.y = 0.9;
    group.add(item, ring, beam);
    root.add(group);
    animated.push((t) => {
      item.position.y = 0.85 + Math.sin(t * 2.4 + p.x) * 0.13;
      item.rotation.y = t * 1.6;
    });
    return { item, beam };
  });

  for (const pad of map.pads) {
    const group = new THREE.Group();
    group.position.set(pad.x, pad.y, pad.z);
    const base = new THREE.Mesh(own(new THREE.CylinderGeometry(1.05, 1.2, 0.14, 24)), lit("#3d4468"));
    base.position.y = 0.07;
    base.receiveShadow = true;
    const top = new THREE.Mesh(own(new THREE.TorusGeometry(0.75, 0.09, 8, 32)), lit("#33f0ff", 2.2));
    top.rotation.x = Math.PI / 2;
    top.position.y = 0.16;
    group.add(base, top);
    const rings = [0, 1, 2].map(() => {
      const ring = new THREE.Mesh(own(new THREE.TorusGeometry(0.6, 0.03, 6, 28)), glow("#66f6ff", 0.8));
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      return ring;
    });
    root.add(group);
    animated.push((t) => {
      rings.forEach((ring, i) => {
        const k = (t * 0.9 + i / 3) % 1;
        ring.position.y = 0.2 + k * 1.6;
        ring.scale.setScalar(1 - k * 0.4);
        (ring.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
      });
    });
  }

  // King of the Hill zone
  const hill = new THREE.Group();
  hill.position.set(map.hill.x, map.hill.y, map.hill.z);
  const ringMat = glow("#ffffff", 0.85);
  const wallMat = glow("#ffffff", 0.13);
  const zoneRing = new THREE.Mesh(own(new THREE.RingGeometry(map.hill.r - 0.25, map.hill.r, 64)), ringMat);
  zoneRing.rotation.x = -Math.PI / 2;
  zoneRing.position.y = 0.08;
  const zoneWall = new THREE.Mesh(own(new THREE.CylinderGeometry(map.hill.r, map.hill.r, 1.4, 48, 1, true)), wallMat);
  zoneWall.position.y = 0.7;
  hill.add(zoneRing, zoneWall);
  hill.visible = false;
  root.add(hill);
  animated.push((t) => {
    zoneWall.scale.y = 1 + Math.sin(t * 2.5) * 0.18;
  });

  // Falling snow or drifting pollen
  {
    const n = Math.floor((theme.snowfall ? 2600 : 320) * preset.particles);
    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      positions.set([(rand() - 0.5) * 70, rand() * 18, (rand() - 0.5) * 70], i * 3);
    }
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const flakes = new THREE.Points(
      geo,
      own(new THREE.ShaderMaterial({
        uniforms: {
          time,
          fall: { value: theme.snowfall ? 1.4 : -0.12 },
          size: { value: theme.snowfall ? 55 : 22 },
          color: { value: new THREE.Color(theme.snowfall ? "#ffffff" : "#fff3b8") },
        },
        vertexShader: `
          uniform float time, fall, size;
          void main() {
            vec3 p = position;
            p.y = mod(p.y - time * fall, 18.0);
            p.x += sin(time * 0.7 + position.z) * 0.6;
            p.z += cos(time * 0.5 + position.x) * 0.6;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = size / max(1.0, -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 color;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            gl_FragColor = vec4(color, smoothstep(0.5, 0.1, d) * 0.85);
          }`,
        transparent: true,
        depthWrite: false,
      })),
    );
    flakes.frustumCulled = false;
    root.add(flakes);
  }

  scene.add(root);

  return {
    update(dt, t) {
      time.value = t;
      for (const fn of animated) fn(t, dt);
    },
    setPickups(mask) {
      pickups.forEach((p, i) => {
        p.item.visible = p.beam.visible = (mask & (1 << i)) !== 0;
      });
    },
    setHill(visible, owner) {
      hill.visible = visible;
      const color = owner === 0 ? "#ff4d4d" : owner === 1 ? "#4d8dff" : owner === -2 ? "#ffd23f" : "#ffffff";
      ringMat.color.set(color);
      wallMat.color.set(color);
    },
    dispose() {
      scene.remove(root);
      scene.fog = null;
      for (const item of disposables) item.dispose();
    },
  };
}
