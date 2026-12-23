import { DIFFICULTIES, MAP_IDS, MODE_IDS } from "@/game/shared/config";
import type { Difficulty, MapId, ModeId, RoomSettings } from "@/game/shared/types";
import { authPlayer, fail, readBody } from "@/server/auth";
import { arena } from "@/server/game/manager";

export const dynamic = "force-dynamic";

const oneOf = <T extends string>(value: unknown, list: readonly T[]) =>
  list.includes(value as T) ? (value as T) : undefined;

const int = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;

export async function GET() {
  return Response.json({ rooms: arena.list(), online: arena.online() });
}

/** Matchmaking ("quick"), private/public room creation and joining by code. */
export async function POST(req: Request) {
  const player = await authPlayer(req);
  if (!player) return fail("Not signed in.", 401);
  const body = await readBody(req);
  try {
    let room;
    if (body.action === "quick") {
      room = arena.quickPlay(oneOf<ModeId>(body.mode, MODE_IDS), oneOf<MapId>(body.map, MAP_IDS));
    } else if (body.action === "join") {
      room = arena.get(String(body.code ?? ""));
      if (!room) return fail("No room has that code. Check it and try again.", 404);
    } else if (body.action === "create") {
      const s = (body.settings ?? {}) as Record<string, unknown>;
      const maxPlayers = int(s.maxPlayers, 2, 16, 8);
      const settings: RoomSettings = {
        name: `${player.name}'s Room`,
        mode: oneOf<ModeId>(s.mode, MODE_IDS) ?? "ffa",
        map: oneOf<MapId>(s.map, MAP_IDS) ?? "meadows",
        maxPlayers,
        isPrivate: s.isPrivate !== false,
        botFill: int(s.botFill, 0, maxPlayers, 0),
        difficulty: oneOf<Difficulty>(s.difficulty, DIFFICULTIES) ?? "normal",
      };
      room = arena.create(settings);
    } else {
      return fail("Unknown action.");
    }
    return Response.json(arena.join(room, player.id, player.name, player.appearance));
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Could not join.", 409);
  }
}
