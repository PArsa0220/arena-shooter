import * as THREE from "three";
import { GUN_SKINS } from "@/game/shared/config";
import type { GunSkinId } from "@/game/shared/types";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type MakeMaterial = (color: string, emissive?: number) => THREE.Material;

export interface WeaponModel {
  group: THREE.Group;
  muzzle: THREE.Vector3;
}

/** Chunky toy blasters, modelled from primitives, pointing down -Z with the grip at the origin. */
/** Which part of a blaster each original color paints. */
const PARTS = {
  "#ffc933": "body", "#35b6ff": "body", "#ff8a3d": "body", "#5ee27a": "body", "#2f9e52": "body", "#ff4f6d": "body",
  "#ff6b3d": "trim", "#ffd23f": "trim", "#f4f4f8": "trim", "#e8f4ff": "trim",
  "#353a55": "metal", "#555a75": "metal",
  "#a8642f": "grip",
  "#8ff4ff": "glow", "#6ff6ff": "glow",
} as const;

export function buildWeapon(id: number, mat: MakeMaterial, skin: GunSkinId = "classic"): WeaponModel {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, emissive = 0) => {
    const colors = GUN_SKINS[skin]?.colors;
    const paint = colors ? colors[PARTS[color as keyof typeof PARTS]] : color;
    const mesh = new THREE.Mesh(geo, mat(paint ?? color, emissive));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.28);
  const tube = (r: number, len: number, r2 = r) => {
    const geo = new THREE.CylinderGeometry(r, r2, len, 14);
    geo.rotateX(Math.PI / 2);
    return geo;
  };
  const dark = "#353a55";
  const wood = "#a8642f";
  const grip = (z: number) => {
    add(box(0.085, 0.19, 0.1), dark, 0, -0.09, z).rotation.x = 0.28;
  };

  if (id === 0) {
    add(box(0.11, 0.12, 0.36), "#ffc933", 0, 0.035, -0.08);
    add(tube(0.038, 0.08), dark, 0, 0.04, -0.29);
    add(box(0.03, 0.04, 0.04), dark, 0, 0.115, -0.21);
    add(box(0.115, 0.03, 0.18), "#ff6b3d", 0, 0.035, -0.06);
    grip(0.05);
    return { group, muzzle: new THREE.Vector3(0, 0.04, -0.34) };
  }
  if (id === 1) {
    add(box(0.13, 0.16, 0.5), "#35b6ff", 0, 0.02, -0.1);
    add(tube(0.036, 0.32), dark, 0, 0.04, -0.49);
    add(tube(0.056, 0.07), "#e8f4ff", 0, 0.04, -0.62);
    add(box(0.075, 0.22, 0.11), dark, 0, -0.13, -0.19).rotation.x = 0.22;
    add(box(0.1, 0.13, 0.22), dark, 0, 0, 0.24);
    add(box(0.138, 0.03, 0.3), "#8ff4ff", 0, 0.04, -0.12, 1.8);
    add(box(0.04, 0.07, 0.1), dark, 0, 0.13, -0.08);
    grip(0.06);
    return { group, muzzle: new THREE.Vector3(0, 0.04, -0.68) };
  }
  if (id === 2) {
    for (const x of [-0.05, 0.05]) {
      add(tube(0.048, 0.56), "#555a75", x, 0.05, -0.37);
      add(tube(0.058, 0.04), "#ffd23f", x, 0.05, -0.64);
    }
    add(box(0.16, 0.14, 0.28), "#ff8a3d", 0, 0.02, 0);
    add(box(0.15, 0.09, 0.2), wood, 0, -0.035, -0.36);
    add(box(0.1, 0.14, 0.28), wood, 0, -0.04, 0.26).rotation.x = -0.18;
    grip(0.08);
    return { group, muzzle: new THREE.Vector3(0, 0.05, -0.69) };
  }
  if (id === 3) {
    add(box(0.11, 0.13, 0.52), "#5ee27a", 0, 0.01, -0.08);
    add(tube(0.028, 0.62), dark, 0, 0.035, -0.63);
    add(tube(0.048, 0.12), dark, 0, 0.035, -0.95);
    add(tube(0.052, 0.32), dark, 0, 0.145, -0.08);
    add(tube(0.066, 0.05), dark, 0, 0.145, -0.25);
    add(tube(0.045, 0.012), "#6ff6ff", 0, 0.145, -0.28, 2);
    add(box(0.03, 0.06, 0.05), dark, 0, 0.09, -0.08);
    add(box(0.09, 0.17, 0.28), "#2f9e52", 0, -0.02, 0.3);
    grip(0.07);
    return { group, muzzle: new THREE.Vector3(0, 0.035, -1.02) };
  }
  add(tube(0.13, 0.8), "#ff4f6d", 0, 0.06, -0.14);
  for (const z of [-0.47, -0.1, 0.2]) add(tube(0.145, 0.06), "#f4f4f8", 0, 0.06, z);
  add(tube(0.13, 0.14, 0.18), dark, 0, 0.06, 0.32).name = "rear";
  add(tube(0.02, 0.18, 0.105), "#ffd23f", 0, 0.06, -0.62);
  add(box(0.06, 0.1, 0.14), dark, 0, 0.22, -0.2);
  add(box(0.02, 0.05, 0.05), "#6ff6ff", 0, 0.28, -0.24, 2);
  grip(0.04);
  return { group, muzzle: new THREE.Vector3(0, 0.06, -0.74) };
}
