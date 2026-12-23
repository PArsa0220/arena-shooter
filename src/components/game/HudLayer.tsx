"use client";

import type { Hud } from "@/game/client/engine";
import { GUNGAME_ORDER, MODES, TEAM_COLORS, TEAM_NAMES, WEAPONS } from "@/game/shared/config";

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function Crosshair({ spread }: { spread: number }) {
  const gap = Math.min(40, 4 + spread);
  const bar = "absolute rounded-full bg-white outline-2 outline-black/60";
  return (
    <div className="absolute top-1/2 left-1/2">
      <span className="absolute -top-[2px] -left-[2px] size-1 rounded-full bg-white outline-2 outline-black/60" />
      <span className={`${bar} -left-[1.5px] h-[9px] w-[3px]`} style={{ bottom: gap }} />
      <span className={`${bar} -left-[1.5px] h-[9px] w-[3px]`} style={{ top: gap }} />
      <span className={`${bar} -top-[1.5px] h-[3px] w-[9px]`} style={{ right: gap }} />
      <span className={`${bar} -top-[1.5px] h-[3px] w-[9px]`} style={{ left: gap }} />
    </div>
  );
}

function TopBar({ hud }: { hud: Hud }) {
  const settings = hud.settings!;
  const match = hud.match!;
  const mode = MODES[settings.mode];
  const me = hud.players.find((p) => p.id === hud.myId);
  const leader = [...hud.players].sort((a, b) => b.kills - a.kills)[0];
  const box = "panel flex min-w-20 flex-col items-center px-4 py-1";
  const low = match.phase === "playing" && match.left < 30;

  return (
    <div className="absolute top-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1">
      <div className="flex items-stretch gap-2">
        {mode.teams ? (
          <div className={box} style={{ borderColor: TEAM_COLORS[0] }}>
            <span className="font-display text-3xl" style={{ color: TEAM_COLORS[0] }}>{match.scores[0]}</span>
            <span className="text-[10px] font-extrabold uppercase">{me?.team === 0 ? "Your team" : TEAM_NAMES[0]}</span>
          </div>
        ) : (
          <div className={box}>
            <span className="font-display text-3xl text-sun">{settings.mode === "gungame" ? (me?.tier ?? 0) + 1 : (me?.kills ?? 0)}</span>
            <span className="text-[10px] font-extrabold uppercase">{settings.mode === "gungame" ? "Your tier" : "Your kills"}</span>
          </div>
        )}
        <div className={`${box} justify-center`}>
          <span className={`font-display text-2xl tabular-nums ${low ? "animate-pulse text-red-400" : ""}`}>{clock(match.left)}</span>
          <span className="text-[10px] font-extrabold text-white/55 uppercase">
            {mode.short} · to {settings.mode === "gungame" ? `${GUNGAME_ORDER.length} tiers` : match.limit}
          </span>
        </div>
        {mode.teams ? (
          <div className={box} style={{ borderColor: TEAM_COLORS[1] }}>
            <span className="font-display text-3xl" style={{ color: TEAM_COLORS[1] }}>{match.scores[1]}</span>
            <span className="text-[10px] font-extrabold uppercase">{me?.team === 1 ? "Your team" : TEAM_NAMES[1]}</span>
          </div>
        ) : (
          <div className={box}>
            <span className="font-display text-3xl">{settings.mode === "gungame" ? (leader ? Math.max(...hud.players.map((p) => p.tier)) + 1 : 1) : (leader?.kills ?? 0)}</span>
            <span className="max-w-24 truncate text-[10px] font-extrabold uppercase">Leader</span>
          </div>
        )}
      </div>
      {settings.mode === "koth" && (
        <p className="outlined font-display text-sm" style={{ color: match.hill >= 0 ? TEAM_COLORS[match.hill] : match.hill === -2 ? "#ffd23f" : "#fff" }}>
          {match.hill === -1 ? "The hill is empty: go take it!" : match.hill === -2 ? "Hill contested!" : `${TEAM_NAMES[match.hill]} team holds the hill`}
        </p>
      )}
    </div>
  );
}

export default function HudLayer({ hud, showFps }: { hud: Hud; showFps: boolean }) {
  if (!hud.settings || !hud.match) return null;
  const me = hud.players.find((p) => p.id === hud.myId);
  const weapon = WEAPONS[hud.weapon];
  const hurt = hud.hurt.length > 0;
  const danger = hud.alive && hud.hp <= 30;
  const hitting = hud.now - hud.hitAt < 260;

  return (
    <div className="pointer-events-none absolute inset-0">
      {(hurt || danger) && (
        <div className="absolute inset-0" style={{ boxShadow: `inset 0 0 ${hurt ? 180 : 120}px rgba(255,30,70,${hurt ? 0.65 : 0.45})` }} />
      )}
      {hud.boost > 0 && <div className="absolute inset-0 shadow-[inset_0_0_110px_rgba(255,190,30,0.45)]" />}
      {hud.protected && hud.alive && <div className="absolute inset-0 shadow-[inset_0_0_80px_rgba(110,220,255,0.45)]" />}

      {hud.scoped && (
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0,transparent_36vh,rgba(8,6,22,0.96)_37vh)]">
          <div className="absolute top-1/2 left-[calc(50%-36vh)] h-px w-[72vh] bg-black/80" />
          <div className="absolute top-[14vh] left-1/2 h-[72vh] w-px bg-black/80" />
          <div className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-red-500" />
        </div>
      )}

      <TopBar hud={hud} />

      <p className="outlined absolute top-40 left-4 font-mono text-sm font-bold md:top-48">
        {hud.offline ? (
          "OFFLINE PRACTICE · vs bots"
        ) : (
          <>
            ROOM <span className="text-sun">{hud.code}</span>
            {hud.settings.isPrivate ? " · private" : ""}
          </>
        )}
      </p>
      <div className="absolute top-48 left-4 space-y-1 md:top-56">
        {hud.notices.map((n) => (
          <p key={n.id} className="anim-slide rounded-lg bg-ink/60 px-2 py-0.5 text-xs font-bold">{n.text}</p>
        ))}
      </div>

      <ul className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
        {hud.feed.map((f) => (
          <li key={f.id} className={`anim-slide flex items-center gap-2 rounded-xl px-3 py-1 text-sm font-extrabold ${f.mine ? "border-2 border-sun bg-ink/85" : "bg-ink/65"}`}>
            {f.killer && <span style={{ color: f.killerColor }}>{f.killer}</span>}
            <span className="rounded bg-white/15 px-1.5 text-[10px]">
              {f.killer ? WEAPONS[f.weapon].short : "SELF"}
              {f.headshot ? " · HS" : ""}
            </span>
            <span style={{ color: f.victimColor }}>{f.victim}</span>
          </li>
        ))}
      </ul>

      {hud.alive && !hud.scoped && <Crosshair spread={hud.spread} />}

      {hitting && (
        <div key={hud.hitAt} className={`anim-hit absolute top-1/2 left-1/2 size-9 ${hud.hitHead ? "text-sun" : "text-white"}`}>
          <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
            <path d="M5 5l8 8M31 5l-8 8M5 31l8-8M31 31l-8-8" />
          </svg>
        </div>
      )}

      {hud.hurt.map((h) => (
        <div key={h.id} className="absolute top-1/2 left-1/2 size-0" style={{ transform: `rotate(${h.angle}rad)` }}>
          <div className="absolute -top-36 -left-14 h-6 w-28 rounded-[100%] border-t-8 border-red-500/90" />
        </div>
      ))}

      {hud.banner && (
        <div key={hud.banner.id} className="anim-pop absolute inset-x-0 top-[20%] text-center">
          <p className="outlined-big font-display text-5xl md:text-7xl" style={{ color: hud.banner.color }}>{hud.banner.title}</p>
          <p className="outlined mt-1 font-display text-lg">{hud.banner.sub}</p>
        </div>
      )}

      {!hud.alive && !hud.results && (
        <div className="absolute inset-x-0 bottom-[22%] text-center">
          {hud.deathBy && (
            <p className="outlined font-display text-2xl">
              Knocked out by <span className="text-red-400">{hud.deathBy.name}</span> · {WEAPONS[hud.deathBy.weapon].name}
            </p>
          )}
          <p className="outlined mt-2 font-display text-4xl text-sun">Respawn in {Math.ceil(hud.respawn)}</p>
        </div>
      )}

      <div className="absolute bottom-4 left-4 w-72">
        <div className="mb-3 space-y-1">
          {hud.chat
            .filter((c) => hud.chatOpen || hud.now - c.at < 9000)
            .map((c) => (
              <p key={c.id} className="rounded-lg bg-ink/65 px-2 py-0.5 text-sm font-bold break-words">
                <span className="text-sun">{c.name}: </span>
                {c.text}
              </p>
            ))}
        </div>
        {!hud.chatOpen && (
          <div className="panel p-3">
            <div className="flex items-end justify-between">
              <span className={`font-display text-4xl leading-none tabular-nums ${hud.hp <= 30 ? "text-red-400" : ""}`}>
                ✚ {Math.max(0, Math.round(hud.hp))}
              </span>
              <span className="text-xs font-extrabold text-white/70">
                {me?.kills ?? 0} kills · {me?.deaths ?? 0} deaths
              </span>
            </div>
            <div className="mt-2 h-3 overflow-hidden rounded-full bg-black/45">
              <div
                className={`h-full rounded-full ${hud.hp > 50 ? "bg-[#4ade80]" : hud.hp > 25 ? "bg-[#facc15]" : "bg-[#f87171]"}`}
                style={{ width: `${Math.max(0, hud.hp)}%` }}
              />
            </div>
            {hud.boost > 0 && <p className="mt-1 text-xs font-extrabold text-sun">⚡ Power up {Math.ceil(hud.boost)}s</p>}
          </div>
        )}
      </div>

      <div className="absolute right-4 bottom-4 flex flex-col items-end gap-2">
        <div className="panel min-w-52 px-4 py-2 text-right">
          <p className="font-display text-sm" style={{ color: weapon.color }}>{weapon.name}</p>
          <p className="font-display text-4xl leading-none tabular-nums">
            {hud.ammo}
            <span className="text-xl text-white/45"> / {weapon.mag}</span>
          </p>
          {hud.reload > 0 ? (
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-black/45">
              <div className="h-full bg-sun" style={{ width: `${hud.reload * 100}%` }} />
            </div>
          ) : (
            <p className="mt-0.5 text-[10px] font-extrabold text-white/40">
              {hud.weaponLocked ? "GUN GAME: weapon locked" : "R to reload"}
            </p>
          )}
        </div>
        {!hud.weaponLocked && (
          <div className="flex gap-1">
            {WEAPONS.map((w, i) => (
              <div
                key={w.short}
                className={`w-16 rounded-lg border-2 py-1 text-center text-[10px] font-extrabold ${i === hud.weapon ? "border-sun bg-sun/25" : "border-transparent bg-ink/65 text-white/60"}`}
              >
                <span className="block text-sm">{i + 1}</span>
                {w.short}
              </div>
            ))}
          </div>
        )}
      </div>

      {showFps && (
        <p className="outlined absolute bottom-1 left-1/2 -translate-x-1/2 font-mono text-xs">
          {hud.fps} FPS · {hud.ping} ms
        </p>
      )}
      {hud.status === "reconnecting" && (
        <p className="outlined absolute inset-x-0 top-32 text-center font-display text-xl text-sun">Reconnecting…</p>
      )}
    </div>
  );
}
