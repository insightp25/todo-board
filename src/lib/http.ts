import type { ZodError } from "zod";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

export function badRequest(message: string, issues?: unknown): Response {
  return json({ error: message, ...(issues ? { issues } : {}) }, 400);
}

export function notFound(message = "Item not found"): Response {
  return json({ error: message }, 404);
}

export function validationError(error: ZodError): Response {
  return badRequest(
    "Validation failed",
    error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  );
}

/** Parses a JSON body; returns null when the body is missing or malformed. */
export async function readJson(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** Next.js ends a prerender by throwing a special error; it must not be turned into a 500. */
const isNextControlFlow = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "digest" in error &&
  typeof error.digest === "string" &&
  /^(NEXT_|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(error.digest);

export function serverError(error: unknown): Response {
  if (isNextControlFlow(error)) throw error;
  console.error("[api] unexpected error", error);
  return json({ error: "Internal server error" }, 500);
}
