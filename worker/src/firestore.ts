import { googleAccessToken } from "./google-auth";
import type { Env } from "./types";

export type FsValue = null | boolean | number | string | FsValue[] | { [key: string]: FsValue };
type Document = { name: string; fields?: Record<string, unknown>; createTime?: string; updateTime?: string };

function encode(value: FsValue): Record<string, unknown> {
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k,v]) => [k, encode(v)])) } };
}
function decode(v: any): any {
  if (!v || typeof v !== "object") return null;
  if ("nullValue" in v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k,x]) => [k, decode(x)]));
  return null;
}
export function decodeDocument(doc: Document): Record<string, any> {
  return Object.fromEntries(Object.entries(doc.fields || {}).map(([k,v]) => [k, decode(v)]));
}
export class Firestore {
  private base: string;
  constructor(private env: Env, private token: string) {
    this.base = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  }
  private async request(path: string, init: RequestInit = {}): Promise<any> {
    const response = await fetch(this.base + path, {
      ...init,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json", ...(init.headers || {}) }
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("firestore_request_failed");
    if (response.status === 204) return null;
    return response.json();
  }
  async get(path: string): Promise<Record<string, any> | null> {
    const doc = await this.request("/" + path) as Document | null;
    return doc ? decodeDocument(doc) : null;
  }
  async set(path: string, data: Record<string, FsValue>, merge = false): Promise<void> {
    const fields = Object.fromEntries(Object.entries(data).map(([k,v]) => [k, encode(v)]));
    const query = merge ? "?currentDocument.exists=true" : "";
    await this.request("/" + path + query, { method: "PATCH", body: JSON.stringify({ fields }) });
  }
  async create(path: string, data: Record<string, FsValue>): Promise<void> {
    const slash = path.lastIndexOf("/");
    const parent = path.slice(0, slash);
    const id = path.slice(slash + 1);
    const fields = Object.fromEntries(Object.entries(data).map(([k,v]) => [k, encode(v)]));
    await this.request("/" + parent + "?documentId=" + encodeURIComponent(id), { method: "POST", body: JSON.stringify({ fields }) });
  }
  async list(collection: string, limit = 100): Promise<Array<{id:string; data:Record<string,any>}>> {
    const result = await this.request("/" + collection + "?pageSize=" + Math.min(Math.max(limit,1),100)) as { documents?: Document[] } | null;
    return (result?.documents || []).map(d => ({ id: d.name.split("/").pop()!, data: decodeDocument(d) }));
  }
}
export async function firestore(env: Env): Promise<Firestore> {
  return new Firestore(env, await googleAccessToken(env));
}
