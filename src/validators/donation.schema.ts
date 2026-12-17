import { z } from "zod";
import { BLOOD_GROUPS, DONATION_STATUSES } from "../types/models.js";

const requiredText = (label: string, max = 300) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} is too long`);

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Donation date must be YYYY-MM-DD");
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Donation time must be HH:mm");

export const createDonationSchema = z.object({
  recipientName: requiredText("Recipient name", 120),
  recipientDistrict: requiredText("Recipient district", 120),
  recipientUpazila: requiredText("Recipient upazila", 120),
  hospitalName: requiredText("Hospital name", 180),
  fullAddress: requiredText("Full address", 300),
  bloodGroup: z.enum(BLOOD_GROUPS),
  donationDate: date,
  donationTime: time,
  requestMessage: requiredText("Request message", 1000),
});

export const updateDonationSchema = createDonationSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: "Provide at least one field to update" }
);

export const donationStatusSchema = z.object({
  status: z.enum(DONATION_STATUSES),
});

export const donationQuerySchema = z.object({
  status: z.enum(DONATION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.enum(["newest", "oldest"]).optional(),
});
