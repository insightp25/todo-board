// A stand-in for github.com used only by the e2e server: authorize page,
// token exchange and the /user API. It listens on 127.0.0.1 and nothing else.
import { createServer } from "node:http";

export const FAKE_CLIENT_ID = "e2e-client";
export const FAKE_CLIENT_SECRET = "e2e-secret"; // test-only value, unrelated to any real OAuth App

export const FAKE_USERS = {
  "e2e-user": { id: 9001, login: "e2e-user" },
  "second-user": { id: 9002, login: "second-user" },
};

// 1x1 transparent PNG, so avatar <img> requests succeed.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

export function startFakeGithub(port, appOrigin) {
  let current = "e2e-user"; // who the next authorize call logs in as
  let counter = 0;
  const codes = new Map(); // code -> login, single use
  const origin = `http://127.0.0.1:${port}`;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    const send = (status, body, type = "application/json") => {
      res.writeHead(status, { "content-type": type });
      res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    const readBody = async () => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      try {
        return JSON.parse(raw);
      } catch {
        return {};
      }
    };

    if (url.pathname === "/__identity" && req.method === "POST") {
      const login = url.searchParams.get("login");
      if (!login || !FAKE_USERS[login]) return send(400, { error: "unknown login" });
      current = login;
      return send(200, { login });
    }

    if (url.pathname === "/login/oauth/authorize") {
      const redirect = url.searchParams.get("redirect_uri") ?? "";
      if (url.searchParams.get("client_id") !== FAKE_CLIENT_ID) return send(400, { error: "bad client_id" });
      if (!redirect.startsWith(`${appOrigin}/`)) return send(400, { error: "bad redirect_uri" });
      const code = `code-${++counter}`;
      codes.set(code, current);
      const back = new URL(redirect);
      back.searchParams.set("code", code);
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }

    if (url.pathname === "/login/oauth/access_token" && req.method === "POST") {
      const body = await readBody();
      if (body.client_id !== FAKE_CLIENT_ID || body.client_secret !== FAKE_CLIENT_SECRET) {
        return send(200, { error: "incorrect_client_credentials" });
      }
      const login = codes.get(body.code);
      codes.delete(body.code);
      if (!login) return send(200, { error: "bad_verification_code" });
      return send(200, { access_token: `tok-${login}`, token_type: "bearer" });
    }

    if (url.pathname === "/api/user") {
      const login = /^Bearer tok-(.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const user = login && FAKE_USERS[login];
      if (!user) return send(401, { message: "Bad credentials" });
      return send(200, { id: user.id, login: user.login, avatar_url: `${origin}/avatars/${user.login}.png` });
    }

    if (url.pathname.startsWith("/avatars/")) return send(200, PNG, "image/png");
    send(404, { error: "not found" });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
