"use client";

import type { Quality, Settings } from "@/game/client/settings";

const CONTROLS = [
  ["W A S D", "Move"], ["Shift", "Run"], ["Space", "Jump"], ["Mouse", "Aim"], ["Left click", "Shoot"],
  ["Right click", "Zoom"], ["1–5 / Wheel", "Weapons"], ["Q", "Last weapon"], ["R", "Reload"],
  ["V", "First / third person"], ["Tab", "Scoreboard"], ["Enter", "Chat"], ["Esc", "Menu"],
];

export default function SettingsPanel({
  settings, onChange, compact = false,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  compact?: boolean;
}) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });
  const slider = (label: string, key: "sensitivity" | "fov" | "volume", min: number, max: number, step: number, shown: string) => (
    <label className="block">
      <span className="label block">
        {label}: {shown}
      </span>
      <input
        type="range" min={min} max={max} step={step} value={settings[key]} className="w-full accent-[#ffd23f]"
        onChange={(e) => set(key, Number(e.target.value))}
      />
    </label>
  );
  const toggle = (label: string, key: "invertY" | "announcer" | "showFps") => (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-extrabold">
      <input type="checkbox" className="size-4 accent-[#ffd23f]" checked={settings[key]} onChange={(e) => set(key, e.target.checked)} />
      {label}
    </label>
  );

  return (
    <div className="space-y-4">
      {!compact && (
        <div>
          <p className="label">Graphics quality</p>
          <div className="flex flex-wrap gap-2">
            {(["low", "medium", "high", "ultra"] as Quality[]).map((q) => (
              <button key={q} className={`chip ${settings.quality === q ? "chip-on" : ""}`} onClick={() => set("quality", q)}>
                {q}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs font-bold text-white/55">
            High and Ultra add bloom, sharper shadows, outlines and denser grass. Choose Low on older PCs.
          </p>
        </div>
      )}
      <div>
        <p className="label">Camera</p>
        <div className="flex gap-2">
          {(["fps", "tps"] as const).map((v) => (
            <button key={v} className={`chip ${settings.view === v ? "chip-on" : ""}`} onClick={() => set("view", v)}>
              {v === "fps" ? "First person" : "Third person"}
            </button>
          ))}
        </div>
      </div>
      {slider("Mouse sensitivity", "sensitivity", 0.2, 3, 0.05, settings.sensitivity.toFixed(2))}
      {slider("Field of view", "fov", 80, 120, 1, `${settings.fov}°`)}
      {slider("Volume", "volume", 0, 1, 0.05, `${Math.round(settings.volume * 100)}%`)}
      <div className="flex flex-wrap gap-4">
        {toggle("Invert vertical look", "invertY")}
        {toggle("Voice announcer", "announcer")}
        {toggle("Show FPS and ping", "showFps")}
      </div>
      {!compact && (
        <div>
          <p className="label">Controls</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {CONTROLS.map(([key, action]) => (
              <div key={key} className="flex justify-between border-b border-white/10 py-1">
                <dt className="font-mono font-bold text-sun">{key}</dt>
                <dd className="font-bold text-white/75">{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
