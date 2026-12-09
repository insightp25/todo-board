import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { request, type FullConfig } from "@playwright/test";
import { loginAsNext } from "./github";

/** Walks the real OAuth redirects against the fake GitHub and saves the session cookie. */
export default async function globalSetup(config: FullConfig) {
  const { baseURL, storageState } = config.projects[0].use;
  const file = String(storageState);
  mkdirSync(dirname(file), { recursive: true });

  await loginAsNext("e2e-user");
  const context = await request.newContext({ baseURL });
  const login = await context.get("/auth/github"); // follows: GitHub authorize -> callback -> /
  if (!login.ok()) throw new Error(`login flow failed: ${login.status()}`);
  const me = await context.get("/api/me");
  if (me.status() !== 200) throw new Error(`not logged in after the flow: ${me.status()}`);
  await context.storageState({ path: file });
  await context.dispose();
}
