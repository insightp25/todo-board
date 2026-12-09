import { requireUser } from "@/lib/auth/session";
import { json, serverError } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;
    return json({ username: auth.user.username, avatarUrl: auth.user.avatarUrl });
  } catch (error) {
    return serverError(error);
  }
}
