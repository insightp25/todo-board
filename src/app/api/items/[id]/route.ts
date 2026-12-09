import { requireUser } from "@/lib/auth/session";
import { deleteItem, getItemsCollection, isValidId, updateItem } from "@/lib/items";
import {
  badRequest,
  json,
  notFound,
  readJson,
  serverError,
  validationError,
} from "@/lib/http";
import { updateItemSchema } from "@/lib/schema";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;

    const { id } = await params;
    if (!isValidId(id)) return badRequest("Invalid item id");

    const body = await readJson(request);
    if (body === null) return badRequest("Request body must be valid JSON");

    const patch = updateItemSchema.safeParse(body);
    if (!patch.success) return validationError(patch.error);

    const col = await getItemsCollection();
    const result = await updateItem(col, auth.user._id, id, patch.data);
    if (result.ok) return json(result.item);
    if (result.reason === "not-found") return notFound();
    return badRequest(result.message);
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;

    const { id } = await params;
    if (!isValidId(id)) return badRequest("Invalid item id");

    const col = await getItemsCollection();
    return (await deleteItem(col, auth.user._id, id)) ? json({ id }) : notFound();
  } catch (error) {
    return serverError(error);
  }
}
