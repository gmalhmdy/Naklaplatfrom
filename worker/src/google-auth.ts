import { SignJWT, importPKCS8 } from "jose";
import type { Env } from "./types";

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}
let cached: { token: string; expiresAt: number } | undefined;

export async function googleAccessToken(env: Env): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  if (!env.SERVICE_ACCOUNT_JSON) throw new Error("server_misconfigured");
  const account = JSON.parse(env.SERVICE_ACCOUNT_JSON) as ServiceAccount;
  if (!account.client_email || !account.private_key) throw new Error("server_misconfigured");
  const key = await importPKCS8(account.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/datastore" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setSubject(account.client_email)
    .setAudience(account.token_uri || "https://oauth2.googleapis.com/token")
    .setIssuedAt(now).setExpirationTime(now + 3600).sign(key);
  const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  if (!response.ok) throw new Error("google_auth_failed");
  const body = await response.json() as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("google_auth_failed");
  cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in || 3600) * 1000 };
  return cached.token;
}
