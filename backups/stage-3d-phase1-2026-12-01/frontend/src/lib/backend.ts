/**
 * Server-only: how this site's server reaches the FastAPI backend. The token
 * and URL come from server-only variables and never reach the browser.
 */
import { createHmac } from "node:crypto";

export const BACKEND_URL = (process.env.NOVA_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

/**
 * Headers for a backend call: the private token, and a one-way hash of the
 * visitor's network address for rate limiting (the address itself is never
 * sent). The last X-Forwarded-For entry is used: the one added by the proxy
 * nearest this server. Exposed without a proxy, a visitor could forge it, and
 * only the backend's limits for everyone together would hold.
 */
export function backendHeaders(visitor: Headers): Record<string, string> {
  const token = process.env.NOVA_API_TOKEN?.trim() ?? "";
  const result: Record<string, string> = { "Content-Type": "application/json" };
  if (!token) return result; // the backend refuses it
  result.Authorization = `Bearer ${token}`;
  const address = visitor.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (address) {
    result["X-Nova-Visitor"] = createHmac("sha256", token).update(address).digest("hex").slice(0, 32);
  }
  return result;
}
