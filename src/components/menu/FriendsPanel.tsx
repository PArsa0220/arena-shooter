"use client";

import { useState } from "react";
import { api, type Friend, type Profile } from "@/game/client/api";
import { MODES } from "@/game/shared/config";
import { getMap } from "@/game/shared/maps";

export default function FriendsPanel({
  profile, friends, refresh, join,
}: {
  profile: Profile;
  friends: Friend[];
  refresh: () => Promise<void>;
  join: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");

  const act = async (body: Record<string, unknown>, done: string) => {
    try {
      await api("/api/social", "POST", body);
      setStatus(done);
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Something went wrong.");
    }
  };

  /** Invite from the menu: open a private room, send the invite, then drop in. */
  const inviteToNewRoom = async (friend: Friend) => {
    try {
      const info = await api<{ code: string; session: string }>("/api/rooms", "POST", {
        action: "create",
        settings: { mode: "ffa", map: "meadows", maxPlayers: 16, botFill: 4, difficulty: "normal", isPrivate: true },
      });
      await api("/api/social", "POST", { action: "invite", friendId: friend.id, roomCode: info.code });
      await api("/api/game/input", "POST", { s: info.session, leave: true });
      await join({ action: "join", code: info.code });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not send the invite.");
    }
  };

  const steamSignIn = async () => {
    if (window.self !== window.top) {
      setStatus("Open the game in its own browser tab to sign in through Steam.");
      return;
    }
    try {
      const { url } = await api<{ url: string }>("/api/steam", "POST", { action: "start" });
      window.location.href = url;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Steam is unavailable.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-black/25 p-4">
        <p className="label">Your friend code</p>
        <div className="flex items-center gap-3">
          <span className="font-mono text-3xl font-black tracking-[0.25em] text-sun">{profile.friendCode}</span>
          <button
            className="btn btn-ghost ml-auto text-sm"
            onClick={() =>
              navigator.clipboard.writeText(profile.friendCode).then(
                () => setStatus("Friend code copied."),
                () => setStatus("Copy is blocked here. Select the code and copy it."),
              )
            }
          >
            Copy
          </button>
        </div>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act({ action: "add", code }, "Friend added!").then(() => setCode(""));
        }}
      >
        <input
          className="field font-mono uppercase"
          placeholder="Friend's code"
          aria-label="Friend's code"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button className="btn btn-leaf shrink-0" disabled={code.length < 6}>
          Add friend
        </button>
      </form>
      {status && <p role="status" className="text-sm font-extrabold text-sun">{status}</p>}

      <ul className="space-y-2">
        {!friends.length && (
          <li className="rounded-2xl bg-black/25 p-4 text-sm font-bold text-white/65">
            No friends yet. Share your code, or add theirs above. To try it on one PC, open a second window with
            ?guest=2 at the end of the address.
          </li>
        )}
        {friends.map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-black/25 p-3">
            <span className="size-9 shrink-0 rounded-full border-4 border-black/30" style={{ background: f.appearance.suit }} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display">{f.name}</p>
              <p className={`text-xs font-extrabold ${f.online ? "text-[#6eea8e]" : "text-white/40"}`}>
                {f.room
                  ? `Playing ${MODES[f.room.mode].name} on ${getMap(f.room.map).name}`
                  : f.online ? "Online" : "Offline"}
              </p>
            </div>
            {f.room ? (
              <button className="btn btn-leaf text-sm" onClick={() => join({ action: "join", code: f.room!.code })}>
                Join
              </button>
            ) : (
              <button className="btn btn-sky text-sm" disabled={!f.online} onClick={() => void inviteToNewRoom(f)}>
                Invite
              </button>
            )}
            <button
              className="cursor-pointer px-1 text-white/40 hover:text-white"
              aria-label={`Remove ${f.name}`}
              onClick={() => void act({ action: "remove", friendId: f.id }, `${f.name} removed.`)}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>

      <div className="rounded-2xl bg-[#171a21] p-4">
        <p className="label">Steam</p>
        {profile.steamId ? (
          <p className="text-sm font-extrabold">
            ✓ Linked to {profile.steamName ?? `Steam ID ${profile.steamId}`}
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm font-bold text-white/65">
              Link your Steam account to keep your stats on any PC.
            </p>
            <button className="btn btn-ghost w-full" onClick={() => void steamSignIn()}>
              Sign in through Steam
            </button>
          </>
        )}
      </div>
    </div>
  );
}
