import type { Express } from "express";
import { env } from "../config/env.js";
import { HttpError } from "../middleware/error.js";

/** Streams an uploaded buffer to ImgBB and returns the hosted image URL. */
export async function uploadToImgbb(file: Express.Multer.File): Promise<string> {
  if (!env.imgbbApiKey) {
    throw new HttpError(503, "Image upload is not configured on the server yet");
  }

  const body = new URLSearchParams();
  body.set("key", env.imgbbApiKey);
  body.set("image", file.buffer.toString("base64"));

  let response: globalThis.Response;
  try {
    response = await fetch("https://api.imgbb.com/1/upload", { method: "POST", body });
  } catch {
    throw new HttpError(502, "Could not reach the image hosting service");
  }

  const result = (await response.json().catch(() => null)) as
    | { success?: boolean; data?: { url?: string }; error?: { message?: string } }
    | null;

  if (!response.ok || !result?.success || !result.data?.url) {
    throw new HttpError(400, result?.error?.message ?? "Image upload failed");
  }
  return result.data.url;
}
