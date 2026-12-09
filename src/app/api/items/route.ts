import { requireUser } from "@/lib/auth/session";
import { createItem, getItemsCollection, listItems } from "@/lib/items";
import { badRequest, json, readJson, serverError, validationError } from "@/lib/http";
import { createItemSchema, listQuerySchema } from "@/lib/schema";

export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;

    const params = new URL(request.url).searchParams;
    const query = listQuerySchema.safeParse({
      period: params.get("period") ?? undefined,
      periodKey: params.get("periodKey") ?? undefined,
    });
    if (!query.success) return validationError(query.error);

    const col = await getItemsCollection();
    return json(await listItems(col, auth.user._id, query.data.period, query.data.periodKey));
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;

    const body = await readJson(request);
    if (body === null) return badRequest("Request body must be valid JSON");

    const input = createItemSchema.safeParse(body);
    if (!input.success) return validationError(input.error);

    const col = await getItemsCollection();
    const created = await createItem(col, auth.user._id, input.data);
    return created.ok ? json(created.item, 201) : badRequest(created.message);
  } catch (error) {
    return serverError(error);
  }
}
