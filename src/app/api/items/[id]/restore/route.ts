import { requireUser } from "@/lib/auth/session";
import { getItemsCollection, isValidId, restoreItem } from "@/lib/items";
import { badRequest, json, notFound, serverError } from "@/lib/http";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;

    const { id } = await params;
    if (!isValidId(id)) return badRequest("Invalid item id");

    const col = await getItemsCollection();
    const result = await restoreItem(col, auth.user._id, id);
    if (result.ok) return json(result.item);
    if (result.reason === "expired") {
      return json({ error: "복구할 수 있는 시간이 지났습니다." }, 409);
    }
    return notFound("Deleted item not found");
  } catch (error) {
    return serverError(error);
  }
}
