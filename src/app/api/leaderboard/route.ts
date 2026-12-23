import { desc, gt, or } from "drizzle-orm";
import { db } from "@/db";
import { matches, players } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const by = new URL(req.url).searchParams.get("by");
  const column =
    by === "kills" ? players.kills
    : by === "wins" ? players.wins
    : by === "streak" ? players.bestStreak
    : by === "doubles" ? players.doubleKills
    : players.xp;
  const rows = await db
    .select({
      id: players.id, name: players.name, appearance: players.appearance, kills: players.kills,
      deaths: players.deaths, wins: players.wins, matches: players.matches, doubleKills: players.doubleKills,
      bestStreak: players.bestStreak, headshots: players.headshots, xp: players.xp,
    })
    .from(players)
    .where(or(gt(players.kills, 0), gt(players.deaths, 0), gt(players.matches, 0)))
    .orderBy(desc(column), desc(players.kills))
    .limit(25);
  const recent = await db
    .select({ id: matches.id, mode: matches.mode, map: matches.map, winner: matches.winner, createdAt: matches.createdAt })
    .from(matches)
    .orderBy(desc(matches.createdAt))
    .limit(6);
  return Response.json({ rows, recent });
}
