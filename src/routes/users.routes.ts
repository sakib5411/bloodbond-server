import { Router, type Request } from "express";
import type { Filter } from "mongodb";
import { usersCollection } from "../db/collections.js";
import { verifyAdmin, verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { queryInt, validateBody } from "../middleware/validate.js";
import type { UserDoc, UserStatus } from "../types/models.js";
import { toObjectId } from "../utils/objectId.js";
import { serializeUser } from "../utils/serialize.js";
import { updateProfileSchema, userRoleSchema, userStatusSchema } from "../validators/user.schema.js";

export const usersRouter = Router();

function query(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" && value ? value : undefined;
}

/** Escape user input before using it in a Mongo $regex (avoids ReDoS / pattern injection). */
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Current user's full profile — also used by the client on hard reloads. */
usersRouter.get("/me", verifyToken, async (req, res) => {
  const user = await usersCollection().findOne({ email: req.user!.email });
  if (!user) throw new HttpError(404, "Profile not found");
  res.json({ success: true, data: serializeUser(user) });
});

/** Email is deliberately ignored: it can never be changed from the profile form. */
usersRouter.patch("/me", verifyToken, validateBody(updateProfileSchema), async (req, res) => {
  const { email: _email, role: _role, status: _status, ...allowed } = req.body as Record<
    string,
    unknown
  >;
  const updated = await usersCollection().findOneAndUpdate(
    { email: req.user!.email },
    { $set: { ...allowed, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!updated) throw new HttpError(404, "Profile not found");
  res.json({ success: true, data: serializeUser(updated) });
});

/** Admin: all users with status filtering, search and pagination. */
usersRouter.get("/", verifyToken, verifyAdmin, async (req, res) => {
  const status = query(req, "status");
  const search = query(req, "search");
  const page = queryInt(req.query.page, 1);
  const limit = queryInt(req.query.limit, 10, 1, 50);

  const filter: Filter<UserDoc> = {};
  if (status === "active" || status === "blocked") filter.status = status;
  if (search) {
    const safe = escapeRegex(search);
    filter.$or = [
      { name: { $regex: safe, $options: "i" } },
      { email: { $regex: safe, $options: "i" } },
    ];
  }

  const [docs, total] = await Promise.all([
    usersCollection()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    usersCollection().countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: docs.map(serializeUser),
    meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

/** Admin: block or unblock a user. */
usersRouter.patch(
  "/:id/status",
  verifyToken,
  verifyAdmin,
  validateBody(userStatusSchema),
  async (req, res) => {
    const id = toObjectId(String(req.params.id));
    const user = await usersCollection().findOne({ _id: id });
    if (!user) throw new HttpError(404, "User not found");
    if (user.email === req.user!.email) {
      throw new HttpError(400, "You cannot change your own account status");
    }

    const status = req.body.status as UserStatus;
    const updated = await usersCollection().findOneAndUpdate(
      { _id: id },
      { $set: { status, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
    res.json({
      success: true,
      data: serializeUser(updated!),
      message: status === "blocked" ? "User blocked" : "User unblocked",
    });
  }
);

/** Admin: promote a donor to volunteer, or a donor/volunteer to admin. */
usersRouter.patch(
  "/:id/role",
  verifyToken,
  verifyAdmin,
  validateBody(userRoleSchema),
  async (req, res) => {
    const id = toObjectId(String(req.params.id));
    const user = await usersCollection().findOne({ _id: id });
    if (!user) throw new HttpError(404, "User not found");
    if (user.email === req.user!.email) {
      throw new HttpError(400, "You cannot change your own role");
    }

    const updated = await usersCollection().findOneAndUpdate(
      { _id: id },
      { $set: { role: req.body.role, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
    res.json({
      success: true,
      data: serializeUser(updated!),
      message: `Role updated to ${req.body.role}`,
    });
  }
);
