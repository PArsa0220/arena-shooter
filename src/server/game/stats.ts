import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { matches, players } from "@/db/schema";
import type { MatchResults } from "@/game/shared/types";
import type { StatLine } from "./room";

export async function saveStats(playerId: string, s: StatLine, won: boolean, finished: boolean) {
  const xp = Math.max(0, Math.floor(s.score / 10)) + (won ? 100 : 0) + (finished ? 25 : 0);
  try {
    await db
      .update(players)
      .set({
        kills: sql`${players.kills} + ${s.kills}`,
        deaths: sql`${players.deaths} + ${s.deaths}`,
        assists: sql`${players.assists} + ${s.assists}`,
        headshots: sql`${players.headshots} + ${s.headshots}`,
        doubleKills: sql`${players.doubleKills} + ${s.doubleKills}`,
        tripleKills: sql`${players.tripleKills} + ${s.tripleKills}`,
        bestStreak: sql`greatest(${players.bestStreak}, ${s.bestStreak})`,
        wins: sql`${players.wins} + ${won ? 1 : 0}`,
        matches: sql`${players.matches} + ${finished ? 1 : 0}`,
        xp: sql`${players.xp} + ${xp}`,
      })
      .where(eq(players.id, playerId));
  } catch (error) {
    console.error("Failed to save player stats", error);
  }
}

export async function saveMatch(
  roomCode: string, mode: string, map: string, durationSec: number, results: MatchResults,
) {
  try {
    await db.insert(matches).values({ roomCode, mode, map, durationSec, winner: results.winner, results });
  } catch (error) {
    console.error("Failed to save match", error);
  }
}
