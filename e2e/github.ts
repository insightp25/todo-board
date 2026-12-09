// Control channel of the fake GitHub started by e2e/server.mjs.
export const GITHUB_ORIGIN = `http://127.0.0.1:${process.env.E2E_GITHUB_PORT ?? "3199"}`;

/** The next login (through /auth/github) will be this fake GitHub user. */
export async function loginAsNext(login: "e2e-user" | "second-user") {
  const res = await fetch(`${GITHUB_ORIGIN}/__identity?login=${login}`, { method: "POST" });
  if (!res.ok) throw new Error(`could not select ${login}`);
}
