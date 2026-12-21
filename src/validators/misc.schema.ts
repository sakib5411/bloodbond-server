import { z } from "zod";
import { BLOOD_GROUPS } from "../types/models.js";

export const donorSearchSchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS),
  district: z.string().trim().min(1, "Select a district"),
  upazila: z.string().trim().min(1, "Select an upazila"),
});

export const contactSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  email: z.email("Enter a valid email"),
  message: z.string().trim().min(10, "Message must be at least 10 characters").max(2000),
});

export const fundCheckoutSchema = z.object({
  amount: z.number().int().min(100, "Minimum funding amount is 100 BDT").max(1_000_000),
  gateway: z.enum(["sslcommerz", "stripe"]).default("sslcommerz"),
});

export const chatSchema = z.object({
  message: z.string().trim().min(1, "Ask a question first").max(1000),
});
