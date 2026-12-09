import { clearSessionCookie, readCookie, SESSION_COOKIE } from "@/lib/auth/session";
import { deleteSession } from "@/lib/auth/store";
import { serverError } from "@/lib/http";

/** Deletes the session on the server and clears the cookie. Safe to call when already logged out. */
export async function POST(request: Request) {
  try {
    const token = readCookie(request, SESSION_COOKIE);
    if (token) await deleteSession(token);
    return new Response(null, { status: 204, headers: { "set-cookie": clearSessionCookie(request) } });
  } catch (error) {
    return serverError(error);
  }
}
