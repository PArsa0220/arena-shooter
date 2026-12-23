import { fail, readBody } from "@/server/auth";
import { arena } from "@/server/game/manager";

export const dynamic = "force-dynamic";

/** Client → server channel: batched input commands, chat and leaving. */
export async function POST(req: Request) {
  const body = await readBody(req);
  const found = arena.resolve(body.s);
  if (!found) return fail("Session expired", 410);
  if (body.leave) {
    arena.leave(body.s as string);
    return Response.json({ ok: true });
  }
  if (Array.isArray(body.c)) found.room.input(found.member, body.c, body.p);
  if (body.chat) found.room.chat(found.member, body.chat);
  return Response.json({ ok: true });
}
