import { SESSION_TTL_SECONDS, STATE_TTL_SECONDS } from "./config";
import { findSessionUser, type UserDoc } from "./store";

export const SESSION_COOKIE = "todo_session";
export const STATE_COOKIE = "todo_oauth_state";

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return null; // a malformed cookie is the same as no cookie, not a server error
      }
    }
  }
  return null;
}

/** Secure cookies only make sense over https; localhost development runs on http. */
function isSecure(request: Request): boolean {
  return (
    new URL(request.url).protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https"
  );
}

function cookie(name: string, value: string, request: Request, path: string, maxAge: number): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, "HttpOnly", "SameSite=Lax"];
  parts.push(`Max-Age=${maxAge}`);
  if (isSecure(request)) parts.push("Secure");
  return parts.join("; ");
}

export const sessionCookie = (token: string, request: Request) =>
  cookie(SESSION_COOKIE, token, request, "/", SESSION_TTL_SECONDS);
export const clearSessionCookie = (request: Request) => cookie(SESSION_COOKIE, "", request, "/", 0);
export const stateCookie = (state: string, request: Request) =>
  cookie(STATE_COOKIE, state, request, "/auth", STATE_TTL_SECONDS);
export const clearStateCookie = (request: Request) => cookie(STATE_COOKIE, "", request, "/auth", 0);

/** The logged-in user for this request, or null. */
async function getUser(request: Request): Promise<UserDoc | null> {
  const token = readCookie(request, SESSION_COOKIE);
  return token ? findSessionUser(token) : null;
}

export type Authed = { user: UserDoc; response?: undefined } | { user?: undefined; response: Response };

/** Use at the top of a handler: `const auth = await requireUser(request); if (auth.response) return auth.response;` */
export async function requireUser(request: Request): Promise<Authed> {
  const user = await getUser(request);
  if (user) return { user };
  return { response: Response.json({ error: "Authentication required" }, { status: 401 }) };
}
