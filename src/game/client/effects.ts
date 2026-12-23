import * as THREE from "three";

interface BurstOptions {
  color: string | string[];
  count: number;
  speed: number;
  life: number;
  size: number;
  endSize?: number;
  gravity?: number;
  drag?: number;
  up?: number;
  alpha?: number;
  additive?: boolean;
}

/** Fixed size GPU particle pool. */
class Particles {
  readonly points: THREE.Points;
  readonly scale = { value: 600 };
  private readonly position: Float32Array;
  private readonly rgba: Float32Array;
  private readonly size: Float32Array;
  private readonly data: Float32Array; // vx, vy, vz, age, life, size0, size1, gravity, drag, alpha
  private cursor = 0;

  constructor(private readonly capacity: number, additive: boolean) {
    this.position = new Float32Array(capacity * 3);
    this.rgba = new Float32Array(capacity * 4);
    this.size = new Float32Array(capacity);
    this.data = new Float32Array(capacity * 10);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("rgba", new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { scale: this.scale },
        vertexShader: `
          attribute float size;
          attribute vec4 rgba;
          uniform float scale;
          varying vec4 vColor;
          void main() {
            vColor = rgba;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = min(220.0, size * scale / max(0.1, -mv.z));
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying vec4 vColor;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            gl_FragColor = vec4(vColor.rgb, vColor.a * smoothstep(0.5, 0.25, d));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    );
    this.points.frustumCulled = false;
  }

  spawn(p: THREE.Vector3Like, v: number[], color: THREE.Color, life: number, size0: number, size1: number, gravity: number, drag: number, alpha: number) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.position.set([p.x, p.y, p.z], i * 3);
    this.rgba.set([color.r, color.g, color.b, alpha], i * 4);
    this.size[i] = size0;
    this.data.set([v[0], v[1], v[2], 0, life, size0, size1, gravity, drag, alpha], i * 10);
  }

  update(dt: number) {
    const d = this.data;
    for (let i = 0; i < this.capacity; i++) {
      const o = i * 10;
      const life = d[o + 4];
      if (!life) continue;
      const age = (d[o + 3] += dt);
      if (age >= life) {
        d[o + 4] = 0;
        this.size[i] = 0;
        continue;
      }
      const k = age / life;
      const drag = Math.max(0, 1 - d[o + 8] * dt);
      d[o] *= drag;
      d[o + 1] = d[o + 1] * drag - d[o + 7] * dt;
      d[o + 2] *= drag;
      const p = i * 3;
      this.position[p] += d[o] * dt;
      this.position[p + 1] = Math.max(0.02, this.position[p + 1] + d[o + 1] * dt);
      this.position[p + 2] += d[o + 2] * dt;
      this.size[i] = d[o + 5] + (d[o + 6] - d[o + 5]) * k;
      this.rgba[i * 4 + 3] = d[o + 9] * (1 - k * k);
    }
    for (const name of ["position", "rgba", "size"]) this.points.geometry.getAttribute(name).needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

interface Fx {
  mesh: THREE.Object3D;
  age: number;
  life: number;
  update(k: number, dt: number): void;
  dispose(): void;
}

interface Rocket {
  mesh: THREE.Group;
  velocity: THREE.Vector3;
  age: number;
  trail: number;
}

export class Effects {
  private readonly root = new THREE.Group();
  private readonly glow: Particles;
  private readonly soft: Particles;
  private readonly lights: THREE.PointLight[] = [];
  private lightCursor = 0;
  private fx: Fx[] = [];
  private readonly rockets = new Map<string, Rocket>();
  private readonly tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  private readonly sphereGeo = new THREE.SphereGeometry(1, 24, 16);
  private readonly ringGeo = new THREE.RingGeometry(0.82, 1, 40);
  private readonly rocketGeo = new THREE.CapsuleGeometry(0.12, 0.3, 4, 10);
  private readonly rocketMat = new THREE.MeshStandardMaterial({ color: "#ff4f6d", emissive: "#ff7a3d", emissiveIntensity: 0.8 });
  private readonly color = new THREE.Color();

  constructor(private readonly scene: THREE.Scene, private readonly density: number) {
    this.glow = new Particles(Math.floor(2600 * Math.max(0.5, density)), true);
    this.soft = new Particles(Math.floor(1600 * Math.max(0.5, density)), false);
    this.root.add(this.glow.points, this.soft.points);
    // A fixed light pool avoids shader recompiles mid fight.
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight("#ffaa55", 0, 14, 2);
      this.lights.push(light);
      this.root.add(light);
    }
    this.tracerGeo.rotateX(Math.PI / 2);
    this.tracerGeo.translate(0, 0, 0.5);
    this.rocketGeo.rotateX(Math.PI / 2);
    scene.add(this.root);
  }

  setViewport(height: number, fov: number) {
    const scale = height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this.glow.scale.value = this.soft.scale.value = scale;
  }

  burst(at: THREE.Vector3Like, o: BurstOptions) {
    const system = o.additive === false ? this.soft : this.glow;
    const count = Math.max(1, Math.round(o.count * this.density));
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const y = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - y * y);
      const s = o.speed * (0.35 + Math.random() * 0.65);
      const c = Array.isArray(o.color) ? o.color[Math.floor(Math.random() * o.color.length)] : o.color;
      system.spawn(
        at, [Math.cos(theta) * r * s, y * s + (o.up ?? 0), Math.sin(theta) * r * s], this.color.set(c),
        o.life * (0.6 + Math.random() * 0.6), o.size * (0.7 + Math.random() * 0.6), o.endSize ?? o.size * 0.2,
        o.gravity ?? 0, o.drag ?? 1, o.alpha ?? 1,
      );
    }
  }

  private light(at: THREE.Vector3Like, color: string, intensity: number, life: number) {
    const light = this.lights[this.lightCursor++ % this.lights.length];
    light.position.set(at.x, at.y + 0.3, at.z);
    light.color.set(color);
    this.fx.push({
      mesh: new THREE.Object3D(), age: 0, life,
      update: (k) => {
        light.intensity = intensity * (1 - k);
      },
      dispose: () => {},
    });
  }

  private additive(color: string, opacity: number) {
    return new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
  }

  private push(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, life: number, update: (k: number) => void) {
    this.root.add(mesh);
    this.fx.push({ mesh, age: 0, life, update, dispose: () => mesh.material.dispose() });
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color: string, width: number, life: number) {
    const length = from.distanceTo(to);
    if (length < 0.5) return;
    const mesh = new THREE.Mesh(this.tracerGeo, this.additive(color, 0.95));
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(width, width, length);
    this.push(mesh, life, (k) => {
      mesh.material.opacity = 0.95 * (1 - k);
      mesh.scale.x = mesh.scale.y = width * (1 - k * 0.6);
    });
  }

  muzzleFlash(at: THREE.Vector3, color: string) {
    this.burst(at, { color: [color, "#ffffff"], count: 7, speed: 2.2, life: 0.09, size: 0.2 });
    this.light(at, color, 8, 0.07);
  }

  impact(at: THREE.Vector3, onPlayer: boolean, color: string) {
    if (onPlayer) {
      this.burst(at, { color: ["#ffffff", "#ffe066", "#ff7ab8"], count: 14, speed: 4.5, life: 0.35, size: 0.16, gravity: 6 });
      return;
    }
    this.burst(at, { color: [color, "#ffffff"], count: 7, speed: 4, life: 0.22, size: 0.1, gravity: 9 });
    this.burst(at, { color: "#d8c9ae", count: 4, speed: 1.1, life: 0.5, size: 0.14, endSize: 0.5, additive: false, alpha: 0.6, drag: 2 });
  }

  explosion(at: THREE.Vector3) {
    this.light(at, "#ff9d45", 60, 0.45);
    const ball = new THREE.Mesh(this.sphereGeo, this.additive("#ffb347", 0.85));
    ball.position.copy(at);
    this.push(ball, 0.34, (k) => {
      ball.scale.setScalar(0.4 + (1 - (1 - k) ** 3) * 3);
      ball.material.opacity = 0.85 * (1 - k);
    });
    this.ring(at, "#fff0b0", 6, 0.4);
    this.burst(at, { color: ["#ffdd55", "#ff8a2b", "#ff4f3d"], count: 55, speed: 10, life: 0.55, size: 0.5, drag: 3.5 });
    this.burst(at, { color: ["#ffffff", "#ffe066"], count: 26, speed: 16, life: 0.45, size: 0.14, gravity: 14 });
    this.burst(at, { color: ["#6c6878", "#8d8894", "#4f4b5c"], count: 22, speed: 3.4, life: 1.3, size: 0.8, endSize: 2, additive: false, alpha: 0.55, drag: 2.4, up: 1.4 });
  }

  ring(at: THREE.Vector3, color: string, radius = 1.6, life = 0.45) {
    const ring = new THREE.Mesh(this.ringGeo, this.additive(color, 0.9));
    ring.position.set(at.x, at.y + 0.06, at.z);
    ring.rotation.x = -Math.PI / 2;
    this.push(ring, life, (k) => {
      ring.scale.setScalar(0.3 + k * radius);
      ring.material.opacity = 0.9 * (1 - k);
    });
  }

  /** Cartoon "pop" when somebody is knocked out. */
  confetti(at: THREE.Vector3) {
    this.burst(at, {
      color: ["#ff5a5f", "#ffd23f", "#3ddc84", "#3aa7ff", "#a66bff", "#ff70c0"],
      count: 70, speed: 6.5, life: 1.25, size: 0.17, endSize: 0.13, gravity: 11, drag: 1.4, up: 4, additive: false,
    });
    this.burst(at, { color: "#ffffff", count: 9, speed: 2.4, life: 0.4, size: 0.4, endSize: 0.9, additive: false, alpha: 0.6, drag: 3 });
  }

  damageNumber(at: THREE.Vector3, value: number, headshot: boolean) {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 80;
    const g = canvas.getContext("2d")!;
    g.font = `${headshot ? 62 : 48}px 'Lilita One', sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 9;
    g.lineJoin = "round";
    g.strokeStyle = "#1c1430";
    g.strokeText(String(value), 80, 42);
    g.fillStyle = headshot ? "#ffd23f" : "#ffffff";
    g.fillText(String(value), 80, 42);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true, fog: false, sizeAttenuation: false }));
    const start = new THREE.Vector3(at.x + (Math.random() - 0.5) * 0.5, at.y + 0.3, at.z + (Math.random() - 0.5) * 0.5);
    sprite.position.copy(start);
    sprite.renderOrder = 10;
    this.root.add(sprite);
    this.fx.push({
      mesh: sprite, age: 0, life: 0.75,
      update: (k) => {
        sprite.position.y = start.y + k * 1.1;
        const s = 0.085 * (k < 0.15 ? 0.6 + k * 4 : 1.2 - k * 0.25);
        sprite.scale.set(s, s / 2, 1);
        sprite.material.opacity = k > 0.6 ? (1 - k) / 0.4 : 1;
      },
      dispose: () => {
        map.dispose();
        sprite.material.dispose();
      },
    });
  }

  spawnRocket(key: string, origin: THREE.Vector3, velocity: THREE.Vector3) {
    if (this.rockets.has(key)) return;
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(this.rocketGeo, this.rocketMat));
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(velocity));
    this.root.add(mesh);
    this.rockets.set(key, { mesh, velocity: velocity.clone(), age: 0, trail: 0 });
  }

  removeRocket(key: string) {
    const rocket = this.rockets.get(key);
    if (!rocket) return;
    this.root.remove(rocket.mesh);
    this.rockets.delete(key);
  }

  /** `blocked` hides a rocket that has visually reached a wall before the server confirms it. */
  update(dt: number, blocked: (from: THREE.Vector3, velocity: THREE.Vector3, dt: number) => boolean) {
    for (const [key, r] of this.rockets) {
      r.age += dt;
      if (r.mesh.visible && blocked(r.mesh.position, r.velocity, dt)) r.mesh.visible = false;
      if (r.mesh.visible) {
        r.mesh.position.addScaledVector(r.velocity, dt);
        // Hide the first metre so the rocket does not fill the screen.
        r.mesh.children[0].visible = r.age > 0.04;
        r.trail += dt;
        while (r.trail > 0.012 && r.age > 0.05) {
          r.trail -= 0.012;
          this.burst(r.mesh.position, { color: ["#ffcf4d", "#ff7a2b"], count: 2, speed: 0.6, life: 0.16, size: 0.3 });
          this.burst(r.mesh.position, { color: "#d9d6e2", count: 1, speed: 0.4, life: 0.7, size: 0.22, endSize: 0.65, additive: false, alpha: 0.5 });
        }
      }
      if (r.age > 4.2) this.removeRocket(key);
    }
    this.fx = this.fx.filter((f) => {
      f.age += dt;
      f.update(Math.min(1, f.age / f.life), dt);
      if (f.age < f.life) return true;
      this.root.remove(f.mesh);
      f.dispose();
      return false;
    });
    this.glow.update(dt);
    this.soft.update(dt);
  }

  clear() {
    for (const key of [...this.rockets.keys()]) this.removeRocket(key);
  }

  dispose() {
    this.clear();
    for (const f of this.fx) f.dispose();
    this.fx = [];
    this.scene.remove(this.root);
    this.glow.dispose();
    this.soft.dispose();
    for (const g of [this.tracerGeo, this.sphereGeo, this.ringGeo, this.rocketGeo]) g.dispose();
    this.rocketMat.dispose();
  }
}
