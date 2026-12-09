// Starts an in-memory MongoDB and a production Next.js server wired to it.
// Used by Playwright's webServer. It never touches the cloud database: the
// connection settings are set here and override anything in .env.local.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { MongoMemoryServer } from "mongodb-memory-server";
import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, startFakeGithub } from "./fake-github.mjs";

const PORT = process.env.E2E_PORT ?? "3100";
const GITHUB_PORT = process.env.E2E_GITHUB_PORT ?? "3199";
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");

const mongo = await MongoMemoryServer.create();
const uri = mongo.getUri();
if (!uri.startsWith("mongodb://127.0.0.1")) {
  await mongo.stop();
  throw new Error(`Refusing to run e2e against a non-local database: ${uri}`);
}

// Login talks to a local fake GitHub, never to github.com.
const fakeGithub = await startFakeGithub(Number(GITHUB_PORT), `http://127.0.0.1:${PORT}`);
const github = `http://127.0.0.1:${GITHUB_PORT}`;

const env = {
  ...process.env,
  MONGODB_URI: uri,
  MONGODB_DB: "todo_e2e",
  PORT,
  GITHUB_CLIENT_ID: FAKE_CLIENT_ID,
  GITHUB_CLIENT_SECRET: FAKE_CLIENT_SECRET,
  GITHUB_AUTHORIZE_URL: `${github}/login/oauth/authorize`,
  GITHUB_TOKEN_URL: `${github}/login/oauth/access_token`,
  GITHUB_API_URL: `${github}/api`,
  AUTH_BASE_URL: `http://127.0.0.1:${PORT}`,
};

function next(args) {
  return spawn(process.execPath, [nextBin, ...args], { stdio: "inherit", env });
}

async function shutdown(code) {
  fakeGithub.close();
  await mongo.stop().catch(() => {});
  process.exit(code);
}

const build = next(["build"]);
build.on("exit", (code) => {
  if (code !== 0) {
    console.error(`next build failed (exit ${code})`);
    void shutdown(code ?? 1);
    return;
  }
  const server = next(["start", "-p", PORT]);
  server.on("exit", (c) => void shutdown(c ?? 0));
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.kill(signal);
    });
  }
});
