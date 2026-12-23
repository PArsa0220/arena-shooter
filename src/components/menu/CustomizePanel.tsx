"use client";

import { useEffect, useRef, useState } from "react";
import { api, type Profile } from "@/game/client/api";
import { BACKS, FACES, GUN_SKINS, GUN_SKIN_IDS, HATS, SKIN_COLORS, SUIT_COLORS, randomAppearance } from "@/game/shared/config";
import type { Appearance } from "@/game/shared/types";

export default function CustomizePanel({
  profile, onDraft, onSaved,
}: {
  profile: Profile;
  onDraft: (a: Appearance | null) => void;
  onSaved: (p: Profile) => void;
}) {
  const [app, setApp] = useState(profile.appearance);
  const [name, setName] = useState(profile.name);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => onDraft(null), [onDraft]);

  const save = async (changes: { name?: string; appearance?: Appearance }) => {
    setStatus("Saving…");
    try {
      const { profile: saved } = await api<{ profile: Profile }>("/api/profile", "PATCH", changes);
      onSaved(saved);
      setStatus("Saved ✓");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save.");
    }
  };

  const change = (patch: Partial<Appearance>) => {
    const next = { ...app, ...patch };
    setApp(next);
    onDraft(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save({ appearance: next }), 400);
  };

  const swatches = (key: "suit" | "accent" | "skin", colors: string[]) => (
    <div className="flex flex-wrap gap-2">
      {colors.map((c) => (
        <button
          key={c}
          aria-label={`${key} color ${c}`}
          aria-pressed={app[key] === c}
          onClick={() => change({ [key]: c })}
          className={`size-9 cursor-pointer rounded-xl border-4 transition hover:scale-110 ${app[key] === c ? "border-white" : "border-black/30"}`}
          style={{ background: c }}
        />
      ))}
    </div>
  );

  const chips = <K extends "hat" | "face" | "back">(key: K, options: Appearance[K][]) => (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o} className={`chip ${app[key] === o ? "chip-on" : ""}`} onClick={() => change({ [key]: o })}>
          {o}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ name });
        }}
      >
        <input className="field" aria-label="Player name" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn btn-leaf shrink-0" disabled={name.trim().length < 2 || name === profile.name}>
          Rename
        </button>
      </form>
      <div>
        <p className="label">Suit (team modes use team colors)</p>
        {swatches("suit", SUIT_COLORS)}
      </div>
      <div>
        <p className="label">Accent</p>
        {swatches("accent", SUIT_COLORS)}
      </div>
      <div>
        <p className="label">Skin</p>
        {swatches("skin", SKIN_COLORS)}
      </div>
      <div>
        <p className="label">Gun skin</p>
        <div className="flex flex-wrap gap-2">
          {GUN_SKIN_IDS.map((id) => {
            const { name: label, colors } = GUN_SKINS[id];
            const on = (app.gunSkin ?? "classic") === id;
            return (
              <button key={id} aria-pressed={on} className={`chip flex items-center gap-2 ${on ? "chip-on" : ""}`} onClick={() => change({ gunSkin: id })}>
                <span
                  aria-hidden
                  className="size-4 rounded-full border-2 border-black/30"
                  style={{
                    background: colors
                      ? `linear-gradient(135deg, ${colors.body} 50%, ${colors.trim} 50%)`
                      : "conic-gradient(#ffc933, #35b6ff, #5ee27a, #ff4f6d, #ffc933)",
                  }}
                />
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="label">Headgear</p>
        {chips("hat", HATS)}
      </div>
      <div>
        <p className="label">Face</p>
        {chips("face", FACES)}
      </div>
      <div>
        <p className="label">Back</p>
        {chips("back", BACKS)}
      </div>
      <div className="flex items-center gap-3">
        <button className="btn btn-sky" onClick={() => change(randomAppearance())}>
          🎲 Surprise me
        </button>
        <span className="text-sm font-extrabold text-white/65" role="status">{status}</span>
      </div>
      <p className="text-xs font-bold text-white/45">Drag the scene to spin your character.</p>
    </div>
  );
}
