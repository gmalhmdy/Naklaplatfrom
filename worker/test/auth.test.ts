import { describe, it, expect } from "vitest";
import { verifyFirebaseToken } from "../src/auth";

describe("Firebase ID token validation", () => {
  it("rejects malformed tokens", async () => {
    await expect(verifyFirebaseToken("not-a-jwt", {
      FIREBASE_PROJECT_ID: "nakla-46b65",
      ALLOWED_ORIGIN: "https://gmalhmdy.github.io",
      SERVICE_ACCOUNT_JSON: ""
    })).rejects.toBeTruthy();
  });
});
