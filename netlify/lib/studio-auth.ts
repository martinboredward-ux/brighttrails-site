import { createHash, timingSafeEqual } from "node:crypto";

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function digest(s: string): Buffer {
  return createHash("sha256").update(s).digest();
}

export type Role = "owner" | "guest";

function matches(given: string, expected: string | undefined): boolean {
  return !!expected && timingSafeEqual(digest(given), digest(expected));
}

/** Who is calling: the owner (APP_PASSWORD), a guest (optional GUEST_PASSWORD) or nobody. The owner password wins if both are the same. */
export function getRole(req: Request): Role | null {
  const given = req.headers.get("x-studio-password") ?? "";
  if (matches(given, process.env.APP_PASSWORD)) return "owner";
  if (matches(given, process.env.GUEST_PASSWORD)) return "guest";
  return null;
}

/** Returns an error Response when the request is not allowed, or null when it is. Owner and guest are both allowed. */
export function checkAuth(req: Request): Response | null {
  if (!process.env.APP_PASSWORD) {
    return json({ error: "APP_PASSWORD is not set on the server. Add it in Netlify environment variables." }, 503);
  }
  return getRole(req) ? null : json({ error: "Unauthorized" }, 401);
}
