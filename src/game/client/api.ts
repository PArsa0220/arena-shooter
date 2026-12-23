import type { Appearance, ModeId, MapId, RoomSummary } from "@/game/shared/types";

export interface Profile {
  id: string;
  name: string;
  friendCode: string;
  appearance: Appearance;
  steamId: string | null;
  steamName: string | null;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  doubleKills: number;
  tripleKills: number;
  bestStreak: number;
  wins: number;
  matches: number;
  xp: number;
}

export interface Friend {
  id: string;
  name: string;
  appearance: Appearance;
  online: boolean;
  room: RoomSummary | null;
}

export interface Invite {
  id: number;
  from: string;
  code: string;
  mode: ModeId;
  map: MapId;
}

export interface JoinInfo {
  session: string;
  memberId: number;
  code: string;
}

let memoryToken: string | null = null;

/** `?guest=2` keeps a second identity on the same PC, handy for testing with yourself. */
function tokenKey() {
  const guest = new URLSearchParams(window.location.search).get("guest");
  return guest ? `crateclash.token.${guest.slice(0, 12)}` : "crateclash.token";
}

export function getToken() {
  // The in-memory copy is the newest, even if the browser refused to store it.
  if (memoryToken) return memoryToken;
  try {
    return localStorage.getItem(tokenKey());
  } catch {
    return null;
  }
}

export function setToken(token: string) {
  memoryToken = token;
  try {
    localStorage.setItem(tokenKey(), token);
  } catch {
    // Fall back to the in-memory token.
  }
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getToken();
  // The sign-in travels in the query string (plus a header as a backup). Preview and hosting
  // gateways often remove or replace Authorization-style headers, which broke sign-in before.
  const res = await fetch(token ? `${path}${path.includes("?") ? "&" : "?"}t=${encodeURIComponent(token)}` : path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { "X-Player-Token": token } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "Something went wrong. Please try again.", res.status);
  return data as T;
}

let renewed: ((profile: Profile) => void) | null = null;
let renewal: Promise<void> | null = null;
let renewedAt = 0;

/** Called when a rejected sign-in has been replaced, so the UI can show the right profile. */
export function onProfileRenewed(listener: (profile: Profile) => void) {
  renewed = listener;
  return () => {
    renewed = null;
  };
}

function renewSignIn() {
  // Shared between concurrent requests and rate limited, so guest accounts cannot pile up.
  if (!renewal && Date.now() - renewedAt > 30000) {
    renewal = (async () => {
      memoryToken = null;
      renewed?.(await ensureProfile());
      renewedAt = Date.now();
    })().finally(() => {
      renewal = null;
    });
  }
  return renewal ?? Promise.resolve();
}

/** A saved sign-in can disappear (server reset, new database): sign in again and retry once. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  try {
    return await request<T>(path, method, body);
  } catch (error) {
    const claim = (body as { action?: string } | undefined)?.action === "claim";
    if (!(error instanceof ApiError) || error.status !== 401 || claim) throw error;
    await renewSignIn();
    return request<T>(path, method, body);
  }
}

let pending: Promise<Profile> | null = null;

/** Loads the saved guest profile, creating one on first visit. */
export function ensureProfile(): Promise<Profile> {
  pending ??= (async () => {
    if (getToken()) {
      try {
        return (await request<{ profile: Profile }>("/api/profile")).profile;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
      }
    }
    const created = await request<{ token: string; profile: Profile }>("/api/profile", "POST", {});
    setToken(created.token);
    return created.profile;
  })().finally(() => {
    pending = null;
  });
  return pending;
}
