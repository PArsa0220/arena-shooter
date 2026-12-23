import { and, desc, eq, gt, or } from "drizzle-orm";
import { db } from "@/db";
import { friendships, invites, players } from "@/db/schema";
import { authPlayer, fail, readBody } from "@/server/auth";
import { arena } from "@/server/game/manager";

export const dynamic = "force-dynamic";

const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Friend list with presence, plus pending game invites. */
export async function GET(req: Request) {
  const me = await authPlayer(req);
  if (!me) return fail("Not signed in.", 401);
  await db.update(players).set({ lastSeenAt: new Date() }).where(eq(players.id, me.id));

  const friendRows = await db
    .select({ id: players.id, name: players.name, lastSeenAt: players.lastSeenAt, appearance: players.appearance })
    .from(friendships)
    .innerJoin(players, eq(friendships.friendId, players.id))
    .where(eq(friendships.playerId, me.id));
  const friends = friendRows
    .map((f) => {
      const room = arena.roomOf(f.id);
      return {
        id: f.id,
        name: f.name,
        appearance: f.appearance,
        online: room !== null || Date.now() - f.lastSeenAt.getTime() < 20000,
        room: room?.summary() ?? null,
      };
    })
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));

  const inviteRows = await db
    .select({ id: invites.id, from: players.name, code: invites.roomCode })
    .from(invites)
    .innerJoin(players, eq(invites.fromId, players.id))
    .where(and(eq(invites.toId, me.id), gt(invites.createdAt, new Date(Date.now() - 5 * 60000))))
    .orderBy(desc(invites.createdAt))
    .limit(5);
  const pending = inviteRows.flatMap((i) => {
    const room = arena.get(i.code);
    return room ? [{ ...i, mode: room.settings.mode, map: room.settings.map }] : [];
  });

  return Response.json({ friends, invites: pending });
}

export async function POST(req: Request) {
  const me = await authPlayer(req);
  if (!me) return fail("Not signed in.", 401);
  const body = await readBody(req);

  if (body.action === "add") {
    const code = String(body.code ?? "").trim().toUpperCase().replace("#", "");
    const [other] = await db.select({ id: players.id, name: players.name }).from(players).where(eq(players.friendCode, code));
    if (!other) return fail("No player has that friend code.", 404);
    if (other.id === me.id) return fail("That is your own friend code.");
    await db
      .insert(friendships)
      .values([{ playerId: me.id, friendId: other.id }, { playerId: other.id, friendId: me.id }])
      .onConflictDoNothing();
    return Response.json({ ok: true, name: other.name });
  }

  if (body.action === "remove" && isUuid(body.friendId)) {
    await db
      .delete(friendships)
      .where(
        or(
          and(eq(friendships.playerId, me.id), eq(friendships.friendId, body.friendId)),
          and(eq(friendships.playerId, body.friendId), eq(friendships.friendId, me.id)),
        ),
      );
    return Response.json({ ok: true });
  }

  if (body.action === "invite" && isUuid(body.friendId)) {
    const [link] = await db
      .select()
      .from(friendships)
      .where(and(eq(friendships.playerId, me.id), eq(friendships.friendId, body.friendId)));
    if (!link) return fail("You can only invite friends.", 403);
    const room = arena.roomOf(me.id) ?? arena.get(String(body.roomCode ?? ""));
    if (!room) return fail("Join a room first, then invite your friend.");
    await db.delete(invites).where(and(eq(invites.fromId, me.id), eq(invites.toId, body.friendId)));
    await db.insert(invites).values({ fromId: me.id, toId: body.friendId, roomCode: room.code });
    return Response.json({ ok: true });
  }

  if (body.action === "dismiss" && Number.isInteger(body.inviteId)) {
    await db.delete(invites).where(and(eq(invites.id, body.inviteId as number), eq(invites.toId, me.id)));
    return Response.json({ ok: true });
  }

  return fail("Unknown action.");
}
