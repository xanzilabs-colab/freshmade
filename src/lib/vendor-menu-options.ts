import { z } from "zod";

export const VendorOptionGroupsSchema = z.array(z.object({
  name: z.string().trim().min(1).max(60),
  selectionType: z.enum(["single", "multiple"]),
  required: z.boolean(),
  maxSelections: z.number().int().min(1).max(20).nullable(),
  options: z.array(z.object({
    name: z.string().trim().min(1).max(60),
    priceDeltaCents: z.number().int().min(0).max(1_000_000),
  })).min(1).max(20),
})).max(8).superRefine((groups, context) => {
  const names = new Set<string>();
  groups.forEach((group, groupIndex) => {
    const normalizedName = group.name.toLocaleLowerCase();
    if (names.has(normalizedName)) context.addIssue({ code: "custom", path: [groupIndex, "name"], message: "Option group names must be unique." });
    names.add(normalizedName);
    if (group.selectionType === "single" && group.maxSelections !== null && group.maxSelections !== 1) {
      context.addIssue({ code: "custom", path: [groupIndex, "maxSelections"], message: "Single-choice groups can only allow one selection." });
    }
    const optionNames = new Set<string>();
    group.options.forEach((option, optionIndex) => {
      const normalizedOptionName = option.name.toLocaleLowerCase();
      if (optionNames.has(normalizedOptionName)) {
        context.addIssue({ code: "custom", path: [groupIndex, "options", optionIndex, "name"], message: "Option names must be unique within a group." });
      }
      optionNames.add(normalizedOptionName);
    });
  });
});

export type VendorOptionGroupInput = z.infer<typeof VendorOptionGroupsSchema>[number];

export function optionGroupsForRpc(groups: VendorOptionGroupInput[]) {
  return groups.map((group) => ({
    name: group.name,
    selection_type: group.selectionType,
    is_required: group.required,
    max_selections: group.maxSelections,
    options: group.options.map((option) => ({
      name: option.name,
      price_delta_cents: option.priceDeltaCents,
    })),
  }));
}
