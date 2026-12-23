export const STEAM_OPENID = "https://steamcommunity.com/openid/login";

/** Public origin of the app. Set APP_URL if a proxy hides it. */
export function baseUrl(req: Request) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host")?.split(",")[0] ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

export function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${value}; Path=/api/steam; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function readCookie(req: Request, name: string) {
  const match = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]+)`));
  return match?.[1] ?? null;
}

/** Optional: requires STEAM_API_KEY to show the Steam persona name. */
export async function personaName(steamId: string): Promise<string | null> {
  const key = process.env.STEAM_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(
      `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${steamId}`,
      { signal: AbortSignal.timeout(6000) },
    );
    const data = (await res.json()) as { response?: { players?: Array<{ personaname?: string }> } };
    return data.response?.players?.[0]?.personaname ?? null;
  } catch {
    return null;
  }
}
