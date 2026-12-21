import { Router, type Request } from "express";
import { ObjectId, type Filter } from "mongodb";
import { donationsCollection, usersCollection } from "../db/collections.js";
import { verifyAdmin, verifyStaff, verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { validateBody } from "../middleware/validate.js";
import { type DonationDoc, type DonationStatus } from "../types/models.js";
import { toObjectId } from "../utils/objectId.js";
import { serializeDonation, serializePublicDonation } from "../utils/serialize.js";
import {
  createDonationSchema,
  donationQuerySchema,
  donationStatusSchema,
  updateDonationSchema,
} from "../validators/donation.schema.js";

export const donationsRouter = Router();

function listQuery(req: Request) {
  const parsed = donationQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid query parameters");
  }
  const { status, page = 1, limit = 10, sort = "newest" } = parsed.data;
  return { status, page, limit, sort };
}

function withStatus(base: Filter<DonationDoc>, status?: DonationStatus): Filter<DonationDoc> {
  return status ? { ...base, status } : base;
}

// ── Public: only pending requests ──────────────────────────────────
donationsRouter.get("/pending", async (req, res) => {
  const { page, limit, sort } = listQuery(req);
  const filter: Filter<DonationDoc> = { status: "pending" };
  const [docs, total] = await Promise.all([
    donationsCollection()
      .find(filter)
      .sort({ createdAt: sort === "oldest" ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    donationsCollection().countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: docs.map(serializePublicDonation),
    meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// ── Private: my own requests ───────────────────────────────────────
donationsRouter.get("/my", verifyToken, async (req, res) => {
  const { status, page, limit, sort } = listQuery(req);
  const filter = withStatus({ requesterEmail: req.user!.email }, status);
  const [docs, total] = await Promise.all([
    donationsCollection()
      .find(filter)
      .sort({ createdAt: sort === "oldest" ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    donationsCollection().countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: docs.map(serializeDonation),
    meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// ── Staff: every request (admin + volunteer) ───────────────────────
donationsRouter.get("/all", verifyToken, verifyStaff, async (req, res) => {
  const { status, page, limit, sort } = listQuery(req);
  const filter = withStatus({}, status);
  const [docs, total] = await Promise.all([
    donationsCollection()
      .find(filter)
      .sort({ createdAt: sort === "oldest" ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    donationsCollection().countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: docs.map(serializeDonation),
    meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// ── Create a request (active users only; verifyToken enforces status) ─
donationsRouter.post("/", verifyToken, validateBody(createDonationSchema), async (req, res) => {
  const requester = await usersCollection().findOne({ email: req.user!.email });
  if (!requester) throw new HttpError(404, "Requester profile not found");

  const now = new Date();
  const donation: DonationDoc = {
    _id: new ObjectId(),
    requesterName: requester.name,
    requesterEmail: requester.email,
    recipientName: req.body.recipientName,
    recipientDistrict: req.body.recipientDistrict,
    recipientUpazila: req.body.recipientUpazila,
    hospitalName: req.body.hospitalName,
    fullAddress: req.body.fullAddress,
    bloodGroup: req.body.bloodGroup,
    donationDate: req.body.donationDate,
    donationTime: req.body.donationTime,
    requestMessage: req.body.requestMessage,
    status: "pending",
    donorName: null,
    donorEmail: null,
    createdAt: now,
    updatedAt: now,
  };

  await donationsCollection().insertOne(donation);
  res.status(201).json({ success: true, data: serializeDonation(donation) });
});

// ── Details (private) ──────────────────────────────────────────────
donationsRouter.get("/:id", verifyToken, async (req, res) => {
  const donation = await donationsCollection().findOne({ _id: toObjectId(String(req.params.id)) });
  if (!donation) throw new HttpError(404, "Donation request not found");
  res.json({ success: true, data: serializeDonation(donation) });
});

// ── Edit a request: owner or admin only (volunteers are read-only here) ─
donationsRouter.patch(
  "/:id",
  verifyToken,
  validateBody(updateDonationSchema),
  async (req, res) => {
    const id = toObjectId(String(req.params.id));
    const donation = await donationsCollection().findOne({ _id: id });
    if (!donation) throw new HttpError(404, "Donation request not found");
    if (donation.requesterEmail !== req.user!.email && req.user!.role !== "admin") {
      throw new HttpError(403, "You can only edit your own requests");
    }

    const updated = await donationsCollection().findOneAndUpdate(
      { _id: id },
      { $set: { ...req.body, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
    res.json({ success: true, data: serializeDonation(updated!) });
  }
);

// ── Delete a request: owner or admin only, with confirmation on client ─
donationsRouter.delete("/:id", verifyToken, async (req, res) => {
  const id = toObjectId(String(req.params.id));
  const donation = await donationsCollection().findOne({ _id: id });
  if (!donation) throw new HttpError(404, "Donation request not found");
  if (donation.requesterEmail !== req.user!.email && req.user!.role !== "admin") {
    throw new HttpError(403, "You can only delete your own requests");
  }

  await donationsCollection().deleteOne({ _id: id });
  res.json({ success: true, message: "Donation request deleted" });
});

// ── A donor confirms help: pending → inprogress ────────────────────
donationsRouter.post("/:id/donate", verifyToken, async (req, res) => {
  const id = toObjectId(String(req.params.id));
  const donor = await usersCollection().findOne({ email: req.user!.email });
  if (!donor) throw new HttpError(404, "Donor profile not found");

  const updated = await donationsCollection().findOneAndUpdate(
    { _id: id, status: "pending" },
    {
      $set: {
        status: "inprogress",
        donorName: donor.name,
        donorEmail: donor.email,
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    const existing = await donationsCollection().findOne({ _id: id });
    if (!existing) throw new HttpError(404, "Donation request not found");
    throw new HttpError(409, "This request is no longer pending");
  }

  res.json({
    success: true,
    data: serializeDonation(updated),
    message: "Thank you! Your donation is now in progress.",
  });
});

// ── Status transitions ─────────────────────────────────────────────
donationsRouter.patch(
  "/:id/status",
  verifyToken,
  validateBody(donationStatusSchema),
  async (req, res) => {
    const id = toObjectId(String(req.params.id));
    const donation = await donationsCollection().findOne({ _id: id });
    if (!donation) throw new HttpError(404, "Donation request not found");

    const next = req.body.status as DonationStatus;
    const isOwner = donation.requesterEmail === req.user!.email;

    // A donor may only touch their own request; staff may act on any request.
    if (req.user!.role === "donor" && !isOwner) {
      throw new HttpError(403, "You can only manage your own requests");
    }

    // Enforce the same lifecycle for every role: done/cancel buttons only
    // exist while a request is inprogress. This also stops a volunteer from
    // jumping straight from pending to done or reviving a finished request.
    if (donation.status !== "inprogress" || !["done", "canceled"].includes(next)) {
      throw new HttpError(400, "Only in-progress donations can be completed or canceled");
    }
    // Volunteers may update status only; admins may manage everything.

    const updated = await donationsCollection().findOneAndUpdate(
      { _id: id },
      { $set: { status: next, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
    res.json({
      success: true,
      data: serializeDonation(updated!),
      message: `Donation status updated to ${next}`,
    });
  }
);
