/**
 * GitHub OAuth settings. The client id and secret come from the environment only;
 * the endpoint URLs can be overridden so tests can point at a local fake GitHub.
 */
export class AuthConfigError extends Error {
  constructor(name: string) {
    super(`${name} is not set. Create a GitHub OAuth App and add it to your environment (see docs/AUTH.md).`);
    this.name = "AuthConfigError";
  }
}

export interface GithubConfig {
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  apiUrl: string;
}

function required(name: "GITHUB_CLIENT_ID" | "GITHUB_CLIENT_SECRET"): string {
  const value = process.env[name];
  if (!value) throw new AuthConfigError(name);
  return value;
}

export function githubConfig(): GithubConfig {
  return {
    clientId: required("GITHUB_CLIENT_ID"),
    clientSecret: required("GITHUB_CLIENT_SECRET"),
    authorizeUrl: process.env.GITHUB_AUTHORIZE_URL || "https://github.com/login/oauth/authorize",
    tokenUrl: process.env.GITHUB_TOKEN_URL || "https://github.com/login/oauth/access_token",
    apiUrl: process.env.GITHUB_API_URL || "https://api.github.com",
  };
}

/** Where GitHub sends the user back. AUTH_BASE_URL wins, for deployments behind a proxy. */
export function callbackUrl(request: Request): string {
  const base = process.env.AUTH_BASE_URL || new URL(request.url).origin;
  return new URL("/auth/github/callback", base).toString();
}

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const STATE_TTL_SECONDS = 10 * 60;
