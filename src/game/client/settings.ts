export type Quality = "low" | "medium" | "high" | "ultra";

export interface Settings {
  quality: Quality;
  sensitivity: number;
  fov: number;
  volume: number;
  invertY: boolean;
  view: "fps" | "tps";
  announcer: boolean;
  showFps: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: "high",
  sensitivity: 1,
  fov: 100,
  volume: 0.6,
  invertY: false,
  view: "fps",
  announcer: true,
  showFps: false,
};

export interface QualityPreset {
  pixelRatio: number;
  shadows: number;
  bloom: boolean;
  msaa: number;
  grass: number;
  outlines: boolean;
  particles: number;
}

export const QUALITY: Record<Quality, QualityPreset> = {
  low: { pixelRatio: 0.75, shadows: 0, bloom: false, msaa: 0, grass: 2500, outlines: false, particles: 0.4 },
  medium: { pixelRatio: 1, shadows: 1024, bloom: false, msaa: 2, grass: 8000, outlines: true, particles: 0.7 },
  high: { pixelRatio: 1.5, shadows: 2048, bloom: true, msaa: 4, grass: 17000, outlines: true, particles: 1 },
  ultra: { pixelRatio: 2, shadows: 4096, bloom: true, msaa: 4, grass: 30000, outlines: true, particles: 1.4 },
};

const KEY = "crateclash.settings";

export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable in restricted frames.
  }
}
