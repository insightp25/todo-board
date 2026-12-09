import { z } from "zod";
import { githubConfig } from "./config";
import type { GithubProfile } from "./store";

export class GithubError extends Error {
  constructor(
    readonly stage: "exchange" | "profile",
    message: string,
  ) {
    super(message);
    this.name = "GithubError";
  }
}

const tokenSchema = z.object({ access_token: z.string().min(1) });
const profileSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  avatar_url: z.string().min(1),
});

/** Trades the one-time `code` from the callback for an access token. */
export async function exchangeCode(code: string, redirectUri: string): Promise<string> {
  const config = githubConfig();
  let response: Response;
  try {
    response = await fetch(config.tokenUrl, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
    });
  } catch {
    throw new GithubError("exchange", "could not reach GitHub");
  }
  // GitHub answers 200 with {error} for a bad or reused code.
  const parsed = response.ok ? tokenSchema.safeParse(await response.json().catch(() => null)) : null;
  if (!parsed?.success) throw new GithubError("exchange", "GitHub refused the code");
  return parsed.data.access_token;
}

export async function fetchProfile(accessToken: string): Promise<GithubProfile> {
  const config = githubConfig();
  let response: Response;
  try {
    response = await fetch(`${config.apiUrl}/user`, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${accessToken}`,
        "user-agent": "todo-board",
      },
      cache: "no-store",
    });
  } catch {
    throw new GithubError("profile", "could not reach GitHub");
  }
  const parsed = response.ok ? profileSchema.safeParse(await response.json().catch(() => null)) : null;
  if (!parsed?.success) throw new GithubError("profile", "GitHub returned no usable profile");
  return { githubId: parsed.data.id, username: parsed.data.login, avatarUrl: parsed.data.avatar_url };
}
