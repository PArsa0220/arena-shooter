import * as THREE from "three";
import { mulberry32 } from "@/game/shared/sim";

/** All textures are painted at runtime, so the game ships without any asset downloads. */
type Painter = (g: CanvasRenderingContext2D, size: number, rand: () => number) => void;

const cache = new Map<string, THREE.CanvasTexture>();

function paint(name: string, size: number, painter: Painter) {
  let texture = cache.get(name);
  if (texture) return texture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  painter(canvas.getContext("2d")!, size, mulberry32(name.length * 977 + name.charCodeAt(0)));
  texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  cache.set(name, texture);
  return texture;
}

const gray = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;

function speckle(g: CanvasRenderingContext2D, size: number, rand: () => number, count: number, tones: string[], r = 3) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = tones[Math.floor(rand() * tones.length)];
    g.beginPath();
    g.arc(rand() * size, rand() * size, 0.5 + rand() * r, 0, Math.PI * 2);
    g.fill();
  }
}

function masonry(g: CanvasRenderingContext2D, size: number, rand: () => number, rows: number, cols: number, mortar: string, tone: () => string) {
  g.fillStyle = mortar;
  g.fillRect(0, 0, size, size);
  const h = size / rows;
  const w = size / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = -1; c <= cols; c++) {
      const x = c * w + (r % 2) * (w / 2);
      g.fillStyle = tone();
      g.beginPath();
      g.roundRect(x + 3, r * h + 3, w - 6, h - 6, 7);
      g.fill();
      g.fillStyle = gray(255, 0.16);
      g.fillRect(x + 7, r * h + 6, w - 14, 4);
      g.fillStyle = gray(0, 0.14);
      g.fillRect(x + 7, r * h + h - 10, w - 14, 4);
    }
  }
  speckle(g, size, rand, 160, [gray(0, 0.08), gray(255, 0.1)], 2);
}

function planks(g: CanvasRenderingContext2D, size: number, rand: () => number, count: number, base: [number, number, number]) {
  const h = size / count;
  for (let i = 0; i < count; i++) {
    const k = 0.88 + rand() * 0.2;
    g.fillStyle = `rgb(${base[0] * k},${base[1] * k},${base[2] * k})`;
    g.fillRect(0, i * h, size, h);
    g.strokeStyle = gray(0, 0.14);
    g.lineWidth = 1.5;
    for (let j = 0; j < 5; j++) {
      const y = i * h + 5 + rand() * (h - 10);
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(size * 0.3, y + rand() * 8 - 4, size * 0.6, y + rand() * 8 - 4, size, y);
      g.stroke();
    }
    g.fillStyle = gray(0, 0.38);
    g.fillRect(0, i * h, size, 3);
    g.fillStyle = gray(255, 0.18);
    g.fillRect(0, i * h + 3, size, 2);
  }
}

const painters: Record<string, Painter> = {
  crate: (g, s, rand) => {
    planks(g, s, rand, 5, [222, 156, 82]);
    const frame = (x: number, y: number, w: number, h: number) => {
      g.fillStyle = "#a9672f";
      g.fillRect(x, y, w, h);
      g.fillStyle = gray(255, 0.2);
      g.fillRect(x, y, w, 3);
      g.fillStyle = gray(0, 0.3);
      g.fillRect(x, y + h - 3, w, 3);
    };
    g.save();
    g.translate(s / 2, s / 2);
    g.rotate(-Math.PI / 4);
    frame(-s * 0.62, -s * 0.07, s * 1.24, s * 0.14);
    g.restore();
    const b = s * 0.13;
    frame(0, 0, s, b);
    frame(0, s - b, s, b);
    frame(0, b, b, s - b * 2);
    frame(s - b, b, b, s - b * 2);
    g.fillStyle = "#4a3424";
    for (const x of [b / 2, s - b / 2]) {
      for (const y of [b / 2, s - b / 2]) {
        g.beginPath();
        g.arc(x, y, 6, 0, Math.PI * 2);
        g.fill();
      }
    }
  },
  wood: (g, s, rand) => planks(g, s, rand, 6, [238, 232, 224]),
  log: (g, s, rand) => {
    for (let i = 0; i < 6; i++) {
      const h = s / 6;
      const grad = g.createLinearGradient(0, i * h, 0, (i + 1) * h);
      grad.addColorStop(0, gray(120));
      grad.addColorStop(0.35, gray(248));
      grad.addColorStop(1, gray(130));
      g.fillStyle = grad;
      g.fillRect(0, i * h, s, h);
    }
    speckle(g, s, rand, 120, [gray(0, 0.2), gray(255, 0.15)], 3);
  },
  plaster: (g, s, rand) => {
    g.fillStyle = gray(240);
    g.fillRect(0, 0, s, s);
    speckle(g, s, rand, 900, [gray(255, 0.3), gray(190, 0.18)], 4);
  },
  brick: (g, s, rand) =>
    masonry(g, s, rand, 8, 4, "#e6cdb4", () => `hsl(${8 + rand() * 12},${55 + rand() * 12}%,${47 + rand() * 12}%)`),
  stone: (g, s, rand) => masonry(g, s, rand, 5, 3, gray(120), () => gray(195 + rand() * 50)),
  sandstone: (g, s, rand) => masonry(g, s, rand, 6, 3, gray(170), () => gray(222 + rand() * 30)),
  metal: (g, s, rand) => {
    for (let x = 0; x < s; x += 32) {
      const grad = g.createLinearGradient(x, 0, x + 32, 0);
      grad.addColorStop(0, gray(150));
      grad.addColorStop(0.5, gray(250));
      grad.addColorStop(1, gray(160));
      g.fillStyle = grad;
      g.fillRect(x, 0, 32, s);
    }
    g.fillStyle = gray(70, 0.5);
    g.fillRect(0, 0, s, 8);
    g.fillRect(0, s - 8, s, 8);
    speckle(g, s, rand, 60, [gray(60, 0.25)], 2);
  },
  snow: (g, s, rand) => {
    g.fillStyle = gray(246);
    g.fillRect(0, 0, s, s);
    speckle(g, s, rand, 500, [gray(255, 0.8), "rgba(170,195,235,0.25)"], 4);
  },
  ice: (g, s, rand) => {
    const grad = g.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, "#d8f6ff");
    grad.addColorStop(0.5, "#8fd6f5");
    grad.addColorStop(1, "#c5efff");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = gray(255, 0.75);
    for (let i = 0; i < 14; i++) {
      g.lineWidth = 0.5 + rand() * 2;
      let x = rand() * s;
      let y = rand() * s;
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 3; j++) g.lineTo((x += rand() * 60 - 30), (y += rand() * 60 - 30));
      g.stroke();
    }
  },
  hedge: (g, s, rand) => {
    g.fillStyle = "#3d8a32";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `hsl(${92 + rand() * 28},${48 + rand() * 20}%,${28 + rand() * 30}%)`;
      g.beginPath();
      g.ellipse(rand() * s, rand() * s, 9, 5, rand() * 3.14, 0, Math.PI * 2);
      g.fill();
    }
  },
  hay: (g, s, rand) => {
    g.fillStyle = gray(225);
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 700; i++) {
      g.strokeStyle = rand() < 0.5 ? gray(150, 0.6) : gray(255, 0.8);
      g.lineWidth = 2;
      const x = rand() * s;
      const y = rand() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 14 + rand() * 18, y + rand() * 8 - 4);
      g.stroke();
    }
    g.fillStyle = "rgba(120,60,20,0.55)";
    g.fillRect(s * 0.2, 0, 8, s);
    g.fillRect(s * 0.76, 0, 8, s);
  },
  shingle: (g, s, rand) => {
    g.fillStyle = gray(180);
    g.fillRect(0, 0, s, s);
    const n = 8;
    const w = s / n;
    for (let r = n; r >= 0; r--) {
      for (let c = -1; c <= n; c++) {
        const x = c * w + (r % 2) * (w / 2);
        g.fillStyle = gray(200 + rand() * 55);
        g.beginPath();
        g.roundRect(x + 1, r * w - w * 0.2, w - 2, w * 1.15, [0, 0, 14, 14]);
        g.fill();
        g.strokeStyle = gray(0, 0.3);
        g.lineWidth = 2;
        g.stroke();
      }
    }
  },
  groundGrass: (g, s, rand) => {
    g.fillStyle = "#74bd45";
    g.fillRect(0, 0, s, s);
    speckle(g, s, rand, 260, ["rgba(150,214,80,0.35)", "rgba(62,135,45,0.3)"], 18);
    for (let i = 0; i < 2600; i++) {
      g.strokeStyle = rand() < 0.5 ? "rgba(166,228,88,0.65)" : "rgba(52,122,38,0.55)";
      g.lineWidth = 1.5;
      const x = rand() * s;
      const y = rand() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + rand() * 4 - 2, y - 3 - rand() * 7);
      g.stroke();
    }
  },
  groundSand: (g, s, rand) => {
    g.fillStyle = "#eabf7e";
    g.fillRect(0, 0, s, s);
    speckle(g, s, rand, 160, ["rgba(255,221,160,0.35)", "rgba(196,140,80,0.2)"], 26);
    speckle(g, s, rand, 1800, ["rgba(150,100,55,0.3)", "rgba(255,238,200,0.5)"], 1.6);
  },
  groundSnow: (g, s, rand) => {
    g.fillStyle = "#e9f1fc";
    g.fillRect(0, 0, s, s);
    speckle(g, s, rand, 180, ["rgba(255,255,255,0.55)", "rgba(165,190,230,0.2)"], 28);
    speckle(g, s, rand, 800, ["rgba(255,255,255,0.9)", "rgba(150,175,220,0.25)"], 1.8);
  },
};

export function texture(name: keyof typeof painters | string) {
  return paint(name, name.startsWith("ground") ? 512 : 256, painters[name]);
}

/** Soft edged rounded rectangle used to blend paths into the ground. */
export function pathAlpha() {
  const t = paint("pathAlpha", 256, (g, s) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, s, s);
    g.filter = "blur(14px)";
    g.fillStyle = "#fff";
    g.beginPath();
    g.roundRect(24, 24, s - 48, s - 48, 56);
    g.fill();
    g.filter = "none";
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

let gradient: THREE.DataTexture | null = null;
/** Stepped ramp that gives characters their cel shaded look. */
export function toonRamp() {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([105, 165, 235, 255]), 4, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.needsUpdate = true;
  }
  return gradient;
}
