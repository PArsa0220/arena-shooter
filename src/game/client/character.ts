import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { TEAM_COLORS } from "@/game/shared/config";
import type { Appearance } from "@/game/shared/types";
import { toonRamp } from "./textures";
import { buildWeapon, type WeaponModel } from "./weapons";

export interface CharacterState {
  speed: number;
  ground: boolean;
  pitch: number;
  alive: boolean;
  protected: boolean;
  boosted: boolean;
  weapon: number;
}

/** A big headed cartoon fighter with a fully procedural animation rig. */
export class Character {
  /** Place this at the feet position and rotate it by yaw. */
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly hips = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly arms: THREE.Group[] = [];
  private readonly holder = new THREE.Group();
  private readonly materials = new Map<string, THREE.MeshToonMaterial>();
  private readonly models = new Map<number, WeaponModel>();
  private readonly outline = new THREE.MeshBasicMaterial({ color: "#1c1430", side: THREE.BackSide });
  private readonly shield: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly aura: THREE.Mesh;
  private spinner: THREE.Object3D | null = null;
  private wings: THREE.Object3D[] = [];
  private cape: THREE.Object3D | null = null;
  private flames: THREE.Object3D[] = [];
  private weaponId = -1;
  private time = Math.random() * 10;
  private phase = 0;
  private amp = 0;
  private squash = 0;
  private recoil = 0;
  private flashT = 0;
  private deathT = 0;
  private popT = 1;
  private wasGround = true;

  private readonly gunSkin: Appearance["gunSkin"];

  constructor(app: Appearance, private readonly options: { team: number | null; outline: boolean }) {
    const suit = options.team === null ? app.suit : TEAM_COLORS[options.team];
    const accent = app.accent;
    const dark = "#343650";
    this.gunSkin = app.gunSkin;
    const sphere = (r: number, w = 18, h = 14) => new THREE.SphereGeometry(r, w, h);
    const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 6, 14);
    const rounded = (w: number, h: number, d: number, r = 0.06) => new RoundedBoxGeometry(w, h, d, 3, r);

    this.group.add(this.body);
    this.body.add(this.hips);
    this.hips.position.y = 0.72;
    this.hips.add(this.torso);

    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.x = side * 0.17;
      this.part(capsule(0.13, 0.3), dark, leg, 0, -0.29, 0);
      this.part(rounded(0.27, 0.21, 0.4, 0.09), accent, leg, 0, -0.615, -0.05);
      this.hips.add(leg);
      this.legs.push(leg);

      const arm = new THREE.Group();
      arm.position.set(side * 0.4, 0.53, 0);
      this.part(capsule(0.105, 0.24), suit, arm, 0, -0.18, 0);
      this.part(sphere(0.12, 12, 10), app.skin, arm, 0, -0.43, 0);
      this.part(sphere(0.14, 12, 10), accent, arm, 0, 0, 0);
      this.torso.add(arm);
      this.arms.push(arm);
    }

    this.part(capsule(0.31, 0.24), suit, this.torso, 0, 0.33, 0).scale.set(1.08, 1, 0.84);
    this.part(new THREE.CylinderGeometry(0.325, 0.325, 0.11, 20), dark, this.torso, 0, 0.13, 0).scale.z = 0.86;
    this.part(rounded(0.12, 0.09, 0.05, 0.02), "#ffd23f", this.torso, 0, 0.13, -0.29, false);
    this.part(rounded(0.3, 0.2, 0.07, 0.035), accent, this.torso, 0, 0.45, -0.255, false);

    this.head.position.y = 0.85;
    this.torso.add(this.head);
    this.part(sphere(0.31, 24, 18), app.skin, this.head, 0, 0, 0);
    this.buildFace(app);
    this.buildHat(app, suit);
    this.buildBack(app, dark);

    this.holder.position.set(0.2, 0.36, -0.42);
    this.torso.add(this.holder);

    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 24, 16),
      new THREE.MeshBasicMaterial({
        color: "#7fe4ff", transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.shield.position.y = 0.95;
    this.shield.visible = false;
    this.aura = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.045, 8, 32),
      new THREE.MeshBasicMaterial({ color: "#ffd23f", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }),
    );
    this.aura.rotation.x = Math.PI / 2;
    this.aura.visible = false;
    this.group.add(this.shield, this.aura);
    this.setWeapon(1);
  }

  private material(color: string, emissive = 0) {
    const key = `${color}:${emissive}`;
    let m = this.materials.get(key);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp() });
      if (emissive) {
        m.emissive.set(color);
        m.emissiveIntensity = emissive;
        m.userData.glow = emissive;
      }
      this.materials.set(key, m);
    }
    return m;
  }

  private part(
    geo: THREE.BufferGeometry, color: string, parent: THREE.Object3D, x: number, y: number, z: number,
    outline = true, emissive = 0,
  ) {
    const mesh = new THREE.Mesh(geo, this.material(color, emissive));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (outline && this.options.outline) {
      geo.computeBoundingSphere();
      const shell = new THREE.Mesh(geo, this.outline);
      shell.scale.setScalar(1 + 0.022 / Math.max(0.1, geo.boundingSphere!.radius * 0.75));
      mesh.add(shell);
    }
    parent.add(mesh);
    return mesh;
  }

  private buildFace(app: Appearance) {
    const dark = "#1f1a33";
    const h = this.head;
    const ball = (r: number, color: string, x: number, y: number, z: number, emissive = 0) =>
      this.part(new THREE.SphereGeometry(r, 14, 10), color, h, x, y, z, false, emissive);
    const bar = (w: number, hh: number, d: number, color: string, x: number, y: number, z: number) =>
      this.part(new RoundedBoxGeometry(w, hh, d, 2, Math.min(w, hh, d) * 0.3), color, h, x, y, z, false);
    const eyes = () => {
      for (const s of [-1, 1]) {
        ball(0.078, "#ffffff", s * 0.11, 0.04, -0.265).scale.set(1, 1.2, 0.6);
        ball(0.04, dark, s * 0.105, 0.035, -0.31);
        ball(0.013, "#ffffff", s * 0.09, 0.055, -0.345, 0.8);
      }
    };
    const mouth = (frown = false) => {
      const m = this.part(new THREE.TorusGeometry(0.075, 0.017, 6, 14, Math.PI), dark, h, 0, frown ? -0.15 : -0.085, -0.285, false);
      m.rotation.z = frown ? 0 : Math.PI;
    };
    switch (app.face) {
      case "happy":
        eyes();
        mouth();
        for (const s of [-1, 1]) ball(0.045, "#ff8fa0", s * 0.19, -0.07, -0.235).scale.set(1, 0.6, 0.4);
        break;
      case "angry":
        eyes();
        mouth(true);
        for (const s of [-1, 1]) bar(0.14, 0.035, 0.04, dark, s * 0.11, 0.145, -0.295).rotation.z = s * 0.45;
        break;
      case "cool":
        for (const s of [-1, 1]) bar(0.16, 0.09, 0.06, dark, s * 0.105, 0.05, -0.295);
        bar(0.06, 0.025, 0.04, dark, 0, 0.075, -0.305);
        mouth();
        break;
      case "goggles": {
        for (const s of [-1, 1]) {
          this.part(new THREE.TorusGeometry(0.085, 0.028, 8, 18), "#ffb627", h, s * 0.11, 0.045, -0.295, false);
          ball(0.072, "#6fd8ff", s * 0.11, 0.045, -0.27, 0.35).scale.z = 0.5;
        }
        const strap = this.part(new THREE.TorusGeometry(0.31, 0.022, 6, 32), dark, h, 0, 0.045, 0, false);
        strap.rotation.x = Math.PI / 2;
        mouth();
        break;
      }
      case "visor": {
        const visor = new THREE.SphereGeometry(0.325, 24, 8, Math.PI * 1.17, Math.PI * 0.66, Math.PI * 0.36, Math.PI * 0.22);
        this.part(visor, app.accent, h, 0, 0, 0, false, 1.5);
        break;
      }
      case "cyclops":
        ball(0.14, "#ffffff", 0, 0.04, -0.235).scale.z = 0.7;
        ball(0.075, app.accent, 0, 0.04, -0.33).scale.z = 0.5;
        ball(0.038, dark, 0, 0.04, -0.36);
        mouth();
        break;
    }
  }

  private buildHat(app: Appearance, suit: string) {
    const h = this.head;
    const dome = (r: number) => new THREE.SphereGeometry(r, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.48);
    switch (app.hat) {
      case "cap":
        this.part(dome(0.33), app.accent, h, 0, 0.055, 0);
        this.part(new RoundedBoxGeometry(0.34, 0.045, 0.24, 2, 0.02), app.accent, h, 0, 0.14, -0.34).rotation.x = -0.12;
        break;
      case "helmet": {
        this.part(dome(0.365), suit, h, 0, 0.05, 0);
        const rim = this.part(new THREE.TorusGeometry(0.36, 0.03, 8, 32), app.accent, h, 0, 0.08, 0, false);
        rim.rotation.x = Math.PI / 2;
        this.part(new RoundedBoxGeometry(0.09, 0.08, 0.5, 2, 0.035), app.accent, h, 0, 0.39, 0);
        break;
      }
      case "crown":
        this.part(new THREE.CylinderGeometry(0.22, 0.2, 0.14, 18, 1, false), "#ffc933", h, 0, 0.32, 0);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          this.part(new THREE.ConeGeometry(0.055, 0.14, 6), "#ffc933", h, Math.cos(a) * 0.17, 0.45, Math.sin(a) * 0.17, false);
        }
        this.part(new THREE.OctahedronGeometry(0.05), "#ff4f6d", h, 0, 0.32, -0.215, false, 0.8);
        break;
      case "beanie": {
        this.part(dome(0.335), app.accent, h, 0, 0.065, 0);
        const fold = this.part(new THREE.TorusGeometry(0.315, 0.05, 8, 28), "#f4f4f8", h, 0, 0.11, 0);
        fold.rotation.x = Math.PI / 2;
        this.part(new THREE.IcosahedronGeometry(0.1, 1), "#f4f4f8", h, 0, 0.43, 0);
        break;
      }
      case "horns":
        for (const s of [-1, 1]) {
          this.part(new THREE.ConeGeometry(0.085, 0.3, 10), "#fff1cf", h, s * 0.24, 0.3, 0).rotation.z = -s * 0.65;
        }
        break;
      case "headphones":
        this.part(new THREE.TorusGeometry(0.34, 0.035, 8, 28, Math.PI), "#353a55", h, 0, 0.02, 0);
        for (const s of [-1, 1]) {
          this.part(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 16), app.accent, h, s * 0.33, 0, 0).rotation.z = Math.PI / 2;
        }
        break;
      case "cowboy": {
        const brim = this.part(new THREE.CylinderGeometry(0.47, 0.47, 0.04, 26), "#a8693a", h, 0, 0.21, 0);
        brim.scale.z = 0.86;
        this.part(new THREE.CylinderGeometry(0.19, 0.24, 0.25, 20), "#a8693a", h, 0, 0.35, 0);
        this.part(new THREE.CylinderGeometry(0.235, 0.245, 0.07, 20), app.accent, h, 0, 0.27, 0, false);
        break;
      }
      case "propeller": {
        this.part(dome(0.33), app.accent, h, 0, 0.055, 0);
        this.part(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 6), "#353a55", h, 0, 0.43, 0, false);
        const spin = new THREE.Group();
        spin.position.y = 0.5;
        for (const s of [-1, 1]) {
          this.part(new RoundedBoxGeometry(0.24, 0.025, 0.09, 2, 0.01), s > 0 ? "#ff5a5f" : "#3aa7ff", spin, s * 0.13, 0, 0, false);
        }
        h.add(spin);
        this.spinner = spin;
        break;
      }
      case "halo":
        this.part(new THREE.TorusGeometry(0.21, 0.035, 8, 30), "#ffe66d", h, 0, 0.52, 0, false, 2).rotation.x = Math.PI / 2;
        break;
    }
  }

  private buildBack(app: Appearance, dark: string) {
    const t = this.torso;
    switch (app.back) {
      case "pack":
        this.part(new RoundedBoxGeometry(0.42, 0.46, 0.24, 3, 0.1), app.accent, t, 0, 0.4, 0.36);
        this.part(new RoundedBoxGeometry(0.3, 0.16, 0.08, 2, 0.035), dark, t, 0, 0.3, 0.5, false);
        break;
      case "jetpack":
        for (const s of [-1, 1]) {
          this.part(new THREE.CapsuleGeometry(0.12, 0.3, 5, 12), "#cfd6e4", t, s * 0.14, 0.42, 0.37);
          this.part(new THREE.CylinderGeometry(0.06, 0.09, 0.1, 10), dark, t, s * 0.14, 0.12, 0.37, false);
          const flame = this.part(new THREE.ConeGeometry(0.07, 0.34, 10), "#ffa02e", t, s * 0.14, -0.1, 0.37, false, 2.5);
          flame.rotation.x = Math.PI;
          this.flames.push(flame);
        }
        break;
      case "wings":
        for (const s of [-1, 1]) {
          const wing = new THREE.Group();
          wing.position.set(s * 0.1, 0.48, 0.3);
          [[0.27, 0.13, 0.09], [0.24, 0.02, -0.2], [0.18, -0.09, -0.5]].forEach(([x, y, rot]) => {
            const f = this.part(new THREE.SphereGeometry(0.22, 14, 8), "#ffffff", wing, s * x, y, 0.02);
            f.scale.set(1.15, 0.32, 0.12);
            f.rotation.z = s * (rot + 0.3);
          });
          t.add(wing);
          this.wings.push(wing);
        }
        break;
      case "cape": {
        const cape = new THREE.Group();
        cape.position.set(0, 0.62, 0.3);
        const geo = new THREE.BoxGeometry(0.62, 0.85, 0.03);
        geo.translate(0, -0.42, 0);
        this.part(geo, app.accent, cape, 0, 0, 0, false);
        t.add(cape);
        this.cape = cape;
        break;
      }
    }
  }

  setWeapon(id: number) {
    if (id === this.weaponId) return;
    this.weaponId = id;
    this.holder.clear();
    let model = this.models.get(id);
    if (!model) {
      model = buildWeapon(id, (color, emissive) => this.material(color, emissive), this.gunSkin);
      model.group.scale.setScalar(1.15);
      this.models.set(id, model);
    }
    this.holder.add(model.group);
  }

  muzzleWorld(out = new THREE.Vector3()) {
    const model = this.models.get(this.weaponId)!;
    this.group.updateWorldMatrix(true, true);
    return out.copy(model.muzzle).applyMatrix4(model.group.matrixWorld);
  }

  fire() {
    this.recoil = 1;
  }

  flash() {
    this.flashT = 1;
  }

  update(dt: number, st: CharacterState) {
    this.time += dt;
    this.setWeapon(st.weapon);
    if (!st.alive) {
      // Tip over backwards, then vanish.
      this.deathT += dt;
      const k = Math.min(1, this.deathT * 2.6);
      this.body.rotation.x = (1 - (1 - k) ** 3) * (Math.PI / 2);
      this.body.position.y = Math.sin(k * Math.PI) * 0.5 + k * 0.2;
      this.body.visible = this.deathT < 1.7;
      this.shield.visible = this.aura.visible = false;
      return;
    }
    if (this.deathT > 0) {
      this.deathT = 0;
      this.popT = 0;
      this.body.rotation.x = 0;
      this.body.position.y = 0;
      this.body.visible = true;
    }

    const moving = Math.min(1, st.speed / 7);
    this.amp += (moving - this.amp) * Math.min(1, dt * 10);
    this.phase += st.speed * dt * 1.7;
    const swing = Math.sin(this.phase) * 0.95 * this.amp;
    const k = Math.min(1, dt * 14);
    const targets = st.ground ? [swing, -swing] : [0.85, -0.4];
    this.legs.forEach((leg, i) => {
      leg.rotation.x += (targets[i] - leg.rotation.x) * k;
    });

    this.hips.position.y = 0.72 + Math.abs(Math.cos(this.phase)) * 0.07 * this.amp + Math.sin(this.time * 2.2) * 0.012;
    this.torso.rotation.x = -0.13 * this.amp + st.pitch * 0.12;
    this.torso.rotation.y = Math.sin(this.phase) * 0.09 * this.amp;
    this.head.rotation.x = st.pitch * 0.55;
    this.head.rotation.z = Math.sin(this.phase) * 0.04 * this.amp;

    this.recoil *= Math.exp(-dt * 14);
    const aim = st.pitch * 0.88;
    this.holder.rotation.x = aim + this.recoil * 0.22;
    this.holder.position.set(0.2, 0.36 + st.pitch * 0.12 + Math.sin(this.phase * 2) * 0.012 * this.amp, -0.42 + this.recoil * 0.1);
    this.arms[0].rotation.set(1.2 + aim, 0, 0.62);
    this.arms[1].rotation.set(1.12 + aim - this.recoil * 0.2, 0, -0.24);

    if (!this.wasGround && st.ground) this.squash = 1;
    this.wasGround = st.ground;
    this.squash *= Math.exp(-dt * 9);
    this.popT = Math.min(1, this.popT + dt * 3);
    const pop = this.popT < 1 ? 1 + Math.sin(this.popT * Math.PI * 2.5) * 0.25 * (1 - this.popT) - (1 - this.popT) ** 3 : 1;
    this.body.scale.set(pop * (1 + 0.13 * this.squash), pop * (1 - 0.18 * this.squash), pop * (1 + 0.13 * this.squash));

    this.flashT = Math.max(0, this.flashT - dt * 6);
    for (const m of this.materials.values()) {
      if (m.userData.glow) continue;
      m.emissive.setRGB(this.flashT * 0.8, this.flashT * 0.25, this.flashT * 0.2);
    }

    if (this.spinner) this.spinner.rotation.y += dt * (st.ground ? 7 + st.speed * 2 : 30);
    this.wings.forEach((w, i) => {
      w.rotation.y = (i ? 1 : -1) * Math.sin(this.time * (st.ground ? 3 : 16)) * (st.ground ? 0.18 : 0.6);
    });
    if (this.cape) this.cape.rotation.x = -(0.08 + this.amp * 0.85 + (st.ground ? 0 : 0.6) + Math.sin(this.time * 9) * 0.07 * this.amp);
    for (const flame of this.flames) {
      flame.visible = !st.ground;
      flame.scale.y = 0.8 + Math.random() * 0.5;
    }

    this.shield.visible = st.protected;
    if (st.protected) this.shield.material.opacity = 0.14 + Math.sin(this.time * 12) * 0.07;
    this.aura.visible = st.boosted;
    this.aura.position.y = 0.3 + ((this.time * 1.2) % 1.2);
  }

  dispose() {
    this.group.removeFromParent();
    const geometries = new Set<THREE.BufferGeometry>();
    const collect = (o: THREE.Object3D) => o.traverse((c) => {
      if (c instanceof THREE.Mesh) geometries.add(c.geometry);
    });
    collect(this.group);
    for (const model of this.models.values()) collect(model.group);
    geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.outline.dispose();
    this.shield.material.dispose();
    (this.aura.material as THREE.Material).dispose();
  }
}

/** Floating name label, with a health bar for team mates. */
export class NameTag {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement("canvas");
  private readonly texture: THREE.CanvasTexture;
  private key = "";

  constructor() {
    this.canvas.width = 320;
    this.canvas.height = 80;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthWrite: false, fog: false }));
    this.sprite.scale.set(1.7, 0.425, 1);
    this.sprite.position.y = 2.35;
  }

  set(name: string, color: string, health: number | null) {
    const key = `${name}|${color}|${health}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.canvas.getContext("2d")!;
    g.clearRect(0, 0, 320, 80);
    g.font = "34px 'Lilita One', sans-serif";
    g.textAlign = "center";
    g.lineJoin = "round";
    g.lineWidth = 8;
    g.strokeStyle = "rgba(15,12,35,0.9)";
    g.strokeText(name, 160, 40);
    g.fillStyle = color;
    g.fillText(name, 160, 40);
    if (health !== null) {
      g.fillStyle = "rgba(15,12,35,0.85)";
      g.fillRect(80, 54, 160, 14);
      g.fillStyle = health > 50 ? "#4ade80" : health > 25 ? "#facc15" : "#f87171";
      g.fillRect(83, 57, 154 * Math.max(0, health / 100), 8);
    }
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.sprite.removeFromParent();
    this.sprite.material.dispose();
    this.texture.dispose();
  }
}
