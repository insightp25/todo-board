import { timingSafeEqual } from "node:crypto";
import { callbackUrl } from "@/lib/auth/config";
import { exchangeCode, fetchProfile, GithubError } from "@/lib/auth/github";
import {
  clearStateCookie,
  readCookie,
  sessionCookie,
  STATE_COOKIE,
} from "@/lib/auth/session";
import { createSession, upsertUser } from "@/lib/auth/store";

type Reason = "denied" | "state" | "code" | "exchange" | "profile" | "config" | "server";

function redirect(request: Request, to: string, cookies: string[]): Response {
  const headers = new Headers({ location: to });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(null, { status: 302, headers });
}

const fail = (request: Request, reason: Reason) =>
  redirect(request, `/?auth_error=${reason}`, [clearStateCookie(request)]);

function sameState(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.get("error")) return fail(request, "denied");

  const state = params.get("state");
  const expected = readCookie(request, STATE_COOKIE);
  if (!state || !expected || !sameState(state, expected)) return fail(request, "state");

  const code = params.get("code");
  if (!code) return fail(request, "code");

  try {
    const accessToken = await exchangeCode(code, callbackUrl(request));
    const profile = await fetchProfile(accessToken);
    const user = await upsertUser(profile);
    const { token } = await createSession(user._id);
    return redirect(request, "/", [sessionCookie(token, request), clearStateCookie(request)]);
  } catch (error) {
    if (error instanceof GithubError) return fail(request, error.stage);
    if (error instanceof Error && error.name === "AuthConfigError") return fail(request, "config");
    console.error("[auth] callback failed", error);
    return fail(request, "server");
  }
}
