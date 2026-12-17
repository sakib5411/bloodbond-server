import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({
    success: true,
    message: "🩸 BloodBond API is alive and kicking",
    uptime: Math.round(process.uptime()),
    time: new Date().toISOString(),
  });
});
