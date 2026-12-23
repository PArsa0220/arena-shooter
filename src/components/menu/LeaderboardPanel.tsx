"use client";

import { useEffect, useState } from "react";
import { api } from "@/game/client/api";
import { MODES } from "@/game/shared/config";
import { getMap } from "@/game/shared/maps";
import type { Appearance, MapId, ModeId } from "@/game/shared/types";

interface Row {
  id: string; name: string; appearance: Appearance; kills: number; deaths: number; wins: number;
  matches: number; doubleKills: number; bestStreak: number; headshots: number; xp: number;
}
interface Recent { id: number; mode: ModeId; map: MapId; winner: string; createdAt: string }

const SORTS = [["xp", "Score"], ["kills", "Kills"], ["wins", "Wins"], ["doubles", "Double kills"], ["streak", "Best streak"]];

export default function LeaderboardPanel({ me }: { me: string }) {
  const [by, setBy] = useState("xp");
  const [data, setData] = useState<{ rows: Row[]; recent: Recent[] } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ rows: Row[]; recent: Recent[] }>(`/api/leaderboard?by=${by}`).then(setData, (e: Error) => setError(e.message));
  }, [by]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {SORTS.map(([id, label]) => (
          <button key={id} className={`chip ${by === id ? "chip-on" : ""}`} onClick={() => setBy(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && <p className="text-sm font-bold text-sun">{error}</p>}
      {!data ? (
        <p className="font-display">Loading…</p>
      ) : !data.rows.length ? (
        <p className="rounded-2xl bg-black/25 p-4 text-sm font-bold text-white/65">
          The board is empty. Play a match to claim first place.
        </p>
      ) : (
        <table className="w-full text-right text-sm font-extrabold tabular-nums">
          <thead className="text-xs text-white/45 uppercase">
            <tr>
              <th className="pb-2 text-left">Player</th>
              <th>Kills</th>
              <th>K/D</th>
              <th>Wins</th>
              <th title="Double kills">2x</th>
              <th title="Best streak">Streak</th>
              <th>XP</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r.id} className={`border-t border-white/10 ${r.id === me ? "bg-sun/15 text-sun" : ""}`}>
                <td className="py-2 text-left">
                  <span className="mr-2 inline-block w-6 text-center">{["🥇", "🥈", "🥉"][i] ?? i + 1}</span>
                  <span className="mr-2 inline-block size-3 rounded-full" style={{ background: r.appearance.suit }} />
                  {r.name}
                </td>
                <td>{r.kills}</td>
                <td>{(r.kills / Math.max(1, r.deaths)).toFixed(2)}</td>
                <td>{r.wins}</td>
                <td>{r.doubleKills}</td>
                <td>{r.bestStreak}</td>
                <td>{r.xp}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!data?.recent.length && (
        <div>
          <p className="label">Recent matches</p>
          <ul className="space-y-1 text-sm font-bold text-white/70">
            {data.recent.map((m) => (
              <li key={m.id} className="rounded-xl bg-black/25 px-3 py-1.5">
                {MODES[m.mode].icon} <b className="text-white">{m.winner}</b> won {MODES[m.mode].name} on {getMap(m.map).name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
