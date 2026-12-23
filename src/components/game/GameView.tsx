"use client";

import { useEffect, useRef, useState } from "react";
import type { Friend, JoinInfo } from "@/game/client/api";
import { GameClient, type Hud } from "@/game/client/engine";
import { LocalConnection, type OfflineMatch } from "@/game/client/local";
import { GameConnection } from "@/game/client/net";
import type { Settings } from "@/game/client/settings";
import HudLayer from "./HudLayer";
import { PauseMenu, Results, Scoreboard } from "./Overlays";

export default function GameView({
  info, offline, settings, onSettings, onExit, friends,
}: {
  info?: JoinInfo;
  offline?: OfflineMatch;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onExit: () => void;
  friends: Friend[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const radar = useRef<HTMLCanvasElement>(null);
  const client = useRef<GameClient | null>(null);
  const settingsRef = useRef(settings);
  const [hud, setHud] = useState<Hud | null>(null);
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState(false);
  const session = info?.session;

  useEffect(() => {
    // Deferred so a strict mode double mount never creates two connections.
    const timer = setTimeout(() => {
      try {
        client.current = new GameClient(
          host.current!,
          (onMessage, onStatus) =>
            offline
              ? new LocalConnection(offline, onMessage, onStatus)
              : new GameConnection(session!, onMessage, onStatus),
          settingsRef.current,
          setHud,
        );
        client.current.setMinimap(radar.current);
      } catch (error) {
        console.error(error);
        setFailed(true);
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      client.current?.dispose();
      client.current = null;
    };
    // `offline` and `session` keep their identity for the life of a mounted match.
  }, [offline, session]);

  useEffect(() => {
    settingsRef.current = settings;
    client.current?.updateSettings(settings);
  }, [settings]);

  const lost = hud?.status === "lost";

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#101536] select-none">
      <div ref={host} className="absolute inset-0" />
      <canvas
        ref={radar}
        width={200}
        height={200}
        aria-label="Radar"
        className="pointer-events-none absolute top-3 left-3 size-32 rounded-full border-4 border-ink/80 shadow-xl md:size-44"
      />
      {hud && <HudLayer hud={hud} showFps={settings.showFps} />}

      {!hud?.match && !lost && !failed && (
        <p className="outlined pointer-events-none absolute inset-x-0 top-[12%] text-center font-display text-3xl">
          Entering the arena…
        </p>
      )}

      {hud && hud.paused && !hud.chatOpen && !hud.results && !lost && !hud.scoreboard && (
        <PauseMenu
          hud={hud}
          settings={settings}
          friends={friends}
          onSettings={onSettings}
          onResume={() => client.current?.resume()}
          onLeave={onExit}
        />
      )}
      {hud?.scoreboard && !hud.results && <Scoreboard hud={hud} />}
      {hud?.results && <Results hud={hud} onLeave={onExit} />}

      {hud?.chatOpen && (
        <form
          className="absolute bottom-4 left-4 flex w-96 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            client.current?.sendChat(draft);
            setDraft("");
          }}
        >
          <input
            autoFocus
            className="field"
            aria-label="Chat message"
            placeholder="Say something…  (Esc to close)"
            maxLength={120}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") client.current?.setChatOpen(false);
            }}
          />
          <button className="btn btn-sun">Send</button>
        </form>
      )}

      {(lost || failed) && (
        <div className="absolute inset-0 flex items-center justify-center bg-ink/80 p-4">
          <div className="panel max-w-sm p-6 text-center">
            <p className="font-display text-3xl text-sun">{failed ? "Graphics unavailable" : "Disconnected"}</p>
            <p className="mt-2 text-sm font-bold text-white/70">
              {failed
                ? "Your browser could not start WebGL. Turn on hardware acceleration and reload."
                : "The room closed or your connection dropped. Head back and jump into another match."}
            </p>
            <button className="btn btn-sun mt-4" onClick={onExit}>
              Back to menu
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
