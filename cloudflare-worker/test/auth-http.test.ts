import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const PROJECT_ID = "nakla-46b65";
const ADMIN_EMAIL = "gmalhmedy201077@gmail.com";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let privateKey: CryptoKey;
let publicJwk: Record<string, unknown>;

beforeAll(async () => {
  const keys = await generateKeyPair("RS256");
  privateKey = keys.privateKey;
  publicJwk = await exportJWK(keys.publicKey);
  publicJwk.kid = "nakla-http-test-key";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";

  // Serve a test-only Firebase-compatible JWKS document. Tokens below are
  // genuinely signed and pass the same jose verification path as production.
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).startsWith(JWKS_URL)) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    throw new Error("Unexpected network request in auth HTTP test");
  }));
});

async function signedFirebaseToken(options: {
  uid: string;
  email: string;
  emailVerified: boolean;
}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: options.email,
    email_verified: options.emailVerified,
    auth_time: now
  })
    .setProtectedHeader({ alg: "RS256", kid: "nakla-http-test-key", typ: "JWT" })
    .setIssuer(`https://securetoken.google.com/${PROJECT_ID}`)
    .setAudience(PROJECT_ID)
    .setSubject(options.uid)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(privateKey);
}

function makeEnv(profile: { uid: string; email: string; role: string; disabled?: number }) {
  let reads = 0;
  const DB = {
    prepare(sql: string) {
      return {
        bind() {
          return {
            async first() {
              reads++;
              if (sql.includes("FROM users WHERE uid=?")) return { ...profile, disabled: profile.disabled ?? 0 };
              throw new Error("Unexpected D1 query in authorization rejection test");
            },
            async all() { throw new Error("Dashboard query must not run for non-admin"); },
            async run() { throw new Error("Unexpected D1 write in authorization test"); }
          };
        },
        async first() {
          reads++;
          if (sql.includes("FROM users WHERE uid=?")) return { ...profile, disabled: profile.disabled ?? 0 };
          throw new Error("Unexpected D1 query in authorization rejection test");
        }
      };
    },
    get reads() { return reads; }
  };
  return {
    env: { FIREBASE_PROJECT_ID: PROJECT_ID, ADMIN_EMAIL, DB } as any,
    DB
  };
}

async function dashboardRequest(token: string, env: any) {
  return worker.fetch(
    new Request("https://nakla.test/api/adminDashboard", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ data: {} })
    }),
    env
  );
}

describe("Nakla Worker HTTP authentication boundary", () => {
  it("returns 401 for a protected API request without a bearer token", async () => {
    const env = {
      FIREBASE_PROJECT_ID: PROJECT_ID,
      ADMIN_EMAIL,
      DB: new Proxy({}, {
        get() {
          throw new Error("Unexpected D1 access during unauthenticated HTTP test");
        }
      })
    } as any;
    const response = await worker.fetch(
      new Request("https://nakla.test/api/adminDashboard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ data: {} })
      }),
      env
    );
    expect(response.status).toBe(401);
    expect((await response.json() as any).error).toBeTruthy();
  });

  it("returns 401 for a malformed Firebase bearer token", async () => {
    const env = {
      FIREBASE_PROJECT_ID: PROJECT_ID,
      ADMIN_EMAIL,
      DB: new Proxy({}, {
        get() {
          throw new Error("Unexpected D1 access during malformed-token test");
        }
      })
    } as any;
    const response = await dashboardRequest("not-a-valid-jwt", env);
    expect(response.status).toBe(401);
    expect((await response.json() as any).error).toBeTruthy();
  });

  it("returns 403 for a validly signed customer account", async () => {
    const token = await signedFirebaseToken({
      uid: "customer-http-test",
      email: "customer@example.test",
      emailVerified: true
    });
    const { env, DB } = makeEnv({
      uid: "customer-http-test",
      email: "customer@example.test",
      role: "customer"
    });
    const response = await dashboardRequest(token, env);
    expect(response.status).toBe(403);
    expect(DB.reads).toBe(1);
    expect((await response.json() as any).error).toBe("هذه العملية للإدارة فقط");
  });

  it("returns 403 when the configured admin email is not verified", async () => {
    const token = await signedFirebaseToken({
      uid: "unverified-admin-http-test",
      email: ADMIN_EMAIL,
      emailVerified: false
    });
    const { env, DB } = makeEnv({
      uid: "unverified-admin-http-test",
      email: ADMIN_EMAIL,
      role: "admin"
    });
    const response = await dashboardRequest(token, env);
    expect(response.status).toBe(403);
    expect(DB.reads).toBe(1);
    expect((await response.json() as any).error).toBe("هذه العملية للإدارة فقط");
  });

  it("returns 403 when the configured verified email has a non-admin D1 role", async () => {
    const token = await signedFirebaseToken({
      uid: "non-admin-role-http-test",
      email: ADMIN_EMAIL,
      emailVerified: true
    });
    const { env, DB } = makeEnv({
      uid: "non-admin-role-http-test",
      email: ADMIN_EMAIL,
      role: "driver"
    });
    const response = await dashboardRequest(token, env);
    expect(response.status).toBe(403);
    expect(DB.reads).toBe(1);
    expect((await response.json() as any).error).toBe("هذه العملية للإدارة فقط");
  });

  it("keeps the public health endpoint available without authentication", async () => {
    const env = { FIREBASE_PROJECT_ID: PROJECT_ID, ADMIN_EMAIL, DB: {} } as any;
    const response = await worker.fetch(new Request("https://nakla.test/health"), env);
    expect(response.status).toBe(200);
    expect((await response.json() as any).ok).toBe(true);
  });

  it("answers CORS preflight without authentication", async () => {
    const env = { FIREBASE_PROJECT_ID: PROJECT_ID, ADMIN_EMAIL, DB: {} } as any;
    const response = await worker.fetch(
      new Request("https://nakla.test/api/adminDashboard", { method: "OPTIONS" }),
      env
    );
    expect(response.status).toBe(204);
  });
});
