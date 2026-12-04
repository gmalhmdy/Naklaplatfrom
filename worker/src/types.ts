export interface Env {
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGIN: string;
  SERVICE_ACCOUNT_JSON: string;
}
export interface AuthUser { uid: string; email?: string; }
export interface ApiError extends Error { code: string; }
