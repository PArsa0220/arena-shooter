import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { players, tokens, type PlayerRecord } from "@/db/schema";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const randomCode = (length: number) => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(randomBytes(length), (b) => alphabet[b % alphabet.length]).join("");
};

export async function issueToken(playerId: string) {
  const token = randomBytes(32).toString("hex");
  await db.insert(tokens).values({ hash: hashToken(token), playerId });
  return token;
}

export async function authPlayer(req: Request): Promise<PlayerRecord | null> {
  // The game sends its token in the query string (?t=...), because preview and hosting gateways
  // commonly remove or rewrite request headers. X-Player-Token and Bearer are still accepted.
  const header = req.headers.get("authorization") ?? "";
  const token =
    new URL(req.url).searchParams.get("t") ||
    req.headers.get("x-player-token") ||
    (header.startsWith("Bearer ") ? header.slice(7) : "") ||
    "";
  if (!token) return null;
  const rows = await db
    .select({ player: players })
    .from(tokens)
    .innerJoin(players, eq(tokens.playerId, players.id))
    .where(eq(tokens.hash, hashToken(token)))
    .limit(1);
  return rows[0]?.player ?? null;
}

export function publicProfile(p: PlayerRecord) {
  return {
    id: p.id,
    name: p.name,
    friendCode: p.friendCode,
    appearance: p.appearance,
    steamId: p.steamId,
    steamName: p.steamName,
    kills: p.kills,
    deaths: p.deaths,
    assists: p.assists,
    headshots: p.headshots,
    doubleKills: p.doubleKills,
    tripleKills: p.tripleKills,
    bestStreak: p.bestStreak,
    wins: p.wins,
    matches: p.matches,
    xp: p.xp,
  };
}

export const fail = (message: string, status = 400) => Response.json({ error: message }, { status });

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.replace(/[^\p{L}\p{N} _\-.]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
  return name.length >= 2 ? name : null;
}
