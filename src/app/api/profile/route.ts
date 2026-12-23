import { eq } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { randomAppearance, sanitizeAppearance } from "@/game/shared/config";
import { authPlayer, cleanName, fail, issueToken, publicProfile, randomCode, readBody } from "@/server/auth";

export const dynamic = "force-dynamic";

const PREFIXES = ["Rookie", "Blaster", "Scout", "Ranger", "Ace", "Maverick", "Comet", "Bandit"];

/** Creates a guest profile. */
export async function POST(req: Request) {
  const body = await readBody(req);
  const name =
    cleanName(body.name) ??
    `${PREFIXES[Math.floor(Math.random() * PREFIXES.length)]}${100 + Math.floor(Math.random() * 900)}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const [player] = await db
      .insert(players)
      .values({ name, friendCode: randomCode(6), appearance: randomAppearance() })
      .onConflictDoNothing()
      .returning();
    if (player) {
      return Response.json({ token: await issueToken(player.id), profile: publicProfile(player) });
    }
  }
  return fail("Could not create a profile.", 500);
}

export async function GET(req: Request) {
  const player = await authPlayer(req);
  if (!player) return fail("Not signed in.", 401);
  await db.update(players).set({ lastSeenAt: new Date() }).where(eq(players.id, player.id));
  return Response.json({ profile: publicProfile(player) });
}

export async function PATCH(req: Request) {
  const player = await authPlayer(req);
  if (!player) return fail("Not signed in.", 401);
  const body = await readBody(req);
  const changes: Partial<typeof players.$inferInsert> = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return fail("Names need 2 to 16 letters or numbers.");
    changes.name = name;
  }
  if (body.appearance !== undefined) changes.appearance = sanitizeAppearance(body.appearance);
  if (!Object.keys(changes).length) return Response.json({ profile: publicProfile(player) });
  const [updated] = await db.update(players).set(changes).where(eq(players.id, player.id)).returning();
  return Response.json({ profile: publicProfile(updated) });
}
