import { Router } from "express";
import multer from "multer";
import { uploadToImgbb } from "../lib/imgbb.js";
import { HttpError } from "../middleware/error.js";

export const uploadsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, done) => {
    if (!file.mimetype.startsWith("image/")) {
      return done(new HttpError(400, "Only image files are allowed"));
    }
    done(null, true);
  },
});

// Public: needed during registration, before the user has a JWT.
uploadsRouter.post("/", upload.single("image"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "No image was uploaded");
  const url = await uploadToImgbb(req.file);
  res.status(201).json({ success: true, data: { url } });
});
