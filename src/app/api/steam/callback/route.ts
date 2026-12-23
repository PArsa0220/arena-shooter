import { randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { authCodes, players } from "@/db/schema";
import { STEAM_OPENID, baseUrl, cookie, personaName, readCookie } from "@/server/steam";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const base = baseUrl(req);
  const secure = base.startsWith("https:");
  const redirect = (status: "ok" | "failed", claim?: string) => {
    const headers = new Headers({ Location: `${base}/?steam=${status}` });
    headers.append("Set-Cookie", cookie("steam_state", "", 0, secure));
    if (claim) headers.append("Set-Cookie", cookie("steam_claim", claim, 120, secure));
    return new Response(null, { status: 302, headers });
  };

  const state = query.get("state");
  // The state cookie ties this callback to the browser that started the sign-in.
  if (!state || state !== readCookie(req, "steam_state")) return redirect("failed");
  const [pending] = await db
    .delete(authCodes)
    .where(and(eq(authCodes.code, state), eq(authCodes.kind, "state"), gt(authCodes.expiresAt, new Date())))
    .returning();
  if (!pending) return redirect("failed");

  const claimed = query.get("openid.claimed_id") ?? "";
  const match = claimed.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
  const signed = (query.get("openid.signed") ?? "").split(",");
  if (
    !match ||
    query.get("openid.mode") !== "id_res" ||
    query.get("openid.op_endpoint") !== STEAM_OPENID ||
    query.get("openid.identity") !== claimed ||
    query.get("openid.return_to") !== `${base}/api/steam/callback?state=${state}` ||
    !signed.includes("claimed_id") ||
    !signed.includes("return_to")
  ) {
    return redirect("failed");
  }

  // Ask Steam to confirm the signature.
  const verify = new URLSearchParams();
  query.forEach((value, key) => {
    if (key.startsWith("openid.")) verify.set(key, value);
  });
  verify.set("openid.mode", "check_authentication");
  try {
    const res = await fetch(STEAM_OPENID, { method: "POST", body: verify, signal: AbortSignal.timeout(8000) });
    if (!/is_valid\s*:\s*true/.test(await res.text())) return redirect("failed");
  } catch {
    return redirect("failed");
  }

  const steamId = match[1];
  const steamName = await personaName(steamId);
  const [owner] = await db.select({ id: players.id }).from(players).where(eq(players.steamId, steamId));
  const playerId = owner?.id ?? pending.playerId;
  await db
    .update(players)
    .set({ steamId, ...(steamName ? { steamName } : {}) })
    .where(eq(players.id, playerId));

  const claim = randomBytes(24).toString("hex");
  await db.insert(authCodes).values({
    code: claim, kind: "claim", playerId, expiresAt: new Date(Date.now() + 120000),
  });
  return redirect("ok", claim);
}
