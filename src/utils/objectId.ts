import { ObjectId } from "mongodb";
import { HttpError } from "../middleware/error.js";

/** Turns a route param into an ObjectId, returning a clean 400 for bad input. */
export function toObjectId(value: string): ObjectId {
  if (!ObjectId.isValid(value)) {
    throw new HttpError(400, "Invalid id format");
  }
  return new ObjectId(value);
}
