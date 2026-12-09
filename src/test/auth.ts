import { SESSION_COOKIE } from "@/lib/auth/session";
import { createSession, upsertUser, type GithubProfile } from "@/lib/auth/store";

export const ALICE: GithubProfile = { githubId: 1001, username: "alice", avatarUrl: "https://avatars.test/alice.png" };
export const BOB: GithubProfile = { githubId: 1002, username: "bob", avatarUrl: "https://avatars.test/bob.png" };

/** Creates the user and a session; `cookie` is the header value a browser would send. */
export async function loginAs(profile: GithubProfile = ALICE) {
  const user = await upsertUser(profile);
  const { token } = await createSession(user._id);
  return { user, token, cookie: `${SESSION_COOKIE}=${token}` };
}
