"use client";

import { useEffect, useState } from "react";
import { api } from "@/game/client/api";
import { DIFFICULTIES, MAP_IDS, MODES, MODE_IDS } from "@/game/shared/config";
import { getMap } from "@/game/shared/maps";
import type { Difficulty, MapId, ModeId, RoomSummary } from "@/game/shared/types";

const MAP_ART: Record<MapId, string> = {
  meadows: "from-[#6fd0ff] via-[#8fdc5a] to-[#3f8f34]",
  outpost: "from-[#6a6fd0] via-[#ffb677] to-[#c9844a]",
  frost: "from-[#24477a] via-[#b9d3f2] to-[#eef5ff]",
};
const MAP_ICON: Record<MapId, string> = { meadows: "🌳", outpost: "🌵", frost: "❄️" };

export default function PlayPanel({
  busy, join, onPreview, onQuickPlay,
}: {
  busy: boolean;
  join: (body: Record<string, unknown>) => Promise<void>;
  onPreview: (map: MapId) => void;
  onQuickPlay: (settings: { mode: ModeId; map: MapId; bots: number; difficulty: Difficulty }) => void;
}) {
  const [code, setCode] = useState("");
  const [view, setView] = useState<"create" | "browse">("create");
  const [mode, setMode] = useState<ModeId>("ffa");
  const [map, setMap] = useState<MapId>("meadows");
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [botFill, setBotFill] = useState(6);
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [isPrivate, setPrivate] = useState(true);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [online, setOnline] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<{ rooms: RoomSummary[]; online: number }>("/api/rooms").then(
        (d) => {
          if (!alive) return;
          setRooms(d.rooms);
          setOnline(d.online);
        },
        () => {},
      );
    void load();
    const timer = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-baseline justify-between">
          <p className="label">Quick Play</p>
          <p className="text-xs font-extrabold text-[#6eea8e]">● {online} playing now</p>
        </div>
        <button
          className="btn btn-sun w-full py-4 text-3xl"
          onClick={() => onQuickPlay({ mode, map, bots: botFill, difficulty })}
        >
          ▶ QUICK PLAY
        </button>
        <p className="mt-1 text-xs font-bold text-white/55">
          Starts at once against {Math.max(0, botFill - 1)} {botFill === 2 ? "bot" : "bots"}: offline in this tab,
          no sign-in and no room code. It uses the mode, map, bots and difficulty chosen below.
        </p>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void join({ action: "join", code });
        }}
      >
        <input
          className="field font-mono tracking-[0.3em] uppercase"
          placeholder="ROOM CODE"
          aria-label="Room code"
          maxLength={5}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button className="btn btn-sky shrink-0" disabled={busy || code.length < 5}>
          Join room
        </button>
      </form>

      <div className="flex gap-2 border-b-2 border-white/10 pb-2">
        <button className={`chip ${view === "create" ? "chip-on" : ""}`} onClick={() => setView("create")}>
          Create a room
        </button>
        <button className={`chip ${view === "browse" ? "chip-on" : ""}`} onClick={() => setView("browse")}>
          Open rooms ({rooms.length})
        </button>
      </div>

      {view === "browse" ? (
        <ul className="space-y-2">
          {!rooms.length && (
            <li className="rounded-2xl bg-black/25 p-4 text-sm font-bold text-white/65">
              No open rooms yet. Quick Play will start one for you.
            </li>
          )}
          {rooms.map((r) => (
            <li key={r.code} className="flex items-center gap-3 rounded-2xl bg-black/25 p-3">
              <span className="text-2xl">{MODES[r.mode].icon}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display">{r.name}</p>
                <p className="text-xs font-bold text-white/60">
                  {MODES[r.mode].name} · {getMap(r.map).name} · {r.humans}/{r.maxPlayers} players
                  {r.bots ? ` + ${r.bots} bots` : ""}
                </p>
              </div>
              <button
                className="btn btn-leaf text-sm"
                disabled={busy || r.humans >= r.maxPlayers}
                onClick={() => join({ action: "join", code: r.code })}
              >
                Join
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="label">Game mode</p>
            <div className="grid grid-cols-2 gap-2">
              {MODE_IDS.map((id) => (
                <button key={id} className={`chip text-left ${mode === id ? "chip-on" : ""}`} onClick={() => setMode(id)}>
                  <span className="block font-display text-base">
                    {MODES[id].icon} {MODES[id].name}
                  </span>
                  <span className="block text-xs font-bold text-white/55 normal-case">{MODES[id].desc}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Map</p>
            <div className="grid grid-cols-3 gap-2">
              {MAP_IDS.map((id) => (
                <button
                  key={id}
                  onClick={() => {
                    setMap(id);
                    onPreview(id);
                  }}
                  className={`cursor-pointer overflow-hidden rounded-2xl border-4 bg-gradient-to-b text-left ${MAP_ART[id]} ${map === id ? "border-sun" : "border-transparent"}`}
                >
                  <span className="block pt-2 text-center text-3xl">{MAP_ICON[id]}</span>
                  <span className="outlined block px-2 pb-1 text-center font-display text-sm">{getMap(id).name}</span>
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs font-bold text-white/55">{getMap(map).tagline}</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <span className="label block">Max players: {maxPlayers}</span>
              <input
                type="range" min={2} max={16} value={maxPlayers} className="w-full accent-[#ffd23f]"
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setMaxPlayers(n);
                  setBotFill((b) => Math.min(b, n));
                }}
              />
            </label>
            <label className="block">
              <span className="label block">Fill with bots to: {botFill || "off"}</span>
              <input
                type="range" min={0} max={maxPlayers} value={botFill} className="w-full accent-[#ffd23f]"
                onChange={(e) => setBotFill(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="label mb-0">Bots</span>
            {DIFFICULTIES.map((d) => (
              <button key={d} className={`chip ${difficulty === d ? "chip-on" : ""}`} onClick={() => setDifficulty(d)}>
                {d}
              </button>
            ))}
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm font-extrabold">
              <input type="checkbox" className="size-4 accent-[#ffd23f]" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
              Private room
            </label>
          </div>
          <button
            className="btn btn-leaf w-full py-3 text-xl"
            disabled={busy}
            onClick={() =>
              join({ action: "create", settings: { mode, map, maxPlayers, botFill, difficulty, isPrivate } })
            }
          >
            Create {isPrivate ? "private" : "public"} room
          </button>
        </div>
      )}
    </div>
  );
}
