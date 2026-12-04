import { verifyFirebaseToken } from "./auth";
import { firestore } from "./firestore";
import type { Env } from "./types";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
function json(data: unknown, status = 200, headers: Record<string,string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}
function cors(origin: string, env: Env): Record<string,string> {
  if (origin !== env.ALLOWED_ORIGIN) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "vary": "Origin" };
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin") || "";
    const headers = cors(origin, env);
    if (origin && !headers["access-control-allow-origin"]) return json({ error: { status: "permission-denied", message: "Origin غير مسموح" } }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: { status: "invalid-argument", message: "استخدم POST فقط" } }, 405, headers);
    try {
      const auth = request.headers.get("authorization") || "";
      const match = /^Bearer (.+)$/.exec(auth);
      if (!match) return json({ error: { status: "unauthenticated", message: "سجل الدخول أولاً" } }, 401, headers);
      const user = await verifyFirebaseToken(match[1], env);
      const body = await request.json() as { data?: unknown };
      if (!body || typeof body !== "object" || !body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
        return json({ error: { status: "invalid-argument", message: "بيانات الطلب غير صحيحة" } }, 400, headers);
      }
      // Fail closed until each business operation has been ported and tested.
      // This prevents the UI from believing a financial or operational action succeeded.
      const data = body.data as Record<string, unknown>;
      const operation = new URL(request.url).searchParams.get("op");
      if (!operation) return json({ error: { status: "invalid-argument", message: "اسم العملية مطلوب" } }, 400, headers);
      // Initial authenticated profile read proves the service-account/Firestore path.
      if (operation === "getMyProfile") {
        const db = await firestore(env);
        const profile = await db.get("users/" + user.uid);
        return json({ result: { data: { profile } } }, 200, headers);
      }
      return json({ error: { status: "unimplemented", message: "العملية لم تُنقل بعد؛ لم يتم تنفيذ أي تغيير" } }, 501, headers);
    } catch (error) {
      const message = error instanceof Error ? error.message : "internal";
      const status = message === "unauthenticated" ? 401 : message === "server_misconfigured" ? 503 : 500;
      return json({ error: { status: status === 401 ? "unauthenticated" : "internal", message: status === 500 ? "تعذر تنفيذ الطلب بأمان" : message } }, status, headers);
    }
  }
};
