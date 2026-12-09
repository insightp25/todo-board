import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { closeAllClients, getDb } from "../db";
import { GET as START } from "@/app/auth/github/route";
import { GET as CALLBACK } from "@/app/auth/github/callback/route";
import { POST as LOGOUT } from "@/app/auth/logout/route";
import { GET as ME } from "@/app/api/me/route";
import { GET as LIST } from "@/app/api/items/route";
import { SESSION_COOKIE, STATE_COOKIE } from "./session";
import { SESSIONS, USERS } from "./store";

let server: MongoMemoryServer;
const SECRET = "s3cr3t-value-from-env";

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "todo_auth_routes_test";
  process.env.GITHUB_CLIENT_ID = "test-client-id";
  process.env.GITHUB_CLIENT_SECRET = SECRET;
  delete process.env.GITHUB_AUTHORIZE_URL;
  delete process.env.GITHUB_TOKEN_URL;
  delete process.env.GITHUB_API_URL;
  delete process.env.AUTH_BASE_URL;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await closeAllClients();
  await server.stop();
});
beforeEach(async () => {
  const db = await getDb();
  await db.collection(USERS).deleteMany({});
  await db.collection(SESSIONS).deleteMany({});
});
afterEach(() => vi.unstubAllGlobals());

interface GithubStub {
  token?: Response | "network";
  profile?: Response | "network";
}

/** Stands in for github.com; any other URL fails the test. */
function stubGithub(stub: GithubStub = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "https://github.com/login/oauth/access_token") {
      if (stub.token === "network") throw new TypeError("offline");
      return stub.token ?? Response.json({ access_token: "gho_token" });
    }
    if (url === "https://api.github.com/user") {
      if (stub.profile === "network") throw new TypeError("offline");
      return (
        stub.profile ??
        Response.json({ id: 4242, login: "octocat", avatar_url: "https://avatars.githubusercontent.com/u/4242" })
      );
    }
    throw new Error(`unexpected fetch to ${url}`);
  });
  return calls;
}

const setCookies = (res: Response) => res.headers.getSetCookie();
const cookieValue = (res: Response, name: string) =>
  setCookies(res).find((c) => c.startsWith(`${name}=`))?.split(";")[0].slice(name.length + 1) ?? null;

async function begin(base = "http://localhost:3000") {
  const res = await START(new Request(`${base}/auth/github`));
  const location = new URL(res.headers.get("location")!);
  return { res, location, state: location.searchParams.get("state")! };
}

const callback = (query: string, cookie?: string, base = "http://localhost:3000") =>
  CALLBACK(new Request(`${base}/auth/github/callback?${query}`, { headers: cookie ? { cookie } : {} }));

describe("GET /auth/github", () => {
  it("redirects to GitHub with client_id, redirect_uri and a random state, and remembers the state", async () => {
    const { res, location, state } = await begin();
    expect(res.status).toBe(302);
    expect(`${location.origin}${location.pathname}`).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe("test-client-id");
    expect(location.searchParams.get("redirect_uri")).toBe("http://localhost:3000/auth/github/callback");
    expect(state.length).toBeGreaterThanOrEqual(16);
    const cookie = setCookies(res).find((c) => c.startsWith(`${STATE_COOKIE}=`))!;
    expect(cookie).toContain(`${STATE_COOKIE}=${state}`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\/auth/);
    expect(cookie).toMatch(/Max-Age=600/);
  });

  it("asks GitHub to show its account picker, so logging in again is never silent", async () => {
    const { location } = await begin();
    expect(location.searchParams.get("prompt")).toBe("select_account");
  });

  it("uses a new state every time and never puts the client secret in the URL", async () => {
    const a = await begin();
    const b = await begin();
    expect(a.state).not.toBe(b.state);
    expect(a.location.toString()).not.toContain(SECRET);
  });

  it("honours AUTH_BASE_URL for the callback address", async () => {
    process.env.AUTH_BASE_URL = "https://todo.example.com";
    try {
      expect((await begin()).location.searchParams.get("redirect_uri")).toBe(
        "https://todo.example.com/auth/github/callback",
      );
    } finally {
      delete process.env.AUTH_BASE_URL;
    }
  });

  it("goes back to the app with a config error when the credentials are missing", async () => {
    const id = process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_ID;
    try {
      const res = await START(new Request("http://localhost:3000/auth/github"));
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/?auth_error=config");
    } finally {
      process.env.GITHUB_CLIENT_ID = id;
    }
  });
});

describe("GET /auth/github/callback: rejections", () => {
  const sessionsCount = async () => (await getDb()).collection(SESSIONS).countDocuments();

  it.each([
    ["GitHub reported an error", "error=access_denied&state=x", "x", "denied"],
    ["the state does not match", "code=abc&state=wrong", "right", "state"],
    ["no state comes back", "code=abc", "right", "state"],
    ["no state cookie was kept", "code=abc&state=right", undefined, "state"],
    ["the code is missing", "state=right", "right", "code"],
  ])("refuses when %s, creating no session", async (_n, query, cookieState, reason) => {
    const calls = stubGithub();
    const res = await callback(query, cookieState ? `${STATE_COOKIE}=${cookieState}` : undefined);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/?auth_error=${reason}`);
    expect(cookieValue(res, SESSION_COOKIE)).toBeNull();
    expect(await sessionsCount()).toBe(0);
    expect(calls).toHaveLength(0); // GitHub is not even contacted
  });

  it("refuses when GitHub rejects the code", async () => {
    stubGithub({ token: Response.json({ error: "bad_verification_code" }) });
    const { state } = await begin();
    const res = await callback(`code=used&state=${state}`, `${STATE_COOKIE}=${state}`);
    expect(res.headers.get("location")).toBe("/?auth_error=exchange");
    expect(await sessionsCount()).toBe(0);
  });

  it.each([
    ["the token request fails", { token: "network" as const }, "exchange"],
    ["GitHub answers 500 for the token", { token: new Response("no", { status: 500 }) }, "exchange"],
    ["the profile request fails", { profile: "network" as const }, "profile"],
    ["the profile is malformed", { profile: Response.json({ id: "nope" }) }, "profile"],
    ["the profile call is unauthorized", { profile: new Response("{}", { status: 401 }) }, "profile"],
  ])("maps a failure when %s to auth_error=%s", async (_n, stub, reason) => {
    stubGithub(stub);
    const { state } = await begin();
    const res = await callback(`code=abc&state=${state}`, `${STATE_COOKIE}=${state}`);
    expect(res.headers.get("location")).toBe(`/?auth_error=${reason}`);
    expect(await sessionsCount()).toBe(0);
    expect(await (await getDb()).collection(USERS).countDocuments()).toBe(0);
  });

  it("always clears the state cookie so it cannot be replayed", async () => {
    stubGithub();
    const res = await callback("code=abc&state=bad", `${STATE_COOKIE}=other`);
    expect(setCookies(res).find((c) => c.startsWith(`${STATE_COOKIE}=;`))).toMatch(/Max-Age=0/);
  });
});

describe("GET /auth/github/callback: success", () => {
  async function login(base = "http://localhost:3000") {
    const { state } = await begin(base);
    return callback(`code=good&state=${state}`, `${STATE_COOKIE}=${state}`, base);
  }

  it("stores username and avatar_url, sets the session cookie and returns to /", async () => {
    const calls = stubGithub();
    const res = await login();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");

    const user = await (await getDb()).collection(USERS).findOne({ githubId: 4242 });
    expect(user).toMatchObject({ username: "octocat", avatarUrl: "https://avatars.githubusercontent.com/u/4242" });

    const cookie = setCookies(res).find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\/;/);
    expect(cookie).toMatch(/Max-Age=604800/);
    expect(cookie).not.toMatch(/Secure/); // plain http on localhost

    // The code went to GitHub together with the secret from the environment, in the body only.
    const tokenCall = calls.find((c) => c.url.endsWith("/access_token"))!;
    expect(JSON.parse(String(tokenCall.init?.body))).toMatchObject({
      client_id: "test-client-id",
      client_secret: SECRET,
      code: "good",
    });
    expect(tokenCall.url).not.toContain(SECRET);
  });

  it("marks the cookie Secure over https", async () => {
    stubGithub();
    const res = await login("https://todo.example.com");
    expect(setCookies(res).find((c) => c.startsWith(`${SESSION_COOKIE}=`))).toMatch(/Secure/);
  });

  it("logs the same GitHub user into the same account, refreshing the profile", async () => {
    stubGithub();
    await login();
    stubGithub({ profile: Response.json({ id: 4242, login: "octocat-2", avatar_url: "https://a.test/new.png" }) });
    await login();
    const users = await (await getDb()).collection(USERS).find().toArray();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ username: "octocat-2", avatarUrl: "https://a.test/new.png" });
  });

  it("the new session works for /api/me and /api/items", async () => {
    stubGithub();
    const cookie = `${SESSION_COOKIE}=${cookieValue(await login(), SESSION_COOKIE)}`;
    const me = await ME(new Request("http://localhost:3000/api/me", { headers: { cookie } }));
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/4242",
    });
    const items = await LIST(
      new Request("http://localhost:3000/api/items?period=day&periodKey=2026-12-05", { headers: { cookie } }),
    );
    expect(items.status).toBe(200);
  });
});

describe("POST /auth/logout and /api/me", () => {
  it("/api/me answers 401 without a session", async () => {
    expect((await ME(new Request("http://localhost:3000/api/me"))).status).toBe(401);
  });

  it("deletes the session, expires the cookie, and the old cookie stops working everywhere", async () => {
    stubGithub();
    const { state } = await begin();
    const login = await callback(`code=good&state=${state}`, `${STATE_COOKIE}=${state}`);
    const cookie = `${SESSION_COOKIE}=${cookieValue(login, SESSION_COOKIE)}`;
    const db = await getDb();
    expect(await db.collection(SESSIONS).countDocuments()).toBe(1);

    const out = await LOGOUT(new Request("http://localhost:3000/auth/logout", { method: "POST", headers: { cookie } }));
    expect(out.status).toBe(204);
    expect(setCookies(out)[0]).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Max-Age=0`));
    expect(await db.collection(SESSIONS).countDocuments()).toBe(0);

    const after = await ME(new Request("http://localhost:3000/api/me", { headers: { cookie } }));
    expect(after.status).toBe(401);
  });

  it("is harmless when nobody is logged in", async () => {
    const res = await LOGOUT(new Request("http://localhost:3000/auth/logout", { method: "POST" }));
    expect(res.status).toBe(204);
  });
});


describe("malformed cookies", () => {
  it("count as no cookie: /api/me answers 401 and the callback redirects, never a 500", async () => {
    const bad = { cookie: `${SESSION_COOKIE}=%E0%A4%A; ${STATE_COOKIE}=%E0%A4%A` };
    expect((await ME(new Request("http://t/api/me", { headers: bad }))).status).toBe(401);
    const res = await CALLBACK(new Request("http://t/auth/github/callback?code=c&state=s", { headers: bad }));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("auth_error=state");
  });
});
