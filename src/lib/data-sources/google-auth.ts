/**
 * Google OAuth Token Refresh
 *
 * Refreshes Google OAuth tokens using env vars.
 * No Keychain dependency — works on VPS and any platform.
 *
 * Required env vars:
 *   GOOGLE_CLIENT_ID
 *   GOOGLE_CLIENT_SECRET
 *   GOOGLE_GMAIL_REFRESH_TOKEN    (for Gmail)
 *   GOOGLE_CALENDAR_REFRESH_TOKEN (for Calendar)
 *   GOOGLE_REFRESH_TOKEN          (fallback for both, legacy)
 */

const tokenCache = new Map<string, { accessToken: string; expiresAt: number }>();

export function isGoogleAuthAvailable(service?: "gmail" | "calendar"): boolean {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return false;
  if (service === "gmail") {
    return !!(process.env.GOOGLE_GMAIL_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN);
  }
  if (service === "calendar") {
    return !!(process.env.GOOGLE_CALENDAR_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN);
  }
  return !!(process.env.GOOGLE_GMAIL_REFRESH_TOKEN || process.env.GOOGLE_CALENDAR_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN);
}

export async function getGoogleAccessToken(service?: "gmail" | "calendar"): Promise<string> {
  const cacheKey = service ?? "default";

  // Return cached token if still valid (with 60s buffer)
  const cached = tokenCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return cached.accessToken;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken =
    service === "gmail"
      ? (process.env.GOOGLE_GMAIL_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN)
      : service === "calendar"
      ? (process.env.GOOGLE_CALENDAR_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN)
      : process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Missing Google OAuth env vars (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and a refresh token)"
    );
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Google token refresh failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  const entry = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  tokenCache.set(cacheKey, entry);

  return entry.accessToken;
}
