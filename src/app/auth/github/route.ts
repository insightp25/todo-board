import { randomBytes } from "node:crypto";
import { callbackUrl, githubConfig } from "@/lib/auth/config";
import { stateCookie } from "@/lib/auth/session";

/** Starts the login: remember a random state, then send the browser to GitHub. */
export async function GET(request: Request) {
  let config;
  try {
    config = githubConfig();
  } catch {
    return new Response(null, { status: 302, headers: { location: "/?auth_error=config" } });
  }

  const state = randomBytes(16).toString("base64url");
  const authorize = new URL(config.authorizeUrl);
  authorize.searchParams.set("client_id", config.clientId);
  authorize.searchParams.set("redirect_uri", callbackUrl(request));
  authorize.searchParams.set("state", state);
  // Without this, GitHub silently signs in again whenever the browser still has a github.com
  // session and the app is already authorized, so logging out of the app would not ask anything.
  // With it, GitHub shows its account picker on every login.
  authorize.searchParams.set("prompt", "select_account");

  const headers = new Headers({ location: authorize.toString() });
  headers.append("set-cookie", stateCookie(state, request));
  return new Response(null, { status: 302, headers });
}
