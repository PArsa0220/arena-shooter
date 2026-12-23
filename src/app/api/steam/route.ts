import { randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { authCodes, players } from "@/db/schema";
import { authPlayer, fail, issueToken, publicProfile, readBody } from "@/server/auth";
import { STEAM_OPENID, baseUrl, cookie, readCookie } from "@/server/steam";

export const dynamic = "force-dynamic";

/** "start" begins Sign in through Steam (OpenID); "claim" finishes it. */
export async function POST(req: Request) {
  const body = await readBody(req);
  const base = baseUrl(req);
  const secure = base.startsWith("https:");

  if (body.action === "start") {
    const me = await authPlayer(req);
    if (!me) return fail("Not signed in.", 401);
    const state = randomBytes(24).toString("hex");
    await db.insert(authCodes).values({
      code: state, kind: "state", playerId: me.id, expiresAt: new Date(Date.now() + 10 * 60000),
    });
    const params = new URLSearchParams({
      "openid.ns": "http://specs.openid.net/auth/2.0",
      "openid.mode": "checkid_setup",
      "openid.return_to": `${base}/api/steam/callback?state=${state}`,
      "openid.realm": base,
      "openid.identity": "http://specs.openid.net/auth/2.0/identifier_select",
      "openid.claimed_id": "http://specs.openid.net/auth/2.0/identifier_select",
    });
    return Response.json(
      { url: `${STEAM_OPENID}?${params}` },
      { headers: { "Set-Cookie": cookie("steam_state", state, 600, secure) } },
    );
  }

  if (body.action === "claim") {
    const code = readCookie(req, "steam_claim");
    if (!code) return fail("Steam sign-in expired. Please try again.", 401);
    const [row] = await db
      .delete(authCodes)
      .where(and(eq(authCodes.code, code), eq(authCodes.kind, "claim"), gt(authCodes.expiresAt, new Date())))
      .returning();
    if (!row) return fail("Steam sign-in expired. Please try again.", 401);
    const [player] = await db.select().from(players).where(eq(players.id, row.playerId));
    return Response.json(
      { token: await issueToken(player.id), profile: publicProfile(player) },
      { headers: { "Set-Cookie": cookie("steam_claim", "", 0, secure) } },
    );
  }

  return fail("Unknown action.");
}
