"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api, ensureProfile, onProfileRenewed, setToken, type Friend, type Invite, type JoinInfo, type Profile,
} from "@/game/client/api";
import type { OfflineMatch } from "@/game/client/local";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "@/game/client/settings";
import { DEFAULT_APPEARANCE, GAME_NAME, MODES } from "@/game/shared/config";
import { getMap } from "@/game/shared/maps";
import type { Appearance, Difficulty, MapId, ModeId } from "@/game/shared/types";
import GameView from "./game/GameView";
import CustomizePanel from "./menu/CustomizePanel";
import FriendsPanel from "./menu/FriendsPanel";
import LeaderboardPanel from "./menu/LeaderboardPanel";
import PlayPanel from "./menu/PlayPanel";
import SettingsPanel from "./menu/SettingsPanel";
import MenuScene from "./MenuScene";

const TABS = [
  ["play", "🎮 Play"],
  ["customize", "🎨 Character"],
  ["friends", "👥 Friends"],
  ["ranks", "🏆 Ranks"],
  ["settings", "⚙️ Settings"],
] as const;
type Tab = (typeof TABS)[number][0];

/** Friend presence and invites, polled while the app is open. */
function useSocial(ready: boolean) {
  const [social, setSocial] = useState<{ friends: Friend[]; invites: Invite[] }>({ friends: [], invites: [] });
  const refresh = useCallback(async () => {
    try {
      setSocial(await api("/api/social"));
    } catch {
      // Try again on the next tick.
    }
  }, []);
  useEffect(() => {
    if (!ready) return;
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 4000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [ready, refresh]);
  return { ...social, refresh };
}

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [session, setSession] = useState<JoinInfo | null>(null);
  const [offline, setOffline] = useState<OfflineMatch | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("play");
  const [preview, setPreview] = useState<MapId>("meadows");
  const [draft, setDraft] = useState<Appearance | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const social = useSocial(!!profile);
  const started = useRef(false);

  const join = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      setSession(await api<JoinInfo>("/api/rooms", "POST", body));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not join.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => onProfileRenewed(setProfile), []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      setSettings(loadSettings());
      const url = new URL(window.location.href);
      const invite = url.searchParams.get("room");
      const steam = url.searchParams.get("steam");
      url.searchParams.delete("room");
      url.searchParams.delete("steam");
      window.history.replaceState(null, "", url);
      try {
        let me = await ensureProfile();
        if (steam === "ok") {
          const claimed = await api<{ token: string; profile: Profile }>("/api/steam", "POST", { action: "claim" });
          setToken(claimed.token);
          me = claimed.profile;
          setTab("friends");
          setMessage("Steam account linked.");
        } else if (steam === "failed") {
          setMessage("Steam sign-in did not complete. Please try again.");
        }
        setProfile(me);
        if (invite) await join({ action: "join", code: invite });
      } catch (error) {
        // Sign-in can be unavailable: offline play still works, so never block the menu on it.
        setMessage(error instanceof Error ? error.message : "Could not reach the server.");
      } finally {
        setReady(true);
      }
    })();
  }, [join]);

  const retrySignIn = useCallback(async () => {
    setMessage(null);
    try {
      setProfile(await ensureProfile());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not reach the server.");
    }
  }, []);

  const startQuickPlay = useCallback(
    (settings: { mode: ModeId; map: MapId; bots: number; difficulty: Difficulty }) => {
      setMessage(null);
      setOffline({
        name: profile?.name ?? "Player",
        appearance: draft ?? profile?.appearance ?? DEFAULT_APPEARANCE,
        ...settings,
      });
    },
    [draft, profile],
  );

  const leaveOffline = useCallback(() => setOffline(null), []);

  const updateSettings = useCallback((next: Settings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const leave = useCallback(() => {
    setSession(null);
    ensureProfile().then(setProfile, () => {});
  }, []);

  const dismissInvite = useCallback(
    async (id: number) => {
      await api("/api/social", "POST", { action: "dismiss", inviteId: id }).catch(() => {});
      await social.refresh();
    },
    [social],
  );

  const toasts = (
    <div className={`pointer-events-none fixed right-4 z-50 flex w-80 flex-col gap-3 ${session ? "top-56" : "bottom-4"}`}>
      {social.invites
        .filter((i) => i.code !== session?.code)
        .map((invite) => (
          <div key={invite.id} className="panel anim-slide pointer-events-auto p-4">
            <p className="font-display text-lg text-sun">{invite.from} invited you!</p>
            <p className="text-sm font-bold text-white/70">
              {MODES[invite.mode].name} · {getMap(invite.map).name}
            </p>
            {session && <p className="text-xs font-bold text-white/45">Press Esc to free your mouse</p>}
            <div className="mt-3 flex gap-2">
              <button
                className="btn btn-leaf flex-1"
                onClick={() => {
                  if (document.pointerLockElement) document.exitPointerLock();
                  void dismissInvite(invite.id);
                  void join({ action: "join", code: invite.code });
                }}
              >
                Join
              </button>
              <button className="btn btn-ghost" onClick={() => void dismissInvite(invite.id)}>
                Ignore
              </button>
            </div>
          </div>
        ))}
    </div>
  );

  if (session) {
    return (
      <>
        <GameView
          key={session.session}
          info={session}
          settings={settings}
          onSettings={updateSettings}
          onExit={leave}
          friends={social.friends}
        />
        {toasts}
      </>
    );
  }

  if (offline) {
    return (
      <>
        <GameView
          key="offline"
          offline={offline}
          settings={settings}
          onSettings={updateSettings}
          onExit={leaveOffline}
          friends={social.friends}
        />
        {toasts}
      </>
    );
  }

  return (
    <main className="fixed inset-0">
      <MenuScene
        map={preview}
        appearance={draft ?? profile?.appearance ?? DEFAULT_APPEARANCE}
        quality={settings.quality}
        closeUp={tab === "customize"}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#101536]/70 via-transparent to-transparent" />

      <div className="pointer-events-none relative flex h-full flex-col gap-3 p-3 sm:p-5 lg:max-w-[600px]">
        <header className="pointer-events-auto">
          <h1 className="outlined-big font-display text-5xl leading-none text-sun sm:text-6xl">
            CRATE <span className="text-white">CLASH</span>
          </h1>
          <p className="outlined mt-1 text-sm font-extrabold tracking-wide">2–16 player cartoon arena shooter</p>
        </header>

        <nav className="pointer-events-auto flex flex-wrap gap-2">
          {TABS.map(([id, label]) => (
            <button key={id} className={`btn text-sm ${tab === id ? "btn-sun" : "btn-sky"}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>

        {message && (
          <p role="alert" className="panel pointer-events-auto border-sun/60 px-4 py-2 text-sm font-extrabold text-sun">
            {message}
          </p>
        )}

        <section className="panel scroll pointer-events-auto min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {!ready ? (
            <p className="font-display text-xl">Loading {GAME_NAME}…</p>
          ) : tab === "play" ? (
            <PlayPanel busy={busy} join={join} onPreview={setPreview} onQuickPlay={startQuickPlay} />
          ) : !profile ? (
            <div className="space-y-3">
              <p className="font-display text-2xl text-sun">Sign-in is unavailable right now</p>
              <p className="text-sm font-bold text-white/65">
                Offline Quick Play still works: it runs against bots in this tab and needs no account. Friends,
                ranks and saved characters need the account, though.
              </p>
              <button className="btn btn-sky" onClick={() => void retrySignIn()}>
                Try signing in again
              </button>
            </div>
          ) : tab === "customize" ? (
            <CustomizePanel profile={profile} onDraft={setDraft} onSaved={setProfile} />
          ) : tab === "friends" ? (
            <FriendsPanel profile={profile} friends={social.friends} refresh={social.refresh} join={join} />
          ) : tab === "ranks" ? (
            <LeaderboardPanel me={profile.id} />
          ) : (
            <SettingsPanel settings={settings} onChange={updateSettings} />
          )}
        </section>
      </div>

      {profile && (
        <div className="panel pointer-events-none absolute top-5 right-5 hidden px-4 py-3 text-right lg:block">
          <p className="font-display text-2xl">{profile.name}</p>
          <p className="text-xs font-extrabold text-white/65">
            Level {1 + Math.floor(Math.sqrt(profile.xp / 100))} · {profile.kills} kills · {profile.wins} wins
          </p>
        </div>
      )}
      {toasts}
    </main>
  );
}
