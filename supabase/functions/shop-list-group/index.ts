import { generateJson } from "../_shared/gemini.ts";
import { preflight, requireCustomer, respond, statusForError } from "../_shared/http.ts";

const GROUPS = [
  "Fresh and bakery",
  "Cold drinks and juices",
  "Canned and dry goods",
  "Cooking and pantry",
  "Household and cleaning",
  "Toiletries and personal care",
  "Snacks and sweets",
  "Hubbly and smoking accessories",
  "Liquor (18+)",
  "Live poultry",
  "Other",
] as const;

type Input = { listId?: unknown; items?: unknown };
type GroupResult = { item_id: string; group: string };

function validateGroups(value: unknown): GroupResult[] {
  if (!Array.isArray(value)) throw new Error("Expected a group for each item.");
  return value.map((entry) => {
    if (!entry || typeof entry !== "object") throw new Error("Each group must be an object.");
    const row = entry as Record<string, unknown>;
    if (typeof row.item_id !== "string" || !row.item_id) throw new Error("Every group needs an item ID.");
    return { item_id: row.item_id, group: GROUPS.includes(row.group as typeof GROUPS[number]) ? row.group as string : "Other" };
  });
}

Deno.serve(async (request) => {
  const preflightResponse = preflight(request);
  if (preflightResponse) return preflightResponse;
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  try {
    const input = await request.json() as Input;
    if (typeof input.listId !== "string" || !Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) {
      return respond({ error: "Choose between one and 100 list items to group." }, 400);
    }
    const { admin, user } = await requireCustomer(request, input.listId, true);
    const { data: items, error: itemsError } = await admin.from("shop_list_items")
      .select("id,name").eq("list_id", input.listId).order("sort_order");
    if (itemsError) throw itemsError;
    const itemById = new Map((items ?? []).map((item) => [item.id, item]));
    const submitted = input.items.filter((item): item is { id: string; name: string } =>
      Boolean(item) && typeof item === "object"
      && typeof (item as Record<string, unknown>).id === "string"
      && typeof (item as Record<string, unknown>).name === "string");
    if (!submitted.length || submitted.length !== itemById.size
      || new Set(submitted.map((item) => item.id)).size !== submitted.length
      || submitted.some((item) => itemById.get(item.id)?.name !== item.name)) {
      return respond({ error: "Refresh your list before grouping these items." }, 409);
    }
    const prompt = `Group each shopping item into exactly one section from this list: ${GROUPS.join("; ")}. Return only a JSON array of objects with item_id and group. Use Other when uncertain. Items: ${JSON.stringify(submitted)}`;
    const grouped = await generateJson([{ text: prompt }], validateGroups);
    const validIds = new Set(submitted.map((item) => item.id));
    const groupById = new Map(grouped
      .filter((entry) => validIds.has(entry.item_id))
      .map((entry) => [entry.item_id, entry.group]));
    const groupedItems = submitted.map((item) => ({
      itemId: item.id,
      group: groupById.get(item.id) ?? "Other",
    }));
    const orderedGroups = [...new Set(groupedItems.map((item) => item.group))];
    const { error: saveError } = await admin.rpc("set_shop_list_groups", {
      p_list_id: input.listId,
      p_owner: user.id,
      p_groups: orderedGroups.map((name, sort_order) => ({
        name,
        sort_order,
        item_ids: groupedItems.filter((item) => item.group === name).map((item) => item.itemId),
      })),
    });
    if (saveError) throw saveError;
    return respond({ groups: submitted.map((item) => ({ item_id: item.id, group: groupById.get(item.id) ?? "Other" })) });
  } catch (error) {
    const status = statusForError(error);
    return respond({ error: error instanceof Error ? error.message : "Could not group these items." }, status);
  }
});
