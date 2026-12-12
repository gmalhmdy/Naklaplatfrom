import { describe, expect, it } from "vitest";
import worker from "../src/index";

const env = {
  FIREBASE_PROJECT_ID: "nakla-46b65",
  ADMIN_EMAIL: "gmalhmedy201077@gmail.com",
  // These requests must be rejected before any database access.
  DB: new Proxy({}, {
    get() {
      throw new Error("Unexpected D1 access during unauthenticated HTTP test");
    }
  })
} as any;

describe("Nakla Worker HTTP authentication boundary", () => {
  it("returns 401 for a protected API request without a bearer token", async () => {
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
    const response = await worker.fetch(
      new Request("https://nakla.test/api/adminDashboard", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer not-a-valid-jwt"
        },
        body: JSON.stringify({ data: {} })
      }),
      env
    );

    expect(response.status).toBe(401);
    expect((await response.json() as any).error).toBeTruthy();
  });

  it("keeps the public health endpoint available without authentication", async () => {
    const response = await worker.fetch(new Request("https://nakla.test/health"), env);
    expect(response.status).toBe(200);
    expect((await response.json() as any).ok).toBe(true);
  });

  it("answers CORS preflight without authentication", async () => {
    const response = await worker.fetch(
      new Request("https://nakla.test/api/adminDashboard", { method: "OPTIONS" }),
      env
    );
    expect(response.status).toBe(204);
  });
});
