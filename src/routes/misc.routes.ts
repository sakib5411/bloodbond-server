import { Router } from "express";
import { ObjectId } from "mongodb";
import { contactsCollection, usersCollection } from "../db/collections.js";
import { validateBody } from "../middleware/validate.js";
import type { ContactDoc } from "../types/models.js";
import { contactSchema, donorSearchSchema } from "../validators/misc.schema.js";

export const searchRouter = Router();
export const contactRouter = Router();

/** Public donor search. Emails are intentionally not returned. */
searchRouter.post("/", validateBody(donorSearchSchema), async (req, res) => {
  const { bloodGroup, district, upazila } = req.body;
  const donors = await usersCollection()
    .find({ status: "active", bloodGroup, district, upazila })
    .sort({ name: 1 })
    .limit(50)
    .toArray();

  res.json({
    success: true,
    data: donors.map((donor) => ({
      id: donor._id.toHexString(),
      name: donor.name,
      avatar: donor.image ?? null,
      bloodGroup: donor.bloodGroup,
      district: donor.district,
      upazila: donor.upazila,
    })),
  });
});

contactRouter.post("/", validateBody(contactSchema), async (req, res) => {
  const message: ContactDoc = {
    _id: new ObjectId(),
    name: req.body.name,
    email: req.body.email,
    message: req.body.message,
    createdAt: new Date(),
  };
  await contactsCollection().insertOne(message);
  res.status(201).json({ success: true, message: "Message received. We will get back to you soon." });
});
