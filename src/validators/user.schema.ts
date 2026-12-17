import { z } from "zod";
import { BLOOD_GROUPS, USER_ROLES, USER_STATUSES } from "../types/models.js";

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(120).optional(),
    image: z.string().trim().max(500).optional(),
    bloodGroup: z.enum(BLOOD_GROUPS).optional(),
    district: z.string().trim().max(120).optional(),
    upazila: z.string().trim().max(120).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update",
  });

export const userStatusSchema = z.object({ status: z.enum(USER_STATUSES) });
export const userRoleSchema = z.object({ role: z.enum(USER_ROLES) });
export const userQuerySchema = z.object({
  status: z.enum(USER_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
