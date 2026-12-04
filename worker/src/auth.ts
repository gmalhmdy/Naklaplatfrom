import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AuthUser, Env } from "./types";

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

export async function verifyFirebaseToken(token: string, env: Env): Promise<AuthUser> {
  const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
    issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
    audience: env.FIREBASE_PROJECT_ID,
    algorithms: ["RS256"]
  });
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) {
    throw new Error("unauthenticated");
  }
  if (typeof payload.exp !== "number" || payload.exp <= Date.now() / 1000) {
    throw new Error("unauthenticated");
  }
  return { uid: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
}
