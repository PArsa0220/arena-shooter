"use client";

import { useState } from "react";
import { api, type Friend } from "@/game/client/api";
import type { Hud } from "@/game/client/engine";
import type { Settings } from "@/game/client/settings";
import { MODES, TEAM_COLORS, TEAM_NAMES } from "@/game/shared/config";
import { getMap } from "@/game/shared/maps";
import SettingsPanel from "../menu/SettingsPanel";
import { clock } from "./HudLayer";

export function Scoreboard({ hud }: { hud: Hud }) {
  if (!hud.settings) return null;
  const mode = MODES[hud.settings.mode];
  const gun = hud.settings.mode === "gungame";
  const rows = [...hud.players].sort((a, b) =>
    mode.teams && a.team !== b.team ? a.team - b.team : gun ? b.tier - a.tier || b.kills - a.kills : b.score - a.score || b.kills - a.kills,
  );
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
      <div className="panel w-full max-w-2xl p-5">
        <p className="font-display text-2xl">
          {mode.name} <span className="text-white/55">· {getMap(hud.settings.map).name}</span>
        </p>
        <table className="mt-3 w-full text-right text-sm font-extrabold tabular-nums">
          <thead className="text-xs text-white/45 uppercase">
            <tr>
              <th className="pb-1 text-left">Player</th>
              {gun && <th>Tier</th>}
              <th>Kills</th>
              <th>Deaths</th>
              <th>Assists</th>
              <th>Score</th>
              <th>Ping</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className={`border-t border-white/10 ${p.id === hud.myId ? "bg-sun/15 text-sun" : ""}`}>
                <td className="py-1 text-left">
                  <span className="mr-2 inline-block size-3 rounded-full" style={{ background: mode.teams ? TEAM_COLORS[p.team] : p.app.suit }} />
                  {p.name}
                </td>
                {gun && <td>{p.tier + 1}</td>}
                <td>{p.kills}</td>
                <td>{p.deaths}</td>
                <td>{p.assists}</td>
                <td>{p.score}</td>
                <td className="text-white/55">{p.bot ? "BOT" : p.ping}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Results({ hud, onLeave }: { hud: Hud; onLeave: () => void }) {
  const results = hud.results!;
  const mine = hud.players.find((p) => p.id === hud.myId);
  const won = results.winnerTeam >= 0 ? mine?.team === results.winnerTeam : results.winnerId === hud.myId;
  const draw = results.winner === "Draw";
  const teams = !!hud.settings && MODES[hud.settings.mode].teams;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-ink/60 p-4">
      <div className="panel scroll max-h-full w-full max-w-xl overflow-y-auto px-6 py-4 text-center">
        <p className={`outlined-big font-display text-5xl ${won ? "text-sun" : "text-white"}`}>
          {draw ? "DRAW!" : won ? "VICTORY!" : "DEFEAT"}
        </p>
        <p className="mt-1 font-display text-xl">
          {draw ? "Evenly matched" : `${results.winner} wins the match`}
          {results.winnerTeam >= 0 && hud.match && (
            <span className="ml-2 text-white/60">
              {hud.match.scores[0]} {TEAM_NAMES[0]} · {TEAM_NAMES[1]} {hud.match.scores[1]}
            </span>
          )}
        </p>
        <table className="mt-2 w-full text-right text-sm leading-5 font-extrabold tabular-nums">
          <thead className="text-xs text-white/45 uppercase">
            <tr>
              <th className="text-left">Player</th>
              <th>Kills</th>
              <th>Deaths</th>
              <th>Score</th>
            </tr>
          </thead>
          <tbody>
            {results.rows.slice(0, 16).map((r, i) => (
              <tr key={r.id} className={`border-t border-white/10 ${r.id === hud.myId ? "bg-sun/15 text-sun" : ""}`}>
                <td className="py-px text-left">
                  <span className="mr-2 inline-block w-6">{["🥇", "🥈", "🥉"][i] ?? i + 1}</span>
                  <span style={{ color: teams ? TEAM_COLORS[r.team] : undefined }}>{r.name}</span>
                </td>
                <td>{r.kills}</td>
                <td>{r.deaths}</td>
                <td>{r.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-sm font-extrabold text-white/70">Next match in {clock(hud.match?.left ?? 0)}</p>
        {!hud.paused && <p className="text-xs font-bold text-white/45">Press Esc to free your mouse</p>}
        <button className="btn btn-ghost mt-2" onClick={onLeave}>
          Back to menu
        </button>
      </div>
    </div>
  );
}

export function PauseMenu({
  hud, settings, friends, onSettings, onResume, onLeave,
}: {
  hud: Hud;
  settings: Settings;
  friends: Friend[];
  onSettings: (s: Settings) => void;
  onResume: () => void;
  onLeave: () => void;
}) {
  const [tab, setTab] = useState<"main" | "settings" | "invite">("main");
  const [status, setStatus] = useState("");
  const link = typeof window === "undefined" ? "" : `${window.location.origin}/?room=${hud.code}`;
  // Offline matches have no room on the server, so there is nobody to invite.
  const tabs = (hud.offline ? ["main", "settings"] : ["main", "invite", "settings"]) as Array<"main" | "invite" | "settings">;

  return (
    <div
      className="absolute inset-0 flex cursor-pointer items-center justify-center bg-ink/35 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onResume()}
    >
      <div className="panel scroll max-h-full w-full max-w-md cursor-default overflow-y-auto p-5">
        <div className="flex items-center justify-between">
          <p className="font-display text-3xl text-sun">{hud.settings ? MODES[hud.settings.mode].name : "Connecting…"}</p>
          <p className="font-mono text-lg font-black tracking-[0.2em]">{hud.offline ? "OFFLINE" : hud.code}</p>
        </div>
        <p className="text-sm font-bold text-white/60">
          {hud.settings && `${getMap(hud.settings.map).name} · ${hud.offline ? "vs bots, no account needed" : `up to ${hud.settings.maxPlayers} players`}`}
        </p>
        <button className="btn btn-sun mt-4 w-full py-3 text-2xl" onClick={onResume}>
          ▶ CLICK TO PLAY
        </button>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {tabs.map((t) => (
            <button key={t} className={`chip ${tab === t ? "chip-on" : ""}`} onClick={() => setTab(t)}>
              {t === "main" ? "Controls" : t === "invite" ? "Invite" : "Settings"}
            </button>
          ))}
        </div>
        <div className="mt-3">
          {tab === "main" && (
            <>
              <p className="text-sm leading-relaxed font-bold text-white/75">
                <b>WASD</b> move · <b>Shift</b> run · <b>Space</b> jump · <b>Click</b> shoot · <b>Right click</b> zoom ·{" "}
                <b>1–5</b> weapons · <b>R</b> reload · <b>V</b> first/third person · <b>Tab</b> scores · <b>Enter</b> chat ·{" "}
                <b>Esc</b> menu
              </p>
              {hud.freeLook && (
                <p className="mt-2 rounded-xl bg-sun/15 p-2 text-xs font-extrabold text-sun">
                  This frame blocks mouse capture, so free look is on (arrow keys also turn). Open the game in its own tab
                  for the best aim.
                </p>
              )}
            </>
          )}
          {tab === "settings" && <SettingsPanel compact settings={settings} onChange={onSettings} />}
          {tab === "invite" && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input readOnly className="field text-xs" value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
                <button
                  className="btn btn-sky shrink-0 text-sm"
                  onClick={() =>
                    navigator.clipboard.writeText(link).then(
                      () => setStatus("Invite link copied."),
                      () => setStatus("Copy is blocked here. Select the link and copy it."),
                    )
                  }
                >
                  Copy
                </button>
              </div>
              {!friends.length && <p className="text-sm font-bold text-white/60">Add friends from the menu to invite them here.</p>}
              {friends.map((f) => (
                <div key={f.id} className="flex items-center justify-between rounded-xl bg-black/25 px-3 py-2">
                  <span className="font-extrabold">
                    <span className={f.online ? "text-[#6eea8e]" : "text-white/30"}>● </span>
                    {f.name}
                  </span>
                  <button
                    className="btn btn-leaf text-sm"
                    disabled={!f.online}
                    onClick={() =>
                      api("/api/social", "POST", { action: "invite", friendId: f.id, roomCode: hud.code }).then(
                        () => setStatus(`Invite sent to ${f.name}.`),
                        (e: Error) => setStatus(e.message),
                      )
                    }
                  >
                    Invite
                  </button>
                </div>
              ))}
              {status && <p role="status" className="text-sm font-extrabold text-sun">{status}</p>}
            </div>
          )}
        </div>
        <button className="btn btn-ghost mt-4 w-full" onClick={onLeave}>
          Leave match
        </button>
      </div>
    </div>
  );
}
