import { z } from "zod";
import { isValidPeriodKey, type Period } from "./period";

export const PERIODS = ["day", "week", "year"] as const satisfies readonly Period[];
export const STATUSES = ["todo", "doing", "done"] as const;
export type Status = (typeof STATUSES)[number];

export const TITLE_MAX = 200;

export const periodSchema = z.enum(PERIODS);
export const statusSchema = z.enum(STATUSES);

export const titleSchema = z
  .string()
  .trim()
  .min(1, "title is required")
  .max(TITLE_MAX, `title must be at most ${TITLE_MAX} characters`);

const orderSchema = z.number().finite();
const parentIdSchema = z.string().regex(/^[0-9a-f]{24}$/i, "parentId must be an item id");

/** Adds a `periodKey` issue when the key does not fit the period. */
function checkKey(period: Period, periodKey: string, ctx: z.RefinementCtx) {
  if (!isValidPeriodKey(period, periodKey)) {
    ctx.addIssue({
      code: "custom",
      path: ["periodKey"],
      message: `periodKey "${periodKey}" is not a valid ${period} key`,
    });
  }
}

/**
 * POST body. `status` is not accepted from clients: new items are always `todo`
 * (unknown keys are stripped).
 */
export const createItemSchema = z
  .object({
    title: titleSchema,
    period: periodSchema,
    periodKey: z.string(),
    parentId: parentIdSchema.optional(),
  })
  .superRefine((value, ctx) => checkKey(value.period, value.periodKey, ctx));

/**
 * PATCH body. `periodKey` is validated against the stored item's period by the
 * caller via `isValidPeriodKey`, because the period is not part of the body.
 */
export const updateItemSchema = z
  .object({
    title: titleSchema.optional(),
    periodKey: z.string().optional(),
    status: statusSchema.optional(),
    order: orderSchema.optional(),
    /** An item id to link to a parent, or null to unlink. */
    parentId: parentIdSchema.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "at least one field is required",
  });

export const listQuerySchema = z
  .object({
    period: periodSchema,
    periodKey: z.string(),
  })
  .superRefine((value, ctx) => checkKey(value.period, value.periodKey, ctx));

export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
